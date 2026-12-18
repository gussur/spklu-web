// Cari SPKLU + tempat menunggu
// Sumber data: OpenStreetMap lewat Overpass API (gratis, tanpa API key).

const SPKLU_RADIUS_M = 5000; // radius cari SPKLU dari posisi pengguna
const WAIT_RADIUS_M = 1000;  // radius jalan kaki dari SPKLU
const WALK_M_PER_MIN = 80;   // ~4,8 km/jam

// Server Overpass publik; dicoba berurutan kalau ada yang sibuk.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

// Data SPKLU tambahan (opsional) untuk menambal yang belum ada di OSM.
const EXTRA_SPKLU_URL = 'data/spklu-extra.json';

const WAIT_CATEGORIES = {
  cafe:      { label: 'Kafe',      emoji: '☕' },
  park:      { label: 'Taman',     emoji: '🌳' },
  coworking: { label: 'Coworking', emoji: '💻' },
};

// ---------- Peta ----------
const map = L.map('map').setView([-6.2, 106.816666], 12); // default Jakarta
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap',
}).addTo(map);

const userLayer = L.layerGroup().addTo(map);
const spkluLayer = L.layerGroup().addTo(map);
const waitLayer = L.layerGroup().addTo(map);

const emojiIcon = (emoji) =>
  L.divIcon({ className: 'emoji-icon', html: emoji, iconSize: [24, 24], iconAnchor: [12, 12] });

// ---------- State ----------
let currentSpklu = [];
let currentWait = [];
let selectedSpkluId = null;

// ---------- Util ----------
const $ = (s) => document.querySelector(s);
const setStatus = (msg) => { $('#status').textContent = msg; };

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const fmtDist = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
const walkMin = (m) => Math.max(1, Math.round(m / WALK_M_PER_MIN));

function gmapsDir(lat, lon, mode = 'driving') {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=${mode}`;
}

function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function overpass(query) {
  let lastErr;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).elements || [];
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// Ambil koordinat dari node / way / relation (pakai "out center").
const coordOf = (el) => (el.type === 'node' ? [el.lat, el.lon] : [el.center?.lat, el.center?.lon]);

// ---------- SPKLU ----------
function describeSockets(tags) {
  const map = {
    'socket:type2': 'Type 2 (AC)',
    'socket:type2_combo': 'CCS2 (DC)',
    'socket:chademo': 'CHAdeMO (DC)',
    'socket:gb_dc': 'GB/T DC',
    'socket:gb_ac': 'GB/T AC',
  };
  return Object.entries(map)
    .filter(([k]) => tags[k] && tags[k] !== 'no')
    .map(([k, label]) => (/^\d+$/.test(tags[k]) ? `${label} ×${tags[k]}` : label));
}

async function fetchSpklu(lat, lon) {
  const q = `[out:json][timeout:25];
    nwr["amenity"="charging_station"](around:${SPKLU_RADIUS_M},${lat},${lon});
    out center tags;`;
  const els = await overpass(q);

  const fromOsm = els
    // buang charger khusus motor/sepeda kalau ditandai eksplisit
    .filter((el) => el.tags?.motorcar !== 'no')
    .map((el) => {
      const [la, lo] = coordOf(el);
      const t = el.tags || {};
      return {
        id: `osm-${el.type}-${el.id}`,
        name: t.name || t.operator || 'SPKLU (tanpa nama)',
        operator: t.operator || t.brand || '',
        sockets: describeSockets(t),
        capacity: t.capacity || '',
        hours: t.opening_hours || '',
        lat: la, lon: lo,
        source: 'OSM',
      };
    });

  const extra = await loadExtraSpklu();
  const all = [...fromOsm];
  for (const s of extra) {
    // hindari duplikat: anggap sama kalau jaraknya < 50 m dari data OSM
    if (!all.some((o) => haversine(o.lat, o.lon, s.lat, s.lon) < 50)) all.push(s);
  }

  return all
    .filter((s) => s.lat != null)
    .map((s) => ({ ...s, dist: haversine(lat, lon, s.lat, s.lon) }))
    .filter((s) => s.dist <= SPKLU_RADIUS_M)
    .sort((a, b) => a.dist - b.dist);
}

let extraCache = null;
async function loadExtraSpklu() {
  if (extraCache) return extraCache;
  try {
    const res = await fetch(EXTRA_SPKLU_URL);
    extraCache = res.ok ? (await res.json()).map((s, i) => ({
      id: `extra-${i}`, sockets: [], capacity: '', hours: '', operator: '', source: 'manual', ...s,
    })) : [];
  } catch {
    extraCache = [];
  }
  return extraCache;
}

// ---------- Tempat menunggu ----------
function categorize(tags) {
  if (tags.office === 'coworking' || tags.amenity === 'coworking_space') return 'coworking';
  if (tags.leisure === 'park' || tags.leisure === 'garden') return 'park';
  if (tags.amenity === 'cafe') return 'cafe';
  return null;
}

async function fetchWaitingPlaces(lat, lon) {
  const r = WAIT_RADIUS_M;
  const q = `[out:json][timeout:25];
    (
      nwr["amenity"="cafe"](around:${r},${lat},${lon});
      nwr["leisure"="park"]["name"](around:${r},${lat},${lon});
      nwr["leisure"="garden"]["access"!="private"]["name"](around:${r},${lat},${lon});
      nwr["office"="coworking"](around:${r},${lat},${lon});
      nwr["amenity"="coworking_space"](around:${r},${lat},${lon});
    );
    out center tags;`;
  const els = await overpass(q);
  return els
    .map((el) => {
      const [la, lo] = coordOf(el);
      const t = el.tags || {};
      return {
        id: `${el.type}-${el.id}`,
        category: categorize(t),
        name: t.name || '(tanpa nama)',
        hours: t.opening_hours || '',
        wifi: t.internet_access && t.internet_access !== 'no',
        lat: la, lon: lo,
        dist: haversine(lat, lon, la, lo),
      };
    })
    .filter((p) => p.category && p.lat != null && p.dist <= r)
    .sort((a, b) => a.dist - b.dist);
}

// ---------- Render ----------
function renderSpklu(list) {
  spkluLayer.clearLayers();
  $('#spklu-count').textContent = `(${list.length})`;
  const ul = $('#spklu-list');
  ul.innerHTML = '';

  if (!list.length) {
    ul.innerHTML = `<li class="empty">Tidak ada SPKLU tercatat dalam ${SPKLU_RADIUS_M / 1000} km.
      Coba geser titik, atau tambahkan data di <code>${EXTRA_SPKLU_URL}</code>.</li>`;
    return;
  }

  for (const s of list) {
    const li = document.createElement('li');
    li.dataset.id = s.id;
    li.innerHTML = `
      <div class="name">⚡ ${escapeHtml(s.name)}</div>
      <div class="meta">${fmtDist(s.dist)}${s.operator ? ' · ' + escapeHtml(s.operator) : ''}
        ${s.sockets.length ? '<br>🔌 ' + s.sockets.map(escapeHtml).join(', ') : ''}
        ${s.hours ? '<br>🕒 ' + escapeHtml(s.hours) : ''}</div>
      <a href="${gmapsDir(s.lat, s.lon)}" target="_blank" rel="noopener">Rute ke sini ↗</a>`;
    li.addEventListener('click', (e) => {
      if (e.target.tagName !== 'A') selectSpklu(s);
    });
    ul.appendChild(li);

    L.marker([s.lat, s.lon], { icon: emojiIcon('⚡') })
      .bindTooltip(s.name)
      .on('click', () => selectSpklu(s))
      .addTo(spkluLayer);
  }
}

function activeCategories() {
  return [...document.querySelectorAll('.filters input:checked')].map((i) => i.value);
}

function drawWalkCircle() {
  const s = currentSpklu.find((x) => x.id === selectedSpkluId);
  if (s) L.circle([s.lat, s.lon], { radius: WAIT_RADIUS_M, color: '#ffc107', weight: 2, fillOpacity: 0.06 }).addTo(waitLayer);
}

function renderWait() {
  waitLayer.clearLayers();
  drawWalkCircle();
  const cats = activeCategories();
  const list = currentWait.filter((p) => cats.includes(p.category));
  const ul = $('#wait-list');
  ul.innerHTML = '';

  if (!list.length) {
    ul.innerHTML = `<li class="empty">Belum ada tempat yang tercatat dalam ${WAIT_RADIUS_M} m.</li>`;
    return;
  }

  for (const p of list) {
    const c = WAIT_CATEGORIES[p.category];
    const li = document.createElement('li');
    li.innerHTML = `
      <div class="name">${c.emoji} ${escapeHtml(p.name)}</div>
      <div class="meta">${c.label} · ${fmtDist(p.dist)} · ±${walkMin(p.dist)} menit jalan kaki
        ${p.wifi ? ' · 📶 Wi-Fi' : ''}
        ${p.hours ? '<br>🕒 ' + escapeHtml(p.hours) : ''}</div>
      <a href="${gmapsDir(p.lat, p.lon, 'walking')}" target="_blank" rel="noopener">Jalan ke sini ↗</a>`;
    li.addEventListener('click', (e) => {
      if (e.target.tagName !== 'A') map.setView([p.lat, p.lon], 17);
    });
    ul.appendChild(li);

    L.marker([p.lat, p.lon], { icon: emojiIcon(c.emoji) })
      .bindTooltip(`${p.name} · ${fmtDist(p.dist)}`)
      .addTo(waitLayer);
  }
}

// ---------- Alur ----------
async function searchFrom(lat, lon) {
  userLayer.clearLayers();
  selectedSpkluId = null;
  currentWait = [];
  waitLayer.clearLayers();
  $('#wait-section').hidden = true;

  L.marker([lat, lon], { icon: emojiIcon('🚗') }).bindTooltip('Posisi Anda').addTo(userLayer);
  L.circle([lat, lon], { radius: SPKLU_RADIUS_M, color: '#0f5132', weight: 1, fillOpacity: 0.04 }).addTo(userLayer);
  map.fitBounds(L.latLng(lat, lon).toBounds(SPKLU_RADIUS_M * 2));

  setStatus('Mencari SPKLU…');
  try {
    currentSpklu = await fetchSpklu(lat, lon);
    renderSpklu(currentSpklu);
    setStatus(`Ketemu ${currentSpklu.length} SPKLU. Pilih salah satu untuk lihat tempat nunggu.`);
  } catch (e) {
    console.error(e);
    setStatus('Gagal mengambil data SPKLU. Server Overpass mungkin sibuk, coba lagi sebentar.');
  }
}

async function selectSpklu(s) {
  selectedSpkluId = s.id;
  document.querySelectorAll('#spklu-list li').forEach((li) =>
    li.classList.toggle('active', li.dataset.id === s.id));

  waitLayer.clearLayers();
  drawWalkCircle();
  map.fitBounds(L.latLng(s.lat, s.lon).toBounds(WAIT_RADIUS_M * 2.2));

  $('#wait-section').hidden = false;
  $('#wait-title').textContent = s.name;
  $('#wait-list').innerHTML = '<li class="empty">Mencari kafe, taman, coworking…</li>';

  try {
    const places = await fetchWaitingPlaces(s.lat, s.lon);
    if (selectedSpkluId !== s.id) return; // pengguna sudah pindah pilihan
    currentWait = places;
    renderWait();
  } catch (e) {
    console.error(e);
    $('#wait-list').innerHTML = '<li class="empty">Gagal mengambil data tempat. Coba lagi.</li>';
  }
}

// ---------- Event ----------
$('#btn-locate').addEventListener('click', () => {
  if (!navigator.geolocation) return setStatus('Browser tidak mendukung geolokasi.');
  setStatus('Mengambil lokasi…');
  navigator.geolocation.getCurrentPosition(
    (pos) => searchFrom(pos.coords.latitude, pos.coords.longitude),
    () => setStatus('Izin lokasi ditolak. Klik peta untuk memilih titik.'),
    { enableHighAccuracy: true, timeout: 10000 },
  );
});

map.on('click', (e) => searchFrom(e.latlng.lat, e.latlng.lng));

document.querySelectorAll('.filters input').forEach((i) =>
  i.addEventListener('change', () => { if (selectedSpkluId) renderWait(); }));

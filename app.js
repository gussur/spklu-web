// Cari SPKLU + tempat menunggu
// Sumber data: Google Maps Platform (Maps JavaScript API + Places API (New)).
// Data Google wajib ditampilkan di atas peta Google, jadi petanya juga Google Maps.

const CFG = window.SPKLU_CONFIG || {};

const SPKLU_RADIUS_M = 5000; // radius cari SPKLU dari posisi pengguna
const WAIT_RADIUS_M = 1000;  // radius jalan kaki dari SPKLU
const WALK_M_PER_MIN = 80;   // ~4,8 km/jam

// Data SPKLU tambahan (opsional) untuk yang belum ada di Google Maps.
const EXTRA_SPKLU_URL = 'data/spklu-extra.json';

// Tiap kategori = 1 permintaan Nearby Search (maks. 20 hasil, diurutkan dari yang terdekat).
const WAIT_CATEGORIES = {
  cafe:      { label: 'Kafe',      emoji: '☕', types: ['cafe', 'coffee_shop'], max: 10 },
  park:      { label: 'Taman',     emoji: '🌳', types: ['park'],                max: 10 },
  coworking: { label: 'Coworking', emoji: '💻', types: ['coworking_space'],     max: 10 },
};

// Field "Pro" (kuota gratis 5.000/bulan). evChargeOptions menaikkan ke "Enterprise + Atmosphere".
const BASE_FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'googleMapsURI', 'businessStatus'];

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

// ---------- Memuat Google Maps ----------
function loadGoogleMaps(key) {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.__spkluMapsReady = resolve;
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}` +
      '&v=weekly&loading=async&language=id&region=ID&callback=__spkluMapsReady';
    s.async = true;
    s.onerror = () => reject(new Error('Gagal memuat Google Maps'));
    document.head.appendChild(s);
  });
}

// Google memanggil fungsi ini kalau API key ditolak (salah, dibatasi, atau billing belum aktif).
window.gm_authFailure = () =>
  setStatus('API key Google Maps ditolak. Cek key, pembatasan domain, dan billing di Google Cloud Console.');

let map, Place, SearchNearbyRankPreference, AdvancedMarkerElement;
let userCircle = null;
let walkCircle = null;
let userMarker = null;
let spkluMarkers = [];
let waitMarkers = [];

async function init() {
  if (!CFG.GOOGLE_MAPS_API_KEY || CFG.GOOGLE_MAPS_API_KEY.startsWith('ISI_')) {
    setStatus('API key Google Maps belum diisi di config.js.');
    return;
  }
  try {
    await loadGoogleMaps(CFG.GOOGLE_MAPS_API_KEY);
    const [{ Map }, places, marker] = await Promise.all([
      google.maps.importLibrary('maps'),
      google.maps.importLibrary('places'),
      google.maps.importLibrary('marker'),
    ]);
    ({ Place, SearchNearbyRankPreference } = places);
    ({ AdvancedMarkerElement } = marker);

    map = new Map($('#map'), {
      center: { lat: -6.2, lng: 106.816666 }, // default Jakarta
      zoom: 12,
      mapId: CFG.MAP_ID || 'DEMO_MAP_ID',
      clickableIcons: false,
      streetViewControl: false,
      mapTypeControl: false,
    });
    map.addListener('click', (e) => searchFrom(e.latLng.lat(), e.latLng.lng()));
  } catch (e) {
    console.error(e);
    setStatus('Gagal memuat Google Maps. Cek koneksi dan API key.');
  }
}

function emojiMarker(lat, lng, emoji, title, onClick) {
  const el = document.createElement('div');
  el.className = 'emoji-icon';
  el.textContent = emoji;
  const m = new AdvancedMarkerElement({ map, position: { lat, lng }, content: el, title });
  if (onClick) m.addListener('gmp-click', onClick);
  return m;
}

const clearMarkers = (arr) => { arr.forEach((m) => { m.map = null; }); arr.length = 0; };

function drawCircle(old, lat, lng, radius, color, fillOpacity) {
  if (old) old.setMap(null);
  return new google.maps.Circle({
    map, center: { lat, lng }, radius,
    strokeColor: color, strokeWeight: 2, fillColor: color, fillOpacity, clickable: false,
  });
}

// ---------- Places ----------
async function nearby(lat, lng, radius, types, max, extraFields = []) {
  const { places } = await Place.searchNearby({
    fields: [...BASE_FIELDS, ...extraFields],
    locationRestriction: { center: { lat, lng }, radius },
    includedTypes: types,
    maxResultCount: max,
    rankPreference: SearchNearbyRankPreference.DISTANCE,
    language: 'id',
    region: 'id',
  });
  return (places || [])
    .filter((p) => p.location && p.businessStatus !== 'CLOSED_PERMANENTLY')
    .map((p) => {
      const la = p.location.lat();
      const lo = p.location.lng();
      return {
        id: p.id,
        name: p.displayName || '(tanpa nama)',
        address: p.formattedAddress || '',
        url: p.googleMapsURI || '',
        temporarilyClosed: p.businessStatus === 'CLOSED_TEMPORARILY',
        ev: p.evChargeOptions || null,
        lat: la, lon: lo,
        dist: haversine(lat, lng, la, lo),
      };
    });
}

function connectorLabel(type = '') {
  const t = String(type).toUpperCase();
  if (t.includes('CCS_COMBO_2')) return 'CCS2';
  if (t.includes('CCS_COMBO_1')) return 'CCS1';
  if (t.includes('CHADEMO')) return 'CHAdeMO';
  if (t.includes('TYPE_2')) return 'Type 2';
  if (t.includes('GB_T') || t.includes('GBT')) return 'GB/T';
  if (t.includes('J1772')) return 'J1772';
  if (t.includes('TESLA')) return 'Tesla';
  return 'Lainnya';
}

function describeEv(ev) {
  if (!ev?.connectorAggregations?.length) return [];
  return ev.connectorAggregations.map((c) => {
    const kw = c.maxChargeRateKw ? ` ${Math.round(c.maxChargeRateKw)} kW` : '';
    const n = c.count ? ` ×${c.count}` : '';
    const avail = c.availableCount != null ? ` (${c.availableCount} kosong)` : '';
    return `${connectorLabel(c.type)}${kw}${n}${avail}`;
  });
}

let extraCache = null;
async function loadExtraSpklu() {
  if (extraCache) return extraCache;
  try {
    const res = await fetch(EXTRA_SPKLU_URL);
    extraCache = res.ok ? (await res.json()).map((s, i) => ({
      id: `extra-${i}`, address: '', url: '', ev: null, sockets: [], source: 'manual', ...s,
    })) : [];
  } catch {
    extraCache = [];
  }
  return extraCache;
}

async function fetchSpklu(lat, lng) {
  const fromGoogle = await nearby(lat, lng, SPKLU_RADIUS_M,
    ['electric_vehicle_charging_station'], 20, CFG.INCLUDE_EV_DETAILS ? ['evChargeOptions'] : []);
  const all = fromGoogle.map((s) => ({ ...s, sockets: describeEv(s.ev) }));

  for (const s of await loadExtraSpklu()) {
    // anggap duplikat kalau jaraknya < 50 m dari hasil Google
    if (all.some((o) => haversine(o.lat, o.lon, s.lat, s.lon) < 50)) continue;
    const dist = haversine(lat, lng, s.lat, s.lon);
    if (dist <= SPKLU_RADIUS_M) all.push({ ...s, dist });
  }
  return all.sort((a, b) => a.dist - b.dist);
}

async function fetchWaitingPlaces(lat, lng) {
  const entries = Object.entries(WAIT_CATEGORIES);
  const results = await Promise.allSettled(
    entries.map(([, c]) => nearby(lat, lng, WAIT_RADIUS_M, c.types, c.max)));

  const seen = new Set();
  const out = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') return console.warn(entries[i][0], r.reason);
    for (const p of r.value) {
      if (seen.has(p.id)) continue; // satu tempat bisa punya beberapa tipe
      seen.add(p.id);
      out.push({ ...p, category: entries[i][0] });
    }
  });
  if (!out.length && results.every((r) => r.status === 'rejected')) throw results[0].reason;
  return out.sort((a, b) => a.dist - b.dist);
}

// ---------- State ----------
let currentSpklu = [];
let currentWait = [];
let selectedSpkluId = null;

// ---------- Render ----------
function renderSpklu(list) {
  clearMarkers(spkluMarkers);
  $('#spklu-count').textContent = `(${list.length})`;
  const ul = $('#spklu-list');
  ul.innerHTML = '';

  if (!list.length) {
    ul.innerHTML = `<li class="empty">Tidak ada SPKLU dalam ${SPKLU_RADIUS_M / 1000} km.
      Coba geser titik, atau tambahkan data di <code>${EXTRA_SPKLU_URL}</code>.</li>`;
    return;
  }

  for (const s of list) {
    const li = document.createElement('li');
    li.dataset.id = s.id;
    li.innerHTML = `
      <div class="name">⚡ ${escapeHtml(s.name)}</div>
      <div class="meta">${fmtDist(s.dist)}${s.operator ? ' · ' + escapeHtml(s.operator) : ''}
        ${s.temporarilyClosed ? ' · ⚠️ tutup sementara' : ''}
        ${s.address ? '<br>' + escapeHtml(s.address) : ''}
        ${s.sockets?.length ? '<br>🔌 ' + s.sockets.map(escapeHtml).join(', ') : ''}
        ${s.hours ? '<br>🕒 ' + escapeHtml(s.hours) : ''}</div>
      <a href="${gmapsDir(s.lat, s.lon)}" target="_blank" rel="noopener">Rute ke sini ↗</a>
      ${s.url ? ` · <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">Lihat di Google Maps ↗</a>` : ''}`;
    li.addEventListener('click', (e) => { if (e.target.tagName !== 'A') selectSpklu(s); });
    ul.appendChild(li);

    spkluMarkers.push(emojiMarker(s.lat, s.lon, '⚡', s.name, () => selectSpklu(s)));
  }
}

function activeCategories() {
  return [...document.querySelectorAll('.filters input:checked')].map((i) => i.value);
}

function renderWait() {
  clearMarkers(waitMarkers);
  const cats = activeCategories();
  const list = currentWait.filter((p) => cats.includes(p.category));
  const ul = $('#wait-list');
  ul.innerHTML = '';

  if (!list.length) {
    ul.innerHTML = `<li class="empty">Belum ada tempat yang ketemu dalam ${WAIT_RADIUS_M} m.</li>`;
    return;
  }

  for (const p of list) {
    const c = WAIT_CATEGORIES[p.category];
    const li = document.createElement('li');
    li.innerHTML = `
      <div class="name">${c.emoji} ${escapeHtml(p.name)}</div>
      <div class="meta">${c.label} · ${fmtDist(p.dist)} · ±${walkMin(p.dist)} menit jalan kaki
        ${p.temporarilyClosed ? ' · ⚠️ tutup sementara' : ''}
        ${p.address ? '<br>' + escapeHtml(p.address) : ''}</div>
      <a href="${gmapsDir(p.lat, p.lon, 'walking')}" target="_blank" rel="noopener">Jalan ke sini ↗</a>
      ${p.url ? ` · <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener">Lihat di Google Maps ↗</a>` : ''}`;
    li.addEventListener('click', (e) => {
      if (e.target.tagName !== 'A') { map.panTo({ lat: p.lat, lng: p.lon }); map.setZoom(17); }
    });
    ul.appendChild(li);

    waitMarkers.push(emojiMarker(p.lat, p.lon, c.emoji, `${p.name} · ${fmtDist(p.dist)}`));
  }
}

// ---------- Alur ----------
async function searchFrom(lat, lng) {
  if (!map) return;
  selectedSpkluId = null;
  currentWait = [];
  clearMarkers(waitMarkers);
  if (walkCircle) { walkCircle.setMap(null); walkCircle = null; }
  $('#wait-section').hidden = true;

  if (userMarker) userMarker.map = null;
  userMarker = emojiMarker(lat, lng, '🚗', 'Posisi Anda');
  userCircle = drawCircle(userCircle, lat, lng, SPKLU_RADIUS_M, '#0f5132', 0.04);
  map.fitBounds(userCircle.getBounds());

  setStatus('Mencari SPKLU…');
  try {
    currentSpklu = await fetchSpklu(lat, lng);
    renderSpklu(currentSpklu);
    setStatus(currentSpklu.length
      ? `Ketemu ${currentSpklu.length} SPKLU. Pilih salah satu untuk lihat tempat nunggu.`
      : 'Tidak ada SPKLU dalam radius 5 km.');
  } catch (e) {
    console.error(e);
    setStatus('Gagal mengambil data SPKLU dari Google. Cek API key dan apakah Places API (New) sudah aktif.');
  }
}

async function selectSpklu(s) {
  selectedSpkluId = s.id;
  document.querySelectorAll('#spklu-list li').forEach((li) =>
    li.classList.toggle('active', li.dataset.id === s.id));

  clearMarkers(waitMarkers);
  walkCircle = drawCircle(walkCircle, s.lat, s.lon, WAIT_RADIUS_M, '#e0a800', 0.08);
  map.fitBounds(walkCircle.getBounds());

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

document.querySelectorAll('.filters input').forEach((i) =>
  i.addEventListener('change', () => { if (selectedSpkluId) renderWait(); }));

init();

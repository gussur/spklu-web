# Cari SPKLU + Tempat Nunggu (draft)

Aplikasi web satu halaman:

1. Cari **SPKLU dalam radius 5 km** dari lokasi pengguna (GPS browser, atau klik peta).
2. Pilih satu SPKLU, lalu muncul **kafe, taman, dan coworking dalam radius 1 km**, lengkap dengan jarak dan perkiraan waktu jalan kaki (±80 m/menit).
3. Tiap hasil punya tautan "Rute ke sini" / "Jalan ke sini" ke Google Maps.

Tanpa backend, tanpa build, tanpa API key.

## Menjalankan

Geolokasi browser hanya jalan di `https` atau `localhost`, jadi jangan buka `index.html` langsung dengan dobel klik. Jalankan server statis:

```bash
git clone https://github.com/gussur/spklu-web.git
cd spklu-web
python3 -m http.server 8000
```

Lalu buka http://localhost:8000.

Versi online lewat GitHub Pages: aktifkan di **Settings → Pages → Source: Deploy from a branch → `main` / root**, lalu buka https://gussur.github.io/spklu-web/.

## Struktur

| File | Isi |
|---|---|
| `index.html` | Kerangka halaman, Leaflet dari CDN |
| `style.css` | Tampilan; di layar HP peta di atas, daftar di bawah |
| `app.js` | Semua logika: query Overpass, hitung jarak (haversine), render |
| `data/spklu-extra.json` | Data SPKLU tambahan yang belum ada di OSM (isinya masih contoh) |

Konstanta yang bisa diubah ada di atas `app.js`: `SPKLU_RADIUS_M`, `WAIT_RADIUS_M`, `WALK_M_PER_MIN`.

## Sumber data dan alasannya

**OpenStreetMap lewat Overpass API** dipakai untuk SPKLU dan tempat menunggu karena gratis, tanpa kunci, dan boleh dipakai ulang (lisensi ODbL, cukup cantumkan atribusi).

Tag yang dipakai:

- SPKLU: `amenity=charging_station` (charger yang ditandai `motorcar=no` dibuang)
- Kafe: `amenity=cafe`
- Taman: `leisure=park` dan `leisure=garden` yang punya nama
- Coworking: `office=coworking` atau `amenity=coworking_space`

**Kelemahannya:** data SPKLU Indonesia di OSM belum lengkap. Ada dua cara menambalnya:

1. **`data/spklu-extra.json`**: isi manual (nama, `lat`, `lon`, operator, jenis soket, jam buka). Data ini digabung dengan OSM; titik yang berjarak < 50 m dari titik OSM dianggap duplikat.
2. **Ikut menambahkan ke OSM**: SPKLU yang ditambahkan ke openstreetmap.org otomatis muncul di aplikasi, dan ikut membantu pengguna lain.

### Tentang Google Maps dan spklu.id

- **Google Places API** datanya paling lengkap, tapi berbayar setelah kuota gratis bulanan habis, wajib pakai API key dan billing, dan aturannya melarang menyimpan atau menyalin hasilnya ke database sendiri. Kalau mau dipakai, panggil dari backend kecil supaya API key tidak terlihat di browser. Tinggal ganti isi `fetchSpklu()` / `fetchWaitingPlaces()`.
- **spklu.id**: belum dicek apakah punya API publik atau izin pakai datanya. Jangan di-scrape sebelum ada izin. Kalau mereka atau PLN (lewat PLN Mobile) menyediakan ekspor resmi, masukkan ke `spklu-extra.json`.

## Ide pengembangan

- Filter jenis soket (CCS2, CHAdeMO, Type 2) dan daya (kW).
- Status ketersediaan charger secara langsung, kalau ada sumber resminya.
- Cache hasil Overpass di `localStorage` supaya hemat kuota server publik.
- Jadikan PWA supaya bisa di-install di HP.
- Rating atau catatan pengguna ("kafe ini ada colokan", "taman teduh").

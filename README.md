# Cari SPKLU + Tempat Nunggu

Aplikasi web satu halaman:

1. Cari **SPKLU dalam radius 5 km** dari lokasi pengguna (GPS browser, atau klik peta).
2. Pilih satu SPKLU, lalu muncul **kafe, taman, dan coworking dalam radius 1 km**, lengkap dengan jarak dan perkiraan waktu jalan kaki (±80 m/menit).
3. Tiap hasil punya tautan "Rute ke sini" / "Jalan ke sini" dan "Lihat di Google Maps".

Data tempat dan peta diambil dari **Google Maps Platform** (Maps JavaScript API + Places API (New)). Tidak ada backend; cukup file statis.

Versi online: https://gussur.github.io/spklu-web/

## Menyiapkan API key Google Maps

Aplikasi baru jalan setelah `config.js` diisi API key.

1. Buka [Google Cloud Console](https://console.cloud.google.com/), buat project baru (misalnya `spklu-web`).
2. Aktifkan **billing** di project itu. Google mewajibkannya walaupun pemakaian masih di bawah kuota gratis.
3. Di **APIs & Services → Library**, aktifkan:
   - **Maps JavaScript API**
   - **Places API (New)**
4. Di **APIs & Services → Credentials → Create credentials → API key**, lalu edit key itu:
   - **Application restrictions → Websites**, isi:
     - `https://gussur.github.io/spklu-web/*`
     - `http://localhost:8000/*` (untuk mencoba di komputer sendiri)
   - **API restrictions → Restrict key**, centang hanya *Maps JavaScript API* dan *Places API (New)*.
5. Salin key ke `config.js`, di bagian `GOOGLE_MAPS_API_KEY`.

**Soal keamanan:** key ini memang akan terlihat oleh siapa pun yang membuka situsnya, karena begitulah cara kerja Maps JavaScript API. Yang melindunginya adalah pembatasan di langkah 4: key hanya mau bekerja dari domain di atas dan hanya untuk dua API itu. Jangan lewatkan langkah 4. Pasang juga **budget alert** (Billing → Budgets & alerts), misalnya di US$5, supaya ada peringatan kalau pemakaian melonjak.

## Biaya

Setiap kali seseorang memakai aplikasi ini, biasanya ada:

- 1 permintaan untuk mencari SPKLU,
- 3 permintaan untuk tempat menunggu (kafe, taman, coworking) per SPKLU yang dipilih,
- 1 kali muat peta.

Semua permintaan Places memakai field kelas **Pro** (kuota gratis 5.000 permintaan/bulan untuk Nearby Search Pro). Jadi kira-kira 1.000 pencarian lengkap per bulan masih gratis. Cek angka terbaru di [halaman harga Google](https://developers.google.com/maps/billing-and-pricing/pricing).

`INCLUDE_EV_DETAILS: true` di `config.js` menampilkan jenis colokan dan daya (kW) SPKLU. Akibatnya pencarian SPKLU naik ke SKU **Enterprise + Atmosphere**: kuota gratisnya hanya 1.000/bulan dan sesudahnya jauh lebih mahal. Defaultnya `false`.

## Menjalankan di komputer sendiri

Geolokasi browser hanya jalan di `https` atau `localhost`, jadi jangan buka `index.html` langsung dengan dobel klik.

```bash
git clone https://github.com/gussur/spklu-web.git
cd spklu-web
python3 -m http.server 8000
```

Lalu buka http://localhost:8000.

## Struktur

| File | Isi |
|---|---|
| `index.html` | Kerangka halaman |
| `config.js` | API key, Map ID, dan pilihan detail EV |
| `style.css` | Tampilan; di layar HP peta di atas, daftar di bawah |
| `app.js` | Semua logika: memuat Google Maps, Nearby Search, hitung jarak, render |
| `data/spklu-extra.json` | SPKLU tambahan yang belum ada di Google Maps (awalnya kosong) |

Konstanta yang bisa diubah ada di atas `app.js`: `SPKLU_RADIUS_M`, `WAIT_RADIUS_M`, `WALK_M_PER_MIN`, dan tipe tempat di `WAIT_CATEGORIES`.

Tipe Google yang dipakai: `electric_vehicle_charging_station`, `cafe`, `coffee_shop`, `park`, `coworking_space`.

### Menambah SPKLU manual

Kalau ada SPKLU yang belum muncul di Google Maps, tambahkan di `data/spklu-extra.json`:

```json
[
  {
    "name": "SPKLU Contoh",
    "operator": "PLN",
    "lat": -6.2250,
    "lon": 106.8000,
    "sockets": ["CCS2 60 kW", "Type 2 22 kW"],
    "hours": "24 jam"
  }
]
```

Titik yang berjarak < 50 m dari hasil Google dianggap duplikat dan tidak ditampilkan dua kali.

## Aturan pakai data Google

- Data Places harus ditampilkan di **peta Google**, bukan peta lain. Itu sebabnya aplikasi ini tidak lagi memakai Leaflet/OpenStreetMap.
- Hasil pencarian tidak boleh disimpan atau di-cache ke database sendiri (kecuali `place_id`).

## Ide pengembangan

- Filter jenis colokan (CCS2, CHAdeMO, Type 2) dan daya (kW), kalau `INCLUDE_EV_DETAILS` dinyalakan.
- Tampilkan rating dan jam buka kafe (field Enterprise, kuota gratis lebih kecil).
- Jadikan PWA supaya bisa di-install di HP.

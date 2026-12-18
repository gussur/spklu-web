// Konfigurasi aplikasi. Isi API key Google Maps di sini.
// Key ini memang terlihat publik di browser (begitu cara kerja Maps JavaScript API),
// jadi WAJIB dibatasi di Google Cloud Console. Lihat README bagian "Menyiapkan API key".
window.SPKLU_CONFIG = {
  GOOGLE_MAPS_API_KEY: 'ISI_API_KEY_DI_SINI',

  // Map ID untuk penanda (Advanced Markers). 'DEMO_MAP_ID' boleh dipakai untuk mulai.
  MAP_ID: 'DEMO_MAP_ID',

  // true = tampilkan jenis colokan & daya (kW) SPKLU dari Google.
  // Field ini masuk SKU "Enterprise + Atmosphere": kuota gratisnya lebih kecil
  // (1.000 vs 5.000 per bulan) dan lebih mahal. Biarkan false kalau mau hemat.
  INCLUDE_EV_DETAILS: false,
};

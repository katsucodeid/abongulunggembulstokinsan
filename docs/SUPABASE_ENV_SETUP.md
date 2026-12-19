# Konfigurasi Supabase di server INSAN Stock

## Nilai proyek
- Project ref: `mtdcfdrdkaqjotrpkoxa`
- URL: `https://mtdcfdrdkaqjotrpkoxa.supabase.co`
- Region: Singapore (`ap-southeast-1`)

## Menyiapkan environment
1. Masuk ke folder backend di server Termux.
2. Salin file contoh dari root repository: `cp ../.env.example .env`.
3. Edit `backend/.env` secara lokal dan isi `SUPABASE_SERVICE_ROLE_KEY` dari Supabase Dashboard.
4. Pastikan file `backend/.env` tidak pernah di-commit atau dikirim ke chat.
5. Restart backend setelah konfigurasi diubah.

Contoh perintah (jangan tempelkan nilai key ke riwayat chat atau terminal yang dibagikan):
```sh
cd ~/abongulunggembulstokinsan/backend
cp ../.env.example .env
nano .env
chmod 600 .env
```

## Keamanan wajib
- `SUPABASE_SERVICE_ROLE_KEY` hanya boleh dibaca proses backend tepercaya.
- Jangan masukkan key ke `frontend/`, JavaScript browser, PWA, APK, dokumentasi, screenshot, atau log.
- Jangan commit `.env`. Root `.gitignore` mengabaikan `.env` dan direktori `data/`.
- Jika key pernah terlanjur masuk Git, hapus dari riwayat saja tidak cukup: segera rotate/revoke key di Supabase.
- File `.env.example` sengaja berisi placeholder, bukan kredensial aktif.

## Status
Penambahan file konfigurasi ini belum mengaktifkan sinkronisasi. Backend perlu implementasi koneksi, autentikasi, RPC transaksi atomik, antrean outbox lokal, pull perubahan cloud, dan pengujian offline/reconnect sebelum dipakai produksi.

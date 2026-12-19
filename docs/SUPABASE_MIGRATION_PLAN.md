# Rencana migrasi INSAN Stock ke Supabase

## Project
- Supabase project: INSAN Stock
- Project ref: mtdcfdrdkaqjotrpkoxa
- Region: Singapore (ap-southeast-1)
- API URL: https://mtdcfdrdkaqjotrpkoxa.supabase.co

## Prinsip migrasi
- Database lokal `backend/data/data.json` tetap menjadi sumber aktif sampai migrasi dan pengujian selesai.
- Jangan mengimpor saldo contoh atau nilai default sebagai saldo aktual.
- Jangan menghapus file lokal, antrean offline, atau file `.insanbackup`.
- Setiap transaksi offline wajib memiliki ID stabil/idempotency key agar tidak tercatat dua kali.
- Perubahan stok harus dilakukan secara atomik di server tepercaya, dengan pemeriksaan stok tidak boleh negatif.
- Kunci service-role/secret hanya boleh berada di backend tepercaya, tidak di frontend, PWA, atau APK.
- RLS aktif pada seluruh tabel di schema public.

## Struktur database awal
- `profiles`: identitas pengguna yang terhubung ke Supabase Auth, role admin/staff, status aktif.
- `locations`: daftar outlet.
- `inventory_items`: katalog barang, satuan, dan batas minimum.
- `stock_balances`: saldo stok pusat dan versi saldo.
- `transactions`: ledger transaksi, payload, perubahan stok, outlet, pembuat, device, dan idempotency key.
- `audit_logs`: jejak tindakan.
- `app_settings`: pengaturan aplikasi.

## Status
- Project dibuat dan aktif.
- Migrasi schema inti diterapkan dan diverifikasi.
- RLS aktif di tujuh tabel.
- Katalog tiga outlet dan lima barang dibuat.
- Saldo aktual, transaksi, akun, dan audit log lama belum diimpor.
- Aplikasi belum diarahkan ke Supabase; server lokal masih menjadi sumber data aktif.

## Langkah selanjutnya
1. Ambil backup terbaru dari server INSAN Stock yang sedang digunakan.
2. Validasi checksum dan struktur file backup tanpa mengubah data aktif.
3. Petakan seluruh record dan identitas akun lama.
4. Implementasikan backend cloud dengan autentikasi Supabase dan fungsi transaksi atomik.
5. Uji migrasi pada data salinan dan bandingkan saldo, jumlah transaksi, tanggal, outlet, serta riwayat.
6. Jalankan uji dua perangkat dan uji offline/reconnect.
7. Alihkan aplikasi hanya setelah hasil uji cocok; simpan database lokal sebagai cadangan read-only sampai masa verifikasi selesai.

# Rencana migrasi INSAN Stock ke Supabase

## Project
- Supabase project: INSAN Stock
- Project ref: `mtdcfdrdkaqjotrpkoxa`
- Region: Singapore (`ap-southeast-1`)
- API URL: `https://mtdcfdrdkaqjotrpkoxa.supabase.co`

## Prinsip migrasi
- Database lokal `backend/data/data.json` tetap dipertahankan dan tidak dihapus.
- Aplikasi harus local-first: transaksi tetap bisa dibuat saat offline.
- Setiap transaksi memiliki ID stabil dan idempotency key agar retry tidak membuat duplikat.
- Perubahan saldo cloud harus atomik di backend tepercaya; jangan menerima snapshot saldo dari browser sebagai otoritas.
- Service-role key hanya berada di environment backend tepercaya, tidak di frontend/PWA/APK.
- Jangan cutover sebelum uji offline, reconnect, dua perangkat, restart, dan pemulihan backup lulus.

## Struktur database
- `profiles`, `locations`, `inventory_items`, `stock_balances`, `transactions`, `audit_logs`, `app_settings`.
- RLS diaktifkan pada tujuh tabel.
- Lokasi: Grand Wisata, Bektim, Harapan Indah, dan Stok Pusat/Gudang.
- Barang: Box isi 3, Box isi 5 luar/Slongsong, Box isi 5 dalam/Tatakan Polos, Kertas Minyak, dan Mika roti roll.

## Data legacy yang sudah diimpor
Backup tanggal 19 Desember 2026 telah divalidasi dan data berikut diimpor:
- 157 transaksi dengan ID legacy dipertahankan.
- 278 audit records.
- 5 saldo stok global.
- 1 identitas admin legacy (`insanadmin`) disimpan terpisah; akun ini belum menjadi akun Supabase Auth dan perlu proses pembuatan/reset kredensial.
- 157 ID transaksi diproses dicatat sebagai data idempotensi.
- 12 transaksi tanpa lokasi dipetakan ke Stok Pusat/Gudang sesuai konfirmasi pengguna.

Distribusi transaksi:
- Grand Wisata: 49
- Bektim: 57
- Harapan Indah: 39
- Stok Pusat/Gudang: 12

Saldo akhir yang diimpor dari backup:
- Box isi 3: 1.828
- Box isi 5 luar/Slongsong: 842
- Box isi 5 dalam/Tatakan Polos: 974
- Kertas Minyak: 5.151
- Mika roti roll: 210

Saldo di atas masih merupakan saldo global, bukan saldo terpisah per outlet. Data lokal asli tetap dipertahankan.

## Konfigurasi rahasia
Lihat [Panduan environment Supabase](SUPABASE_ENV_SETUP.md). File `.env.example` hanya berisi URL proyek dan placeholder. Jangan pernah commit service-role key asli.

## Audit sinkronisasi terbaru

Lihat [Audit kesiapan sinkronisasi online/offline](SYNC_READINESS_AUDIT.md) untuk temuan kode aktual, batas autentikasi, dan urutan implementasi aman per 19 Desember 2026. Sinkronisasi cloud belum aktif; backend lokal dan data legacy tetap dipertahankan.

## Status implementasi
- [x] Proyek Supabase dibuat dan aktif.
- [x] Schema inti diterapkan.
- [x] RLS diaktifkan pada tujuh tabel.
- [x] Data legacy dari backup 19 Desember 2026 diimpor dan jumlah record diverifikasi.
- [x] Contoh konfigurasi environment dan panduan keamanan ditambahkan.
- [ ] Backend Supabase client belum diimplementasikan.
- [ ] RPC transaksi atomik belum diimplementasikan.
- [ ] Durable local outbox dan retry belum diimplementasikan.
- [ ] Pull/sinkronisasi perubahan cloud belum diimplementasikan.
- [ ] Uji dua perangkat, offline/reconnect, dan pemulihan belum dijalankan.

## Tahapan berikutnya
1. Implementasikan backend cloud tanpa mengubah alur lokal yang sudah berjalan.
2. Tambahkan outbox lokal persisten; hapus item dari antrean hanya setelah cloud mengonfirmasi.
3. Buat RPC aman untuk transaksi idempoten dan perubahan stok atomik.
4. Tambahkan pull perubahan cloud dengan cursor stabil.
5. Uji menggunakan salinan data dan perangkat uji; bandingkan saldo dan transaksi.
6. Cutover hanya setelah semua uji lulus. Simpan data lokal dan backup sebagai fallback.

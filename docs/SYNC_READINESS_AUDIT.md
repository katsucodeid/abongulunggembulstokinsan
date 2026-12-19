# Audit kesiapan sinkronisasi online/offline INSAN Stock

Tanggal pemeriksaan: 19 Desember 2026

## Ringkasan kondisi yang benar-benar ditemukan

- Backend utama: `backend/server.js`, penyimpanan lokal `backend/data/data.json`.
- Browser/PWA: IndexedDB `insan-stock-local` dengan object store `kv` dan `queue`.
- Operasi offline ditambahkan ke antrean browser melalui `submitOperation()`, diterapkan ke snapshot lokal, lalu dikirim ke `POST /api/sync` ketika server lokal dapat dijangkau.
- `POST /api/sync` saat ini hanya memproses transaksi ke database JSON lokal. Tidak ada koneksi Supabase di jalur ini.
- Edit dan hapus transaksi lama masih memanggil server lokal secara langsung; koreksi pengurangan stok juga memerlukan server lokal online.
- Backend menggunakan JWT lokal dari `JWT_SECRET`; token ini bukan Supabase Auth JWT dan tidak boleh dianggap sebagai bukti identitas oleh Edge Function Supabase.
- Proyek Supabase berisi 157 transaksi legacy, 278 audit logs, 5 saldo stok global, dan 1 akun legacy. Saldo cloud merupakan saldo global, bukan saldo per outlet.

## Aturan keselamatan yang wajib dipertahankan

1. Jangan menghapus, mengosongkan, atau mengganti `backend/data/data.json` selama pengembangan sinkronisasi.
2. Jangan menghapus antrean IndexedDB sebelum server cloud mengonfirmasi transaksi yang sama.
3. Jangan mengirim ulang 157 transaksi legacy sebagai transaksi baru. Saldo cloud sudah di-seed dari keadaan akhir backup; replay akan menggandakan perubahan saldo.
4. Gunakan ID transaksi stabil dan idempotency key unik. Retry harus menghasilkan hasil yang sama, bukan transaksi kedua.
5. Perubahan saldo cloud harus terjadi dalam satu transaksi database atomik; jangan menerima snapshot saldo dari browser sebagai nilai otoritatif.
6. Konflik stok negatif atau versi saldo harus ditahan untuk pemeriksaan, bukan dipaksa overwrite.
7. Service-role/secret key tidak boleh masuk Git, frontend, PWA, APK, log, atau chat.
8. Jangan mengaktifkan jalur cloud sampai autentikasi perangkat/pengguna dapat diverifikasi secara aman.

## Temuan skema Supabase

Tabel inti yang tersedia dan RLS aktif:
- `profiles`
- `locations`
- `inventory_items`
- `stock_balances`
- `transactions`
- `audit_logs`
- `app_settings`
- `legacy_user_accounts`

`transactions.id` bertipe text untuk mempertahankan ID legacy. Tabel transaksi memiliki `idempotency_key` unik. `stock_balances` menyimpan quantity dan version. Belum ada RPC sinkronisasi atomik yang terverifikasi dalam audit ini.

## Mengapa integrasi cloud belum boleh dinyalakan

Backend lokal memakai akun/password lokal dan JWT lokal. Supabase Edge Function dengan verifikasi JWT standar memerlukan Supabase Auth JWT, bukan JWT lokal aplikasi. Menonaktifkan verifikasi JWT tanpa pengganti autentikasi akan membuka endpoint cloud untuk penyalahgunaan. Menaruh service-role key di repository juga akan memberi akses istimewa kepada siapa pun yang dapat membaca repo.

Karena itu, langkah berikutnya harus menyelesaikan autentikasi cloud terlebih dahulu: migrasi/invite akun ke Supabase Auth, pemetaan identitas ke `profiles`, lalu Edge Function yang memvalidasi sesi pengguna. Setelah itu baru buat RPC internal yang menerima transaksi tervalidasi dan menerapkan perubahan stok secara atomik.

## Urutan implementasi aman

- [x] Pertahankan backend lokal dan antrean offline yang sudah ada.
- [x] Impor data legacy dan verifikasi jumlah record.
- [x] Audit titik masuk transaksi lokal, antrean browser, skema cloud, dan batas autentikasi.
- [ ] Siapkan akun Supabase Auth dan pemetaan `profiles` tanpa menghapus akun lokal.
- [ ] Buat RPC transaksi idempoten dengan lock/version saldo dan validasi perubahan stok.
- [ ] Buat Edge Function dengan autentikasi pengguna yang diverifikasi; service key hanya di environment Edge Function.
- [ ] Tambahkan outbox cloud durable di backend lokal. Jangan mengandalkan antrean browser saja.
- [ ] Tambahkan pull cloud dengan cursor stabil dan aturan konflik untuk edit/hapus/koreksi.
- [ ] Uji pada salinan data: offline, reconnect, retry, restart, duplikasi, dua perangkat, konflik saldo, dan backup/restore.
- [ ] Aktifkan untuk produksi hanya setelah hasil uji cocok dan ada backup terverifikasi.

## Status audit

Audit ini tidak mengubah saldo cloud, transaksi legacy, database lokal, ataupun perilaku produksi aplikasi. Sinkronisasi cloud belum aktif. Ini disengaja agar tidak ada data yang dikorbankan selama rancangan autentikasi dan aturan konflik belum lengkap.

# Tahap autentikasi cloud INSAN Stock

Tanggal: 19 Desember 2026

Dokumen ini menjadi gerbang sebelum sinkronisasi transaksi online/offline diaktifkan.

## Kondisi saat ini

- Login aplikasi yang ada menggunakan autentikasi lokal dan JWT lokal.
- Supabase Auth belum memiliki akun pengguna aplikasi yang terverifikasi.
- Tabel `profiles` menghubungkan `user_id` ke `auth.users.id`.
- Akun legacy `insanadmin` sudah dicatat di `legacy_user_accounts`, dengan status `requires_password_reset`.
- Jangan menganggap password/hash lokal sebagai kredensial Supabase Auth.
- Service role/secret key tidak boleh dimasukkan ke repository atau frontend.

## Langkah onboarding admin yang aman

1. Admin membuat/menerima undangan akun melalui Supabase Auth dengan alamat email yang dikendalikan admin.
2. Admin menyelesaikan verifikasi dan menetapkan password baru melalui alur Supabase Auth resmi.
3. Backend tepercaya memeriksa identitas dari Supabase Auth, bukan mempercayai username/role dari request browser.
4. Buat satu baris `profiles` untuk UUID Auth yang telah diverifikasi, username yang unik, role `admin`, dan `is_active=true`.
5. Verifikasi login dengan sesi Supabase Auth dan pastikan policy hanya mengizinkan profil aktif.
6. Jangan hapus akun lokal sampai jalur login cloud dan pemulihan lokal lulus uji.

## Keputusan keamanan

- Tidak ada akun Auth yang dibuat dalam tahap ini karena belum ada alamat email admin yang dikonfirmasi dan belum ada persetujuan untuk menetapkan identitas cloud.
- Jangan menebak email dari username legacy.
- Jangan menyalin password hash lama atau membuat password sementara yang diketahui publik.
- Jangan menurunkan RLS atau menonaktifkan pemeriksaan JWT demi mempercepat integrasi.
- Jangan menambahkan service-role key ke GitHub Actions, source code, APK, frontend, atau log. Untuk Edge Functions, gunakan secret yang dikelola Supabase.
- Edge Function untuk sinkronisasi wajib memverifikasi sesi pengguna terlebih dahulu. Jangan memakai `verify_jwt=false` tanpa validasi autentikasi pengganti yang benar.

## Tahap transaksi setelah onboarding

Setelah profil admin cloud diverifikasi:
1. Implementasikan RPC internal yang memvalidasi `auth.uid()` dan profil aktif.
2. Terapkan idempotency key unik dan ID transaksi stabil.
3. Kunci saldo saat perubahan dilakukan, tolak hasil saldo negatif, dan simpan ledger serta saldo dalam satu transaksi database.
4. Gunakan cursor stabil untuk pull transaksi cloud ke perangkat.
5. Pertahankan antrean lokal sampai server memberi acknowledgement yang cocok.
6. Jalankan tes pada salinan data, bukan pada saldo produksi.

## Kriteria lulus

- Login Supabase Auth berhasil untuk admin yang diverifikasi.
- User nonaktif ditolak.
- User staff tidak dapat menjalankan operasi admin.
- Retry request yang sama tidak membuat transaksi atau perubahan saldo kedua.
- Dua perangkat tidak dapat menimpa perubahan saldo secara diam-diam.
- Putus koneksi/restart tidak menghilangkan antrean lokal.
- Hasil akhir cloud cocok dengan ledger uji dan backup lokal.

Status: menunggu identitas email admin yang dikonfirmasi. Tidak ada perubahan data produksi yang dilakukan oleh dokumen ini.

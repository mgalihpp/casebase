<div align="center">

<img src="public/logo.svg" alt="Logo SQL Quest" width="128" />

# 🕵️ SQL Quest (CaseBase)

**Belajar SQL dengan memecahkan kasus detektif.**

Website mobile-first: setiap query yang kamu tulis membuka bukti baru, sampai pelakunya ketahuan.

[![CI](https://github.com/mgalihpp/casebase/actions/workflows/ci.yml/badge.svg)](https://github.com/mgalihpp/casebase/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![tRPC](https://img.shields.io/badge/tRPC-11-2596BE?logo=trpc&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
<br>
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Drizzle](https://img.shields.io/badge/Drizzle_ORM-C5F74F?logo=drizzle&logoColor=black)
![Better Auth](https://img.shields.io/badge/Better_Auth-000000)
![sql.js](https://img.shields.io/badge/sql.js-WebAssembly-654FF0?logo=webassembly&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white)

</div>

---

## Tentang

SQL Quest mengajarkan SQL lewat cerita. Kamu berperan sebagai detektif yang menyelidiki database kasus: daftar transfer, rekaman CCTV, alibi tersangka, dan sebagainya. Setiap misi mengajarkan satu konsep SQL, memberi contoh, lalu memintamu menulis query sendiri. Bukti yang terkumpul masuk ke **berkas**, dan di akhir kasus kamu menginterogasi tersangka.

Target utamanya pemula yang ingin belajar SQL dari HP, kapan saja, tanpa perlu memasang database sendiri.

## Fitur

- 🗂️ **10 kasus, 60 node**: setiap kasus punya misi, kado, dan interogasi (boss) di akhir.
- ⚡ **Query jalan di browser** dengan sql.js (WebAssembly). Tidak ada server sandbox, hasilnya instan.
- 🔒 **Penilaian di server.** Kunci jawaban tidak pernah dikirim ke browser, jadi XP dan peringkat tidak bisa dicurangi.
- 📁 **Berkas kasus**: bukti dari tiap misi tersimpan dan bisa dibuka lagi kapan saja.
- 🎮 **Mekanik game**: XP, nyawa, koin, streak harian, dan lencana.
- 🏆 **Liga mingguan** dengan papan peringkat, diperbarui otomatis lewat Vercel Cron.
- 👥 **Kelas**: bergabung ke kelas dosen lewat kode kelas.
- 🔑 **Login** dengan email + password atau Google, termasuk atur ulang kata sandi.
- 📱 **Mobile-first**, tetap nyaman dipakai di desktop.

## Daftar kasus

| # | Kasus | Materi |
| --- | --- | --- |
| 01 | Pencurian di Gudang | `SELECT`, `WHERE`, `ORDER BY`, `LIMIT`, `GROUP BY` |
| 02 | Jejak Perusahaan Cangkang | Dasar query dan `JOIN` |
| 03 | Rekaman CCTV yang Hilang | `INSERT`, `UPDATE`, `DELETE` |
| 04 | Tersangka Tanpa Alibi | `NULL`, `JOIN`, `LEFT JOIN` |
| 05 | Saksi Kunci | Subquery, `IN`, `NOT IN` |
| 06 | Rantai Transaksi Mencurigakan | CTE (`WITH`) |
| 07 | Peta Kejahatan Kota | Window function: `ROW_NUMBER`, `RANK`, `SUM OVER`, `LAG` |
| 08 | Sandi di Pesan Rahasia | `LIKE`, fungsi teks dan tanggal, `CASE` |
| 09 | Arsip dari Nol | `CREATE TABLE`, `PRIMARY KEY`, `ALTER TABLE`, `FOREIGN KEY` |
| 10 | Dalang di Balik Layar | `CREATE VIEW` dan view bertumpuk |

## Cara kerja singkat

```
Browser                         Server (Vercel)              PostgreSQL
───────                         ───────────────              ──────────
Tulis query ─► sql.js (lokal)
             hasil instan
Tekan Cek ───────────────────►  tRPC mission.check
                                nilai ulang jawaban  ──────► simpan XP,
                                                             progres, liga
```

Database produksi tidak pernah menerima query dari pengguna. Detail dan alasan setiap keputusan ada di [ARCHITECTURE.md](ARCHITECTURE.md).

## Menjalankan secara lokal

**Prasyarat:** [Bun](https://bun.sh) dan database PostgreSQL.

```bash
# 1. Pasang dependensi
bun install

# 2. Siapkan environment
cp .env.example .env
```

Isi `.env`:

| Variabel | Keterangan |
| --- | --- |
| `DATABASE_URL` | Koneksi PostgreSQL. Untuk Supabase pakai Transaction pooler (port 6543) |
| `DIRECT_URL` | Opsional. Koneksi untuk migrasi drizzle-kit (Supabase: Session pooler, port 5432) |
| `BETTER_AUTH_URL` | URL aplikasi, misalnya `http://localhost:3000` |
| `BETTER_AUTH_SECRET` | Buat dengan `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Opsional, untuk login Google |
| `CRON_SECRET` | Pelindung endpoint cron liga |

```bash
# 3. Siapkan database dan data contoh
bun run db:migrate
bun run db:seed

# 4. Jalankan
bun run dev
```

Buka http://localhost:3000.

## Perintah

| Perintah | Fungsi |
| --- | --- |
| `bun run dev` | Dev server |
| `bun run build` | Build produksi |
| `bun run typecheck` | Cek tipe TypeScript |
| `bun run test` | Jalankan tes (Vitest) |
| `bun run lint` | Lint (Biome) |
| `bun run format` | Format kode (Biome) |
| `bun run db:migrate` | Jalankan migrasi Drizzle |
| `bun run db:seed` | Isi data contoh |

## Menambah kasus

Kasus adalah data, bukan kode. Untuk menambah kasus, buat file JSON baru di [`casebase/sql/`](casebase/sql/) dengan format yang dijelaskan di [`casebase/README.md`](casebase/README.md), lalu jalankan seed.

## Struktur folder

```
casebase/     Konten kasus (JSON)
src/app/      Halaman dan route Next.js
src/features/ Logika per domain (misi, kursus, liga, profil, dll.)
src/server/   tRPC API dan skema database
drizzle/      Migrasi database
tests/        Tes Vitest
```

## Dokumen lain

- [ARCHITECTURE.md](ARCHITECTURE.md): arsitektur dan keputusan desain
- [AGENTS.md](AGENTS.md): aturan kerja di repo ini (untuk kontributor dan agen AI)
- [casebase/README.md](casebase/README.md): format konten kasus

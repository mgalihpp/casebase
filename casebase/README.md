# Casebase

Konten kasus disimpan sebagai data terpisah dari kode (DC-MNT-01). Kasus baru cukup ditambah sebagai file JSON di sini.

## Struktur

```
casebase/
  README.md
  sql/                       Satu folder per kursus (course)
    01-pencurian-di-gudang.json
    02-jejak-perusahaan-cangkang.json
    03-rekaman-cctv-yang-hilang.json
    04-tersangka-tanpa-alibi.json
    05-saksi-kunci.json
    06-rantai-transaksi-mencurigakan.json
    07-peta-kejahatan-kota.json
    08-sandi-di-pesan-rahasia.json
    09-arsip-dari-nol.json
    10-dalang-di-balik-layar.json
  pg/                        Kursus PostgreSQL bersama Pogi
    01-lukisan-yang-tertukar.json
  lite/                      Kursus SQLite bersama Lumi
    01-ponsel-di-halte.json
  mongo/                     Kursus MongoDB bersama Doku
    01-paket-tanpa-isi.json
```

## Format

Satu kasus = satu file JSON, sesuai SDD 5.1 (`docs/claude/SDD.md`).

- `course`, `number`, `title`, `story`, `seed`: identitas dan data contoh kasus.
- `nodes`: 6 node per kasus (3 misi, 1 kotak bukti, 1 misi, 1 interogasi). Tiap misi dan interogasi wajib punya `bukti`: nama bukti yang didapat setelah tuntas. Bukti ini ditampilkan di briefing, di layar misi tuntas, di catatan node peta, dan dikumpulkan di berkas. Tulis sebagai nama barang bukti, bukan kesimpulannya, supaya tidak membocorkan jawaban. Briefing juga memakai `cerita` (satu atau dua kalimat cerita yang membuka misi) dan `pelajaran` (penjelasan singkat materi misi). Keduanya wajib untuk misi dan interogasi.
- `contoh`: wajib untuk setiap misi (`type: "mission"`). Isinya query contoh yang dipecah jadi `bagian`, masing-masing `{ "kode", "arti" }`. Query lengkapnya adalah semua `kode` digabung dengan spasi. `arti` menjelaskan fungsi bagian itu dalam satu kalimat. `hasil` (`columns`, `rows`) boleh diisi dan harus sama persis dengan hasil query di `seed`. Contoh dikirim ke browser, jadi query-nya tidak boleh sama dengan kunci jawaban soal `write` di node itu. Pakai nilai, kolom, atau syarat yang berbeda.
- Setiap misi punya 3 sampai 4 soal yang naik bertahap. Soal pertama bukan `write` (biasanya `pilih`), di tengah ada `susun` atau `lengkapi`, dan soal terakhir `write`.
- `tersangka`: daftar tersangka. Tampil di berkas setelah semua misi biasa selesai, menjelang interogasi.
- `kesimpulan`: siapa pelakunya atau apa hasil kasus, dua sampai empat kalimat. Wajib. Hanya ditampilkan di berkas setelah semua misi kasus selesai, jadi boleh membuka jawaban. Isinya harus cocok dengan `seed` dan `tersangka`.
- `questions`: soal per node. `answer` adalah kunci jawaban dan tidak boleh dikirim ke browser.
- `boleh`, `wajib`, `aturanKolom`: batasan query yang diterima.
- `pemeriksa`: diisi hanya untuk soal yang mengubah data.
- Tipe soal: `write`, `pilih`, `susun`, `lengkapi`, dan tiga tipe interaktif.
  - `tebak`: ketuk baris yang lolos. Isi `columns`, `rows`, dan `answer` (indeks baris).
  - `salah`: ketuk token yang keliru, lalu pilih perbaikan. Isi `tokens`, `wrongIndex`, `options`, `fixIndex`.
  - `pasang`: pasangkan `kiri` dengan `kanan`. `answer[i]` adalah indeks `kanan` untuk `kiri[i]`.
  - `lengkapi`: query dengan celah `___` di `template`, diisi kata dari `bank`. `answer[i]` adalah indeks `bank` untuk celah ke-i. Satu sampai empat celah. Template yang sudah diisi harus bisa dijalankan di `seed`.
- Kursus MongoDB (`mongo/`): `seed` ditulis sebagai `db.<koleksi>.insertMany([...])`. `answer`, `contoh`, dan `template` memakai sintaks mongosh seperti `db.paket.find({ nilai: { $gt: 10 } })`. `boleh` berisi nama metode (`find`, `aggregate`, ...), `wajib` boleh berisi operator (`$gt`) atau jalur field (`penerima.kota`). Hasil query diratakan jadi tabel: objek bersarang jadi kolom bertitik, array jadi teks.
- Kasus dikerjakan berurutan menurut `number`. Kasus berikutnya terbuka setelah semua node kasus sebelumnya tuntas.

Sebelum dipakai, cocokkan `seed` dengan prototipe (lihat catatan di `docs/claude/kasus-01.md`).

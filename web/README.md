# Workspace UML dan compiler C

Dari root repositori, instal dependensi sekali dengan Node.js dan npm. Layanan menggunakan Python 3. Perintah berikut telah diuji pada Windows dengan Python 3.12 dan Node.js 24.

```powershell
npm ci --prefix web
python web/server.py
```

Buka <http://127.0.0.1:8000>. Pada startup layanan mengompilasi dan menjalankan program pemeriksaan. Toolchain utama adalah Clang dan wasm-ld lokal dengan target wasm32-wasi. Worker memakai filesystem virtual untuk C dan batas waktu terpisah untuk build serta run. Jika dependensi Node tidak terpasang, layanan dapat memakai Docker dengan image lokal `gcc:14-bookworm`. Mode server statis mendukung editor dan transpilasi.

## Demo lima menit

1. Muat `examples/door_model.json` melalui **Buka Model**. Periksa Door di tab **State Machine**. Pilih **Door · Urutan event** dalam konsol. Buka `main.c` di panel kanan untuk melihat pengiriman event.
2. Tekan **Compile** lalu **Run**. Output yang diharapkan berurutan adalah Closed, Open, Closed, Locked dan Closed. Ubah argumen event untuk mencoba urutan lain.
3. Muat `examples/calculator.json`. Pilih **Calculator ? add()** dengan argumen `2, 3` dan tekan **Build & Run**. Ubah `return a + b` menjadi `return a - b` pada model, pilih kembali skenarionya dan bangun ulang. Bandingkan 5 dengan -1.
4. Buka `web/fixtures/counter.json`, pilih operasi sum dan isi argumen 6. Hasil yang diharapkan adalah 8. Gunakan `web/fixtures/vending.json` untuk mencoba mesin penjual dengan logika persediaan sederhana.
5. **Unduh proyek** menyimpan ZIP yang berisi seluruh source termasuk driver yang terlihat, header runtime serta perintah build GCC di BUILD.txt. Di komputer Windows dengan MinGW, hasil build ulang tersebut dapat dijalankan sebagai program Windows.

Pemilih kelas di toolbar visual mengatur state machine dan aksi yang ditampilkan. Perubahan editor model membatalkan hasil build sebelumnya. Tombol Stop berlaku untuk pekerjaan yang sedang berjalan. Pesan kesalahan OAL ada di konsol Transpilasi. Periksa referensi kelas, atribut, relasi, event dan binding pada model sumber ketika transpilasi gagal.

## Verifikasi

Dari root jalankan `npm --prefix web test`. Pengujian OAL membangun fixture dengan GCC lokal sebagai pembanding. Pengujian layanan memakai toolchain terpasang dan membuka server loopback sementara. Pengujian browser memakai Chrome atau Edge dengan profil sementara. Variabel lingkungan `CHROMIUM` dapat menunjuk ke executable Chromium lain. Untuk mengambil tangkapan layar, atur `SCREENSHOTS` ke direktori tujuan.

```powershell
node web/test-diagrams.cjs
node web/test-oal.cjs
python -B -m unittest discover -s web -p test_server.py -v
node web/test-browser.cjs
```

Versi keyword yang dipakai adalah daftar 50 kata pada gambar di master prompt. Hasil pewarnaan atau pengenalan token tidak mengukur cakupan eksekusi; gunakan tes compiler dan runtime di atas untuk memverifikasi perilaku.

`examples/xtuml_vending_full.json` menggunakan `MachineState` pada `VendingMachine.currentState` serta `PaymentStatus` pada atribut `Transaction.status` dan `Payment.status`. Transpilasi menghasilkan `UML_Enums.h`; nilai enum dipetakan ke konstanta C dan assignment OAL seperti `assign t.status = "Completed";` divalidasi terhadap nilai enum.

Tes `node web/test-oal.cjs` membangun dan menjalankan model vending dengan GCC: memilih produk melalui event berpayload, meminta QR, memproses `PaymentSuccess`, lalu memeriksa state, enum, stok dan keluaran aktual. Operasi `PaymentService`, `InventoryService` dan `Dispenser` dalam fixture adalah adapter OAL lokal yang mencatat ke stdout, bukan koneksi ke penyedia QRIS atau perangkat keras. `validatePayment()` menolak pembayaran (`false`) dan `getStockStatus()` memakai `-1` sebagai status belum tersedia. Tes keyword memeriksa 50 kata dalam bentuk lower-case, UPPER-CASE dan kapitalisasi awal (150 token).

## Matriks perilaku 50 keyword OAL

Kolom bukti menunjuk ke skenario/model dalam `test-oal.cjs`; semuanya dijalankan melalui compiler C99 dan GCC, kecuali `TOK` yang menguji tokenisasi dan penolakan keyword sebagai identifier. Kesalahan bertipe/scope juga harus menghasilkan diagnostik OAL, bukan C yang tampak berhasil.

| Keyword | Konteks dan semantik yang diuji | Bukti |
|---|---|---|
| `across` | Menentukan relasi pada operasi relate/unrelate. | `Enrollment`, `Links` |
| `and` | Menggabungkan kondisi boolean; operand angka ditolak. | `Links`, `InvalidBooleanOperand` |
| `any` | Memilih paling banyak satu objek dari extent atau navigasi. | `Links`, `Delete related instance` |
| `assign` | Menulis atribut dan membuat/mengubah variabel lokal. | `Counter`, `String transform` |
| `assigner` | Reserved-only; pengiriman ke mesin kelas memakai target `KL class`. | `TOK`, `Routing` |
| `break` | Mengakhiri loop terdekat. | `Counter` |
| `bridge` | Menjalankan binding `LOG::LogInfo`, `MATH::abs` dan adapter vending. | `Calls`, vending |
| `by` | Memulai seleksi melalui jalur relasi. | `Enrollment`, `Links` |
| `cardinality` | Mengembalikan jumlah anggota koleksi hasil seleksi. | `Enrollment`, `Links` |
| `class` | Mengarahkan event ke mesin kelas/assigner. | `Routing` |
| `continue` | Melanjutkan iterasi loop terdekat. | `Counter` |
| `create` | Membuat objek/event-instance dan gagal eksplisit saat pool habis. | `Store`, `Event payload`, `Pool exhaustion` |
| `creator` | Mengirim event dengan flag creation ke mesin instance. | `Routing` |
| `delete` | Menghapus objek dari pool dan membersihkan link relasinya. | `Store`, `Enrollment`, `Delete related instance` |
| `each` | Mengiterasi seluruh elemen koleksi. | `Store` |
| `elif` | Memilih cabang bersyarat setelah kondisi sebelumnya false. | `Counter` |
| `else` | Menjalankan cabang fallback. | `Counter`, `Links` |
| `empty` | Menguji referensi/koleksi kosong. | `Enrollment`, `Links`, `Delete related instance` |
| `end` | Menutup blok `if`, `while` dan `for`; blok tidak lengkap ditolak. | `Counter`, validasi OAL |
| `event` | Membawa event dan payload melalui dispatcher state machine. | `Event payload`, `Relay enum payload`, `Relay string payload` |
| `false` | Literal boolean dapat dipakai dalam kondisi/logika. | `Links` |
| `for` | Membentuk loop koleksi; break/continue berlaku di dalam loop. | `Store`, `Counter` |
| `from` | Memilih objek dari extent kelas. | `Store`, `Links` |
| `generate` | Mengirim event langsung atau mengirim event-instance tersimpan. | `Relay string payload`, `Relay direct string payload`, `Routing` |
| `if` | Mengevaluasi kondisi boolean; string/nilai bukan boolean ditolak. | `Counter`, `StringCondition` |
| `in` | Mengikat variabel iterasi pada koleksi di `for each`. | `Store` |
| `instance` | Membuat objek maupun event-instance sesuai konteks grammar. | `Store`, `Event payload` |
| `instances` | Menelusuri extent dengan banyak instance. | `Store`, `Links` |
| `many` | Menghasilkan koleksi berisi seluruh kecocokan. | `Store`, `Enrollment` |
| `not` | Negasi boolean; operand non-boolean ditolak. | `Links`, `InvalidBooleanOperand` |
| `not_empty` | Menguji keberadaan objek/anggota koleksi. | `Links`, vending |
| `object` | Memilih grammar pembuatan/penghapusan objek. | `Store`, `Pool exhaustion` |
| `of` | Menentukan kelas objek/event pada create. | `Store`, `Event payload` |
| `one` | Memilih satu objek; navigasi many pada `select one` ditolak. | `Enrollment`, `Links` |
| `or` | Menggabungkan kondisi boolean. | `Links`, `InvalidBooleanOperand` |
| `param` | Membaca parameter operasi bernama dan memeriksa tipenya. | `Counter`, `Calls` |
| `rcvd_evt` | Membaca payload event bertipe di aksi state. | `Event payload`, `Relay enum payload`, `Relay string payload` |
| `relate` | Membuat link dengan arah, multiplicity dan kelas asosiasi. | `Enrollment`, `Links`, `Association multiplicity violation` |
| `related` | Memulai seleksi melalui hubungan objek. | `Enrollment`, `Links` |
| `return` | Mengembalikan nilai bertipe; hasil teramati dari program C. | `Counter`, `CalculatorSystem`, `String transform` |
| `select` | Memilih any/one/many dengan filter `where`. | `Store`, `Enrollment`, `Links` |
| `selected` | Merujuk kandidat dalam filter seleksi saja. | `Store`, `Links`; di luar filter ditolak |
| `self` | Mengakses atribut dan operasi instance yang sedang aktif. | `Counter`, `Event payload`, vending |
| `to` | Menentukan penerima event atau tujuan relasi. | `Routing`, seluruh skenario event/relasi |
| `transform` | Memanggil operasi kelas/instance dengan parameter bernama. | `Calls`, `String transform` |
| `true` | Literal boolean dapat dipakai dalam kondisi/logika. | `Links` |
| `unrelate` | Menghapus link spesifik sebelum navigasi/penghapusan. | `Enrollment`, `Links` |
| `using` | Mengikat instance kelas asosiasi pada relasi. | `Enrollment`, `Links` |
| `where` | Memfilter extent/navigasi memakai `selected`. | `Store`, `Links` |
| `while` | Mengulang selama kondisi boolean; menjalankan break/continue. | `Counter` |

`assigner` sengaja tidak memiliki sintaks aksi mandiri pada dialek ini: ia dicadangkan dan diuji sebagai keyword, sedangkan mesin assigner dicapai dengan `generate ... to <KL> class`. Tiga ejaan keyword diuji secara terpisah (150 kasus); batas token, kapitalisasi campuran, identifier serupa, string dan komentar juga diuji. `MATH::abs` dan `LOG::LogInfo` adalah binding lokal demo, bukan layanan eksternal. Runtime membatasi pool objek dan antrean event ke 32 serta extent link ke 16 secara default; kehabisan kapasitas dan pelanggaran multiplicity menghasilkan exit nonzero dengan diagnostik di stderr.

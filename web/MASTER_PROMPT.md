# Master prompt perubahan workspace UML ke C di `web/`

## Misi dan batas pekerjaan

Bertindaklah sebagai engineer yang bertanggung jawab atas aplikasi web, pemodelan UML, implementasi bahasa OAL dan integrasi compiler C. Kerjakan perubahan langsung di repositori ini hingga dapat didemonstrasikan dari browser. Baca kode yang ada, catat hasil tes awal, implementasikan, jalankan tes, perbaiki kegagalan, lalu laporkan bukti. Jangan berhenti pada rancangan, mockup atau pseudocode.

Ubah hanya berkas di `web/`. Boleh menambah modul JavaScript, layanan build lokal, konfigurasi, fixture, tes dan dokumentasi di sana. Gunakan `examples/`, `runtime_c/` dan `compiler/` sebagai referensi baca saja. Pertahankan JavaScript dan SVG yang sudah ada selama memadai. Hindari penulisan ulang aplikasi, perubahan CLI Python, dan perubahan desain yang tidak terkait.

**Kriteria utama revisi ini adalah pengguna dapat membuktikan bahwa kode C yang tampil di panel kanan benar-benar dibangun dan dijalankan.** Pisahkan ketiga tahap berikut dalam fungsi, tombol, log, status dan pengujian.

| Tahap | Pemicu | Masukan dan hasil | Bukti keberhasilan |
|---|---|---|---|
| Transpilasi otomatis | Buka, tempel atau edit model valid di kiri | JSON atau xtUML → model kanonik → berkas C di kanan | Berkas `.h`, `.c` dan `main.c` sesuai revisi terkini |
| Compile / Build | Pengguna menekan **Compile** | Compiler C mengompilasi semua unit C dan linker menghasilkan executable | Proses build sukses dan artefak terbentuk |
| Run | Pengguna menekan **Run** atau **Build & Run** | Eksekusi artefak hasil build yang sesuai revisi | Program benar-benar dimulai, keluaran dan status terminasi tercatat |

Status “C sudah dibuat” hanya berlaku untuk transpilasi. Bedakan “Build berhasil”, “Program selesai dengan exit code 0” dan “Skenario lulus”. Exit code 0 sendiri belum membuktikan logika UML atau OAL benar. Tombol **Build & Run** harus memungkinkan dosen menguji program dalam satu klik setelah model dimuat.

## 1. Audit titik perubahan

Konfirmasi kondisi berikut pada revisi yang sedang dikerjakan. Ikuti nama aktual jika sudah berubah.

| Lokasi | Masalah yang harus diselesaikan |
|---|---|
| `web/index.html`, `web/style.css` | `compileBtn` masih bertuliskan “Compile / Translate”, `stmTabClassName` dan pilihan berkas awal memuat nama preset. Pertahankan dua panel, editor C hanya-baca, navigasi tiga tab dan area diagram. Tambahkan pemilih kelas, kontrol build dan konsol yang bisa diubah ukurannya atau dilipat. |
| `web/app.js` | Telusuri `syncCanonicalState`, `compileCanonicalModelToC`, listener editor, impor file, preset, reset dan shortcut. Impor masih memanggil `compileBtn.click()`. Putuskan hubungan ini sebelum menghubungkan tombol ke compiler C. |
| `web/app.js` | `buildDrawioStateMachineData` memprioritaskan `VendingMachine`, koordinat preset dan `Idle`. `renderVisualActionDiagram` menyusun baris teks secara linear. Perbaiki juga `renderVisualWorkspace`, `renderDrawioStateMachineSvg` dan `verifyDrawioDiagrams`. |
| `web/compiler.js` | `UMLToC.compile(rawText)` saat ini menghasilkan source. Periksa `_normalizeXtuml`, `_extractTransitionsFromSTT`, `_parseOps`, `buildModel`, `validate`, `generateVisualizations`, `generateHeader`, `generateSource` dan `generateMain`. Ada asumsi pemilik event/tabel adalah kelas ID 2, penggantian teks per baris pada body, satu instance statis per kelas serta dispatcher yang hanya mengganti state. |
| `web/xtuml_parser.js` | Pemilihan pemilik berdasarkan `within` terakhir atau kelas pertama berisiko mencampur mesin antarberkas. Pertahankan identitas kelas dan isi aksi ketika mengimpor. |
| `web/tests.js`, `web/test-runner.js`, `web/README.md` | Pertahankan tes regresi yang masih valid. Pisahkan hasil tes JavaScript dari pengujian compiler dan program C. Perbarui cara menjalankan aplikasi. |

## 2. Satu alur data untuk semua masukan

1. Sediakan satu jalur `parse → normalize → validate → transpile → publish`. Gunakan `window.canonicalXtUmlJson` untuk model ternormalisasi. Simpan teks mentah dan lokasi sumber terpisah agar kursor, komentar dan format input tidak hilang. Jangan membaca ulang JSON lama saat perubahan berasal dari Visual atau XML.
2. Dukung JSON native `classes[]`, envelope xtUML `model[]`, teks BridgePoint `.xtuml` yang didukung parser proyek dan impor beberapa berkas `.xtuml`. Pertahankan XML/XMI. Beri label **Buka Model** dan perbarui petunjuk editor agar pengguna tahu format yang diterima. Jika dialek tidak dikenal, laporkan format dan berkas yang bermasalah.
3. Parse per berkas dan per blok pemilik. Gabungkan fragmen berdasarkan ID atau nama lengkap beserta namespace. Resolusi referensi lintas berkas dilakukan setelah seluruh deklarasi terbaca. Jangan menggabungkan teks mentah lalu memakai satu pemilik global. Laporkan konflik definisi dan kombinasi format yang ambigu.
4. Jalankan transpilasi otomatis saat impor selesai, saat preset dipilih, saat perubahan visual disimpan dan setelah jeda ketik sekitar 250 ms. Pertahankan sumber mentah saat pengguna mengetik. Bila perlu, pertahankan `UMLToC.compile` sebagai alias kompatibilitas untuk tes lama. Gunakan nama `transpile` untuk API utama pembuat source.
5. Publikasikan `generatedFiles`, daftar berkas dan isi editor sebagai satu revisi. Pertahankan pilihan berkas jika masih tersedia. Salin, unduh dan build harus menggunakan isi berkas yang sama. Mengganti berkas tampilan atau kelas diagram tidak mengubah revisi C.
6. Begitu ada perubahan input, tandai build lama kedaluwarsa, termasuk selama debounce. Pakai nomor revisi untuk menolak hasil asinkron lama. Tombol build harus menunggu validasi terbaru. Jika sintaks model salah, input kosong atau reset, bersihkan hasil lama atau beri penanda kedaluwarsa yang jelas dan nonaktifkan build/run lama. Bila struktur valid tetapi OAL salah, diagram tetap dapat diperiksa bersama diagnostik. Jangan memublikasikan C parsial sebagai siap dibangun.
7. Pertahankan pan, zoom, fit, editor kelas, preset, inspeksi semantik, salin dan unduh. Jangan menghapus state, aksi, parameter atau relasi saat berpindah tab. Jika ekspor XML tidak mampu merepresentasikan sebagian informasi, pertahankan data kanonik dan jelaskan batasannya.

## 3. State diagram mengikuti kelas yang dipilih

### Identitas dan pemilihan

- Bedakan kelas UML aktif yang memiliki perilaku dari kelas yang sedang dipilih di UI. Simpan `selectedClassId` di state UI. Gunakan ID stabil termasuk ID 0, atau identitas berkualifikasi jika ID tidak tersedia. Jangan mengandalkan indeks array. Pertahankan pilihan saat rename dan render ulang.
- Hubungkan klik dan aktivasi keyboard pada kartu kelas dengan dropdown **Kelas** di tab State Machine dan Action (OAL). Pertahankan akses ke editor kelas. Tampilkan nama kelas terpilih di judul, sorot kartu dan sinkronkan dropdown. Bila terdapat mesin instance serta mesin kelas, sediakan pilihan jenis mesin di bawah kelas yang sama.
- Untuk model baru atau kelas terpilih yang dihapus, pilih kelas aktif pertama dengan state machine yang dapat dirender sesuai urutan model. Jika tidak ada, pilih kelas pertama bila tersedia dan tampilkan kondisi kosong. Jangan mempertahankan pilihan dari dokumen berbeda hanya karena ID kebetulan sama.
- Jika pengguna memilih kelas pasif atau kelas tanpa state, kosongkan SVG lama dan tampilkan “Kelas <nama> tidak memiliki state machine” atau “Belum ada state pada kelas <nama>”. Jangan diam-diam menampilkan kelas lain. Aksi metode kelas pasif tetap dapat dilihat. Jika model kosong, kosongkan pilihan, judul dinamis dan diagram.
- Hormati `is_active` eksplisit. Bila atribut tidak ada, inferensikan dari definisi mesin yang berisi state. Jika metadata saling bertentangan, tampilkan diagnostik yang dapat ditindaklanjuti. Pemilihan di UI tidak boleh mengubah `is_active` ataupun membatasi pembangkitan C hanya pada satu kelas.

### Normalisasi dan aturan gambar

1. Bentuk satu representasi mesin per pemilik untuk SVG, diagram aksi, validasi, enum C dan dispatcher. Simpan ID, nama, nomor asli, initial/final, event beserta parameter, aksi entry/exit, sumber, target, guard dan efek transisi jika tersedia. Jaga ID string dan angka nol. Buat pemetaan eksplisit ke nilai enum C unik.
2. Utamakan tabel transisi lokal yang eksplisit. Untuk tabel global, tentukan pemilik per baris dari metadata kelas, identitas event dan referensi state yang tidak ambigu. Dukung format tabel datar, bersarang dan objek yang sudah dikenali proyek. Gunakan transisi native atau bentuk `state_event/next_state` sesuai format jika tabel tidak tersedia. Jangan menggandakan edge atau menghubungkan event kelas lain berdasarkan nama saja. Laporkan sumber yang bertentangan, referensi hilang dan pemilik ambigu.
3. Untuk mesin datar, pilih satu initial eksplisit walau bukan elemen pertama. Jika tidak ditentukan, gunakan aturan awal format sumber, lalu state pertama dengan peringatan bila masih belum diketahui. Jika ada beberapa initial eksplisit, laporkan kesalahan. Jangan menebak dari nama `Idle`. Gunakan hasil yang sama untuk panah awal, fungsi init dan create di C.
4. Gambar titik hitam awal dengan satu panah ke initial, state bersudut membulat, final berupa lingkaran konsentris hanya bila didefinisikan, serta panah berarah berlabel `event [guard] / efek`. Hilangkan bagian label yang kosong. Bedakan self-transition eksternal berupa loop berpanah dari transisi internal. Pisahkan edge paralel dan berlawanan arah. Tampilkan ringkasan aksi dengan akses ke teks lengkap.
5. Hitung tata letak dari graf dan ukuran teks. Alokasikan ruang untuk siklus, state terpisah, label panjang dan loop. Hindari node bertumpuk, panah menembus node lain dan label terpotong. Pertahankan pan/zoom dan lakukan fit setelah tab terlihat atau kelas berganti. Escape seluruh teks dari model sebelum memasukkannya ke HTML/SVG.
6. Perbarui pemeriksa diagram agar membandingkan ID dan endpoint SVG dengan mesin kelas terpilih, termasuk loop. Sesuaikan larangan kurva dan garis banyak segmen khusus untuk routing state yang sah. Pertahankan pemeriksaan diagram kelas. Uji bahwa pergantian pilihan menghilangkan seluruh elemen milik kelas sebelumnya.

## 4. Implementasi BridgePoint OAL

### Daftar acuan yang wajib dipenuhi

Gunakan tepat **50 keyword** dari gambar pengguna, Tabel B-1. Tabel berikut disalin sesuai urutan gambar agar prompt dapat dipakai tanpa lampiran.

| 1 | 2 | 3 | 4 |
|---|---|---|---|
| `across` | `and` | `any` | `assign` |
| `assigner` | `break` | `bridge` | `by` |
| `cardinality` | `class` | `continue` | `create` |
| `creator` | `delete` | `each` | `elif` |
| `else` | `empty` | `end` | `event` |
| `false` | `for` | `from` | `generate` |
| `if` | `in` | `instance` | `instances` |
| `many` | `not` | `not_empty` | `object` |
| `of` | `one` | `or` | `param` |
| `rcvd_evt` | `relate` | `related` | `return` |
| `select` | `selected` | `self` | `to` |
| `transform` | `true` | `unrelate` | `using` |
| `where` | `while` | | |

Setiap keyword harus dikenali dalam tiga bentuk, misalnya `not_empty`, `NOT_EMPTY`, `Not_empty` serta `rcvd_evt`, `RCVD_EVT`, `Rcvd_evt`. Kapitalisasi campuran seperti `nOt_Empty` tidak dianggap token keyword. Jangan mengubah kapitalisasi nama atau literal. Uji batas token, misalnya `className`, `selfish`, `orderId`, string dan komentar.

Gunakan [Object Action Language Reference Manual dari xtUML](https://xtuml.org/wp-content/uploads/2012/09/Object_Action_Language_Reference_Manual2.pdf) untuk sintaks, konteks dan semantik serta [tutorial OAL](https://xtuml.org/learn/action-language-tutorial/) untuk contoh. Edisi manual tersebut juga mencantumkan `send` dan `sender`. Keduanya di luar 50 kata pada gambar. Dokumentasikan perbedaan dialek dan pisahkan ekstensi dari cakupan wajib.

### Pemrosesan dan perilaku yang harus dibuktikan

Gunakan satu definisi token untuk lexer, pewarnaan editor, parser dan tes. Bangun lexer dengan posisi sumber, parser ekspresi dan blok bersarang, AST, tabel simbol, pemeriksa tipe dan generator C99. Bentuk diagram alur dari AST yang sama. Jangan menyalin baris OAL mentah ke C, memakai `eval`, atau menganggap pewarnaan keyword sebagai implementasi bahasa.

| Kelompok | Perilaku yang harus tersedia dalam program hasil build |
|---|---|
| Penugasan dan ekspresi | `assign` opsional, akses atribut `self`, parameter `param`, data event `rcvd_evt`, variabel lokal, angka, string, `true`, `false`, aritmetika, perbandingan, tanda kurung, `not`, `and`, `or` dan `return`. Periksa prioritas operator, tipe dan jalur return. |
| Kontrol alur | `if / elif / else / end if`, `while / end while`, `for each … in … / end for`, `break` dan `continue`. Pastikan lompatan menuju loop yang benar dan cabang yang tidak dipilih tidak menghasilkan efek. |
| Objek dan koleksi | `create object instance … of …`, `delete object instance …`, `select any/many … from instances of …`, filter `where` dengan `selected`, `empty`, `not_empty` dan `cardinality`. Simpan beberapa instance berbeda dan tangani kapasitas penuh, referensi kosong serta penghapusan. |
| Relasi | `relate … to … across …`, `unrelate … from … across …`, `using` untuk kelas asosiasi dan `select one/any/many … related by …`. Dukung navigasi berantai, nomor relasi, arah, peran dan multiplicity. Validasi bahwa `one` sesuai dengan kardinalitas jalur. |
| Event dan mesin | `create event instance … of … to …`, `generate` langsung dan melalui referensi event. Salin payload bertipe ke antrean, kirim ke penerima yang benar dan baca melalui `rcvd_evt`. Bedakan instance biasa, penciptaan melalui `creator` dan mesin tingkat kelas melalui `class`. Kenali `assigner` sesuai peran dalam dialek sumber. |
| Pemanggilan | `transform` untuk operasi kelas dan instance, `bridge` untuk entitas eksternal. Cocokkan key letters, nama, parameter bernama, tipe argumen dan nilai kembali. Sediakan binding C yang nyata dan terdokumentasi untuk bridge contoh, misalnya pencatatan ke stdout. Laporkan binding yang hilang. |

Untuk `assigner`, verifikasi produksi grammar versi acuan. Jika hanya dicadangkan pada versi tersebut, uji status reserved dan penolakan pada posisi ilegal, lalu buktikan pengiriman ke mesin assigner melalui target `KL class`. Jangan menciptakan sintaks baru untuk memenuhi persentase. Catat dasar keputusan ini di matriks cakupan.

- Gunakan parser yang sama untuk `operations[].body`, aksi state dan aksi transisi dari semua format. Pertahankan teks, komentar dan posisi untuk diagnostik. Bedakan `self.attr`, navigasi `self->KL[R1]` dan notasi lama `self->attr`. Untuk fixture lama seperti `calculator.json` dan `door_model.json`, terapkan kompatibilitas terbatas dan teruji untuk parameter langsung, ekspresi ternary dan pernyataan sederhana tanpa titik koma akhir. Jangan membuka jalur penyisipan C bebas.
- Tampilkan pilihan aksi untuk kelas yang sedang dilihat. Di tab Action (OAL), bedakan operasi, state dan transisi. Tampilkan percabangan benar/salah, penggabungan cabang, jalur balik loop dan akhir akibat return. Sorot keyword sesuai token. Perubahan OAL melalui editor harus memicu validasi dan transpilasi yang sama.
- Laporkan fase, berkas, kelas, operasi/state, jalur data, baris, kolom, token bermasalah dan saran perbaikan. Contoh kondisi invalid meliputi `break` di luar loop, `selected` di luar filter, `rcvd_evt` tanpa event yang sesuai, relasi tak dikenal, variabel di luar scope dan blok tidak tertutup. Jangan diam-diam melewatkan aksi, menambahkan nilai balik palsu atau menggantinya dengan komentar.

### Contoh uji perilaku OAL

Buat fixture kelas `Counter` dengan atribut integer `total` dan operasi `sum(limit: integer)` yang mengembalikan integer. Gunakan body berikut.

```text
assign self.total = 0;
assign i = 0;
while (i < param.limit)
    assign i = i + 1;
    if (i == 2)
        continue;
    elif (i > 4)
        break;
    else
        assign self.total = self.total + i;
    end if;
end while;
return self.total;
```

Panggil operasi dengan `limit = 6` dari program C. Nilai kembali dan atribut `total` harus sama-sama 8, hasil penjumlahan 1, 3 dan 4. Ulangi dengan `limit = 0` pada instance yang sama dan harapkan 0. Uji pula tiga variasi kapitalisasi keyword. Hitung hasil dari C yang berjalan.

## 5. Hasilkan proyek C yang lengkap dan dapat diamati

1. Bangun semua kelas ke dalam satu proyek C99. Sertakan deklarasi, definisi, enum, tipe, operasi, relasi, antrean event, dispatcher, binding dan tepat satu `main`. Periksa benturan nama setelah sanitasi, simbol tak terdefinisi, deklarasi silang, enum kosong, inisialisasi default dan representasi string.
2. Gunakan header proyek `runtime_c/uml_types.h`, `uml_port.h`, `uml_pool.h` dan `uml_event_queue.h` sesuai kebutuhan. Pastikan jalur include identik untuk build dari web dan unduhan. Baca dari lokasi tepercaya yang ditetapkan aplikasi. Jika perlu adapter, taruh di `web/`. Jangan mengekspos seluruh root repositori sebagai situs statis.
3. Perbarui penyimpanan instance dan relasi untuk mendukung query, banyak instance dan penghapusan yang konsisten. Gunakan API string runtime, periksa batas kapasitas pool, panjang string, antrean dan payload. Laporkan kegagalan secara eksplisit.
4. Saat inisialisasi, set initial yang telah divalidasi dan jalankan entry yang sesuai sekali. Dispatcher harus memilih transisi berdasarkan state, event dan guard, menjalankan exit, efek transisi, pembaruan state dan entry tujuan dalam urutan yang benar. Bedakan self-transition eksternal dan internal. Proses event lanjutan setelah aksi berjalan selesai. Jangan menghapus transisi hanya karena event sama. Laporkan transisi ambigu dan tentukan penanganan event tanpa transisi.
5. Sediakan cara menjalankan perilaku model dari web. Utamakan entry point yang didefinisikan model. Jika belum ada, gunakan skenario sederhana yang dapat dipilih pengguna untuk inisialisasi, pemanggilan operasi dengan argumen, atau urutan event beserta payload. Bangkitkan driver skenario sebagai `main.c` yang terlihat di panel kanan sebelum build. Perubahan skenario mengubah revisi source. Jangan menyisipkan driver tersembunyi saat mengompilasi.
6. Tampilkan nilai aktual dari program melalui stdout, misalnya nilai balik operasi atau state sebelum dan sesudah pengiriman event. Kode pelacakan harus membaca state runtime. Jangan mencetak hasil yang diharapkan sebagai konstanta atau menghitung jawaban di JavaScript. Untuk program yang memang diam, tampilkan “Tidak ada keluaran” beserta exit code. Jika hanya inisialisasi yang dijalankan, jelaskan batas bukti itu.
7. Sediakan unduhan lengkap berisi snapshot source, header runtime yang dipakai dan instruksi build ulang. Jika tersedia unduhan executable, sertakan platform target dan arsitekturnya. Jangan menyebut binary Linux sebagai `.exe` Windows.

## 6. Integrasi compiler dan runner

### Arsitektur rujukan

Gunakan layanan lokal satu origin di bawah `web/` untuk menyajikan UI dan menjalankan GCC atau Clang dalam lingkungan terisolasi. Pilihan awal yang sesuai adalah layanan Python lokal dengan worker container sekali pakai. Sesuaikan dengan toolchain yang tersedia dan dokumentasikan pilihan aktual. Prioritaskan demonstrasi yang dapat dijalankan dari Windows/PowerShell. Jangan mewajibkan layanan kompilasi publik atau mengirim model pengguna ke pihak ketiga.

- Sediakan satu perintah startup dari root repo setelah prasyarat terpasang. Periksa ketersediaan compiler, linker, runtime dan isolasi. Mode `python -m http.server` tetap dapat menyediakan transpilasi statis jika didukung. Bila layanan build tidak tersedia, tampilkan alasan dan cara mengaktifkannya. Dilarang menampilkan hasil simulasi.
- Untuk **Compile**, ambil snapshot seluruh `generatedFiles` beserta revisi dan identitas konten. Bangun dari byte yang sama dengan panel kanan, termasuk `main.c`. Server tidak boleh mentranspilasi ulang JSON dengan CLI lain, mengambil contoh dari `output/` atau hanya mengompilasi file yang sedang terbuka.
- Gunakan direktori kerja baru per build. Jalankan compiler dengan argumen terstruktur, misalnya `gcc -std=c99 -Wall -Wextra -I. -c Door.c -o Door.o` untuk tiap unit dan `gcc Door.o main.o -o program` untuk link pada contoh Door setelah kedua objek terbentuk. Susun daftar semua unit dari manifest tervalidasi. Header adalah dependensi. Catat versi toolchain, target, perintah yang aman ditampilkan, exit code, stdout, stderr, peringatan dan durasi tiap tahap.
- Untuk **Run**, eksekusi persis artefak build terakhir yang cocok dengan sesi dan snapshot. Jika belum ada atau sudah kedaluwarsa, arahkan ke **Build & Run** atau build otomatis dahulu setelah pengguna meminta Run. **Build & Run** wajib berhenti jika transpilasi, kompilasi atau link gagal. Mengetik dan membuka file tidak boleh menjalankan executable.
- Sediakan **Stop** selama proses berlangsung. Hentikan seluruh proses turunan, pulihkan UI dan tandai pembatalan. Cegah permintaan ganda. Arahkan `Ctrl+Enter` ke **Build & Run**, pertahankan `Ctrl+S` untuk unduh. Tampilkan hasil terakhir hingga diganti atau dibersihkan pengguna.

### Kontrak layanan yang disarankan

| Operasi | Masukan | Hasil minimal |
|---|---|---|
| `GET /api/toolchain` | Tanpa input model | Ketersediaan, compiler, versi, target dan alasan bila tidak siap |
| `POST /api/build` | `revision`, daftar `{name, content}` | `jobId`, identitas snapshot yang dihitung server, diagnosis per tahap dan `buildId` hanya setelah link berhasil |
| `POST /api/run` | `buildId`, identitas snapshot, stdin opsional | `jobId`, status mulai, stdout, stderr, exit code atau sinyal, durasi, timeout dan pembatalan |
| `POST /api/jobs/{jobId}/stop` | ID pekerjaan sesi aktif | Konfirmasi proses dihentikan atau telah selesai |

Berikan `jobId` sebelum proses panjang dimulai agar Stop dapat berfungsi. Gunakan polling status atau streaming untuk hasil akhir. Konsol bagian bawah harus memisahkan **Transpilasi**, **Build Log** dan **Output Program**. Tautkan diagnostik compiler ke file dan baris C, lalu ke OAL asal bila pemetaan tersedia. Bedakan kegagalan infrastruktur, error compiler, error linker, gagal memulai, exit nonnol, crash, timeout, pembatalan dan kegagalan asersi skenario.

### Batas eksekusi

Perlakukan model dan source hasil generasi sebagai masukan tidak tepercaya. Batasi layanan ke loopback, validasi origin dan sesi, batasi nama serta ukuran file, tolak jalur absolut, traversal, nama ganda dan penimpaan runtime. Tetapkan executable dan flag compiler di sisi layanan. Gunakan pemanggilan proses tanpa shell. Jangan menerima perintah bebas atau path binary dari browser.

Isolasi kompilasi dan eksekusi dari berkas pribadi, kredensial, jaringan serta direktori host yang tidak diperlukan. Jalankan tanpa hak istimewa. Terapkan batas waktu, CPU, memori, jumlah proses, ukuran keluaran, masa simpan artefak dan pembersihan otomatis. Contoh batas awal adalah 30 detik untuk build, 5 detik untuk run dan 256 KiB log per aliran. Tandai keluaran yang terpotong. Bila isolasi gagal, nonaktifkan eksekusi dan laporkan penyebabnya.

## 7. Rencana pengujian dan kriteria penerimaan

Mulai dengan satu jalur lengkap dari impor `door_model.json` sampai executable berjalan. Setelah itu perluas ke beberapa kelas, seluruh konstruksi OAL dan kasus gagal. Buat tes otomatis yang dapat diulang dari root proyek. Pertahankan tes browser `?test=true` dan pisahkan tes unit, integrasi toolchain dan alur UI end-to-end. Tes compiler harus memanggil toolchain sesungguhnya.

| ID | Langkah uji | Bukti lulus |
|---|---|---|
| T01 | Buka `examples/door_model.json` tanpa menekan tombol | Panel kanan otomatis berisi `Door.h`, `Door.c`, `main.c`. Belum ada job build atau run. Diagram memiliki 3 state, 4 transisi dan initial `Closed`. |
| T02 | Buat fixture dengan dua kelas aktif dan satu pasif. Sertakan `VendingMachine`, kelas lain ber-ID 0 serta nama state/event yang sama pada kedua kelas aktif. Jadikan state kedua initial meski yang pertama bernama `Idle`. | Klik kartu dan dropdown menghasilkan kelas, judul, aksi dan panah awal yang tepat. Tidak ada edge lintas kelas. Memilih kelas pasif mengosongkan diagram. Uji rename, penghapusan, pemuatan ulang dan reset. |
| T03 | Impor beberapa `.xtuml` dengan dua pemilik berbeda dan ulangi dengan urutan terbalik. Uji pula envelope JSON bertabel global dan model XML/XMI. | Pemilik event, aksi dan transisi tetap benar. Input ambigu menampilkan diagnostik. Berpindah tab tidak menghilangkan data. |
| T04 | Uji self-loop, edge paralel, dua arah, label panjang, state lepas, mesin kosong dan initial ganda. | Periksa DOM/SVG, ID dan geometri setelah fit. Tidak ada label preset tersisa. Initial ganda ditolak. Simpan tangkapan layar dua kelas berbeda. |
| T05 | Buat tes parametrik atas tabel keyword independen dari implementasi lexer. | 50 kata unik × 3 kapitalisasi = 150 kasus positif. Tambahkan tes negatif batas token, campuran huruf, literal dan komentar. |
| T06 | Jalankan fixture `Counter`, seleksi dan relasi, pembuatan/penghapusan dua instance, kelas asosiasi, event berpayload, target creator/kelas, transform dan bridge. | Buat matriks 50 baris yang menghubungkan tiap keyword dengan konteks grammar, tes valid/invalid, efek runtime dan ID tes. Verifikasi hasil Counter 8 lalu 0, perubahan cardinality, penerima event dan nilai kembali aktual. |
| T07 | Jalankan OAL invalid dan periksa aksi preset `examples/xtuml_vending_full.json`. | Variabel lintas aksi yang tidak dideklarasikan ulang, binding hilang atau relasi ambigu dilaporkan bila ditemukan. Jangan mengarang objek atau melewati aksi agar build hijau. Sediakan fixture vending valid di `web/` untuk demo bila contoh asli memerlukan data tambahan. |
| T08 | Pilih skenario Door lalu **Build & Run**. Kirim `open`, `close`, `lock`, `unlock` berurutan. | Log compiler dan linker sukses. Trace program menunjukkan `Closed → Open → Closed → Locked → Closed`. Saat masuk `Locked`, nilai `is_locked` menjadi true oleh entry action. Jangan mengasumsikan nilai false setelah unlock jika model tidak memerintahkannya. |
| T09 | Muat `examples/calculator.json` dan jalankan skenario `add(2, 3)`, lalu ubah ekspresi penjumlahan pada salinan di editor menjadi pengurangan. | Program pertama menghasilkan 5. Setelah edit, artefak lama tidak dapat dijalankan sebagai hasil baru. Build berikutnya menghasilkan −1. Identitas source dan build berubah. |
| T10 | Gunakan fixture C khusus tes dengan kesalahan sintaks, lalu fixture yang memanggil fungsi terdeklarasi tanpa definisi. | Kasus pertama gagal pada kompilasi dengan nama file dan baris, kasus kedua gagal saat link. Keduanya tidak menghasilkan job run. Jangan menambah editor C bebas hanya untuk tes ini. |
| T11 | Gunakan program uji dengan stdout dan stderr berbeda, exit 7, loop tanpa akhir, output berlebih, Stop dan toolchain hilang. | Tampilkan stream dan status aktual, batas keluaran, timeout atau pembatalan yang sesuai. Tidak ada proses tertinggal. UI dapat dipakai lagi. |
| T12 | Ubah input saat build berjalan, kosongkan editor, lalu masukkan JSON rusak. Uji juga `Ctrl+Enter` saat debounce. | Hasil revisi lama tidak menimpa hasil terbaru, tombol tidak memulai program usang, dan error tidak tertutup status generik. |
| T13 | Unduh seluruh proyek dari build yang berhasil, ekstrak ke direktori bersih dan bangun ulang dengan perintah dokumentasi. | Seluruh dependensi tersedia. Skenario yang sama menghasilkan perilaku identik tanpa membaca folder `output/`. |

## 8. Demonstrasi revisi dan laporan akhir

Tambahkan panduan singkat di `web/README.md` dengan prasyarat, perintah startup, URL, versi toolchain, cara menjalankan tes dan pemecahan masalah umum. Sediakan alur demonstrasi berikut agar penguji dapat mereproduksi hasil tanpa memahami implementasi internal.

1. Buka model Door. Tunjukkan bahwa file C langsung muncul dan konsol build masih kosong.
2. Pilih kelas Door, periksa initial dan entry action `Locked`. Pilih skenario event T08 dan buka `main.c`.
3. Tekan **Compile**. Tunjukkan langkah compile, link dan artefak yang terbentuk. Tekan **Run** dan cocokkan trace aktual dengan diagram.
4. Ganti ke model multikelas, pilih kelas lain, lalu pilih kelas pasif. Tunjukkan bahwa diagram mengikuti pilihan.
5. Jalankan Counter untuk membuktikan OAL mengubah data. Ubah satu ekspresi, bangun ulang dan tunjukkan perbedaan hasil. Demonstrasikan juga satu kegagalan build menggunakan fixture tes yang disediakan.

Dalam jawaban akhir, sertakan daftar berkas yang berubah, keputusan arsitektur, perintah yang benar-benar dijalankan, hasil tes per kelompok, matriks cakupan OAL, contoh log build, stdout/stderr, exit code dan keterbatasan. Bedakan bukti aktual dari hasil yang diharapkan di dokumen ini. Jika toolchain tidak dapat dijalankan, sebutkan penghambat secara spesifik dan tandai verifikasi end-to-end belum selesai.

**Pekerjaan selesai setelah pengguna dapat membuka model, melihat C secara otomatis, memeriksa diagram per kelas, membangun source yang tampil, menjalankan executable dan menilai perilaku program melalui hasil yang dapat diulang.**

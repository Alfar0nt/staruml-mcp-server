# LESSONS

## 2026-12-07 — Recon StarUML
- StarUML v8 (8.1.0) **bukan** Electron+asar: JS di-bundle ke binary native (`/opt/StarUML/staruml`), folder `extensions/*/` hanya stub (menu/README). Jangan berasumsi `resources/app.asar` ada di v8.
- StarUML v6.3.1 masih Electron + `resources/app.asar` dengan JS sumber terbaca → extension bisa ditulis langsung.
- v6.3 tidak punya `api-server`, `mermaid`, atau `script-console` (QuickJS). Semua harus diimplementasi di extension.
- `app.getAppPath()` di renderer memakai `ipcRenderer.sendSync('get-app-path')` → aman dipakai extension untuk `require` modul internal (mis. `src/engine/diagram-export.js`).
- `grep -a` pada binary v8 menemukan string kontrak API (`apiServer`, `get_all_diagrams_info`, dst.) — cara cepat sebelum analisis REA penuh.

## 2026-12-07 — Versi StarUML terpasang tidak konsisten
- `StarUML.exe` → `ProductVersion 6.3.4.0` / `FileVersion 6.3.4`, tetapi `resources/app.asar` → `package.json.version = 6.3.1`.
- E2E W1 dijalankan pada aplikasi yang benar-benar terpasang (6.3.4). Jangan klaim "terverifikasi di 6.3.1" hanya dari metadata asar.
- Cek versi runtime selalu dari executable (`powershell (Get-Item ...).VersionInfo`), bukan dari asar.
## 2026-12-07 — Integrasi extension v6.3
- Runtime nyata: Electron 29.4.6 / Node 20.9.0 (`process.versions` dari renderer). StarUML `main.js` extension dieksekusi di renderer; `require()` Node tersedia.
- Loader v6.3 menelan error `require` extension: hanya `console.error` di DevTools, tidak ada file log. Untuk diagnosa, tulis log ke file dari `main.js` (sementara) — cara tercepat menemukan modul yang gagal di-require.
- Bug integrasi: `extension/lib/endpoints.js` memakai `require('./lib/mermaid')` → resolve ke `lib/lib/mermaid` dan gagal. Dari dalam `lib/`, gunakan `require('./mermaid')`.
- View (`UMLSeqLifelineView`, `UMLSeqMessageView`, dll.) **wajib** punya `_parent = diagram`. `View.getDiagram()` menelusuri `_parent`; kalau null, `UMLSeqMessageView.update` error `Cannot read properties of null (reading 'ownedViews')` saat render PNG.
- `node --test <dir>` bukan cara yang benar di Node 24; pakai daftar file/glob yang di-expand shell: `node --test test/server/*.test.mjs test/mermaid/*.test.mjs`.
- `npm run build` butuh `node_modules`; `npm install` dulu di repo.
- Verifikasi E2E bisa tanpa klik GUI: pakai `/execute_script` untuk `app.commands.execute('edit:undo'|'edit:redo')`, hitung `app.repository.select('@Diagram').length`, dan uji persistensi variabel.

## 2026-12-07 — Model Explorer scroll liar setelah `generate_diagram`
- Root cause di StarUML (bukan di extension): `src/app-context.js:825` `repository.on("created")` memanggil `modelExplorer.select(elem, true)` untuk **setiap** model; `ModelExplorer.select(elem, true)` menjalankan `$viewContent.animate({scrollTop:...}, 500)`.
- Generator kita membuat semua model dalam satu OperationBuilder → event `created` membawa banyak elemen → puluhan animasi 500ms antre → scroll naik-turun sendiri dan mengalahkan scroll manual. Terukur: 15 elemen → 8 `.animate()`; 40 kelas → masih banyak.
- Fix: setelah `doOperation` + `openDiagram`, `app.modelExplorer.$viewContent.stop(true, true)` lalu `app.modelExplorer.select(diagram, false)`. Verifikasi: `$viewContent.is(':animated') === false`, `scrollTop` konstan setelah generate diagram 40 kelas.
- Regression check ditambahkan ke `scripts/e2e.mjs` (`no runaway explorer scroll`).

## 2026-12-07 — Diagram baru menempel pojok kiri-atas
- Bukan instruksi agent: generator memakai koordinat mulai 0 (`layoutGraph`/`layoutTree` dari 0, `place(...,0,0)` state, frame `8,8`), sedangkan editor origin diagram `(0,0)` → konten tepat di tepi dan label/arrowhead ter-crop.
- Fix: `applyMargin()` menormalkan semua posisi sehingga `min(x,y) = MARGIN (40)`; state root dan frame juga mulai di MARGIN.
- Regression: `scripts/e2e.mjs` cek `content not stuck at (0,0)` (min view left/top >= 20) per jenis diagram.

## 2026-12-07 — Stress test (study case: Sistem Informasi Perpustakaan Kampus)
- Diagram kompleks (DFD context/0/1, use case 4 aktor + 19 UC) dibuat via `/execute_script` + satu `OperationBuilder` per diagram: 366–766 ms, jauh di bawah timeout. Tidak perlu endpoint baru.
- `app.commands.execute('edit:undo')` di dalam script berjalan sinkron dan cepat (<250 ms bahkan untuk diagram 120 kelas) — cukup untuk 1 undo = 1 diagram.
- PNG ekspor StarUML **ber-alpha 0** (latar transparan). Untuk konsumsi AI vision, komposit ke putih via `Image` + `canvas` (renderer punya DOM) sebelum mengembalikan base64. Cek regresi: decode IHDR + min alpha = 255.
- `layoutGraph` satu rank = satu kolom/baris → rantai 90 node jadi 33100 px. Bungkus rank ke grid (`MAX_SPAN 4000`, `bestCols`) → 6000x5800. Tanpa wrapping, PNG besar bisa gagal di environment dengan batas ukuran gambar.
- `execute_script` meninggalkan antrean animasi explorer (`:animated true`, queue ~99) karena event `created`; panggil `$viewContent.stop(true,true)` di `finally`.
- Test E2E PNG alpha butuh decoder kecil di Node core (`node:zlib` + unfilter) karena tidak ada dependency image.

## 2026-12-07 — F5: checker layout, CLI, install/doctor
- Overlap detector harus **node-view saja**: `v instanceof type.NodeView && !(v instanceof type.UMLFrameView)`. Edge/flow/association selalu "menumpuk" node secara wajar, dan frame sequence/requirement memang berisi node.
- Satu-satunya overlap nyata di generator: pseudo-state `[*]` di stateDiagram (clamp `Math.max(MARGIN, top-80)` menaruhnya di sel state baris pertama). Solusi: jadikan pseudo-state node sintetis di `layoutGraph` dengan edge sintetis + cursorY untuk region bersarang.
- `app.version` di renderer = versi `app.asar` (6.3.1), sedangkan FileVersion exe = 6.3.4. Laporkan keduanya (`/get_server_info` vs `doctor` dari exe).
- `app.getInfo()` tidak ada di v6.3; pakai `app.version`.
- MCP SDK `StdioClientTransport` TIDAK mewarisi env arbitrer (memakai allowlist), jadi `STARUML_MCP_DEBUG=1` tidak terlihat oleh server saat dites lewat smoke script. Uji env dengan menjalankan bin langsung.
- Diagnostic race: menjalankan probe `get_diagram_image_by_id` paralel dengan e2e membuat kedua request tertahan ~180 s. Jalankan verifikasi serial terhadap satu extension server.
- `package.json` `files` harus memuat `extension/` + `scripts/install-windows.ps1` agar `npx github:... install` menemukan bundel ekstensi; `install` me-resolve ekstensi relatif ke root package (`../extension` dari `build/`).
- `build/` di repo ini **di-track** git; setelah `npm run build`, file `build/cli.js` dst. muncul sebagai file baru yang perlu ikut di-commit.

## 2026-12-07 — `get_diagram_image_by_id` hang 3+ menit (root cause: `img.decode()`)
- Gejala: request image menggantung sampai timeout client (undici 300 s), sementara `GET /` dan `/get_all_diagrams_info` tetap responsif → hang ada di `await`, bukan sync loop. Muncul sebagai "e2e looping/stuck".
- Penyebab: `flattenOnWhite()` (`extension/lib/endpoints.js`) memakai `await img.decode()`. Chromium **menunda decode gambar saat window tidak terlihat/ter-occlude/minimize** → promise tidak pernah resolve. Karena itu bug ini intermiten: cepat kalau window sedang terlihat, hang kalau di belakang.
- Diagnosa cepat: bypass `flattenOnWhite` → 4 request berturut 84/75/38/16 ms. Bandingkan dengan `curl` (bukan fetch) untuk memisahkan masalah client vs server.
- Fix: komposit alpha ke putih secara **sinkron di Node (`zlib`)** di modul ekstensi (`extension/lib/png-flatten.js`), tanpa `Image`/`canvas`/`DOM`. Jangan pakai API gambar berbasis renderer untuk operasi yang harus deterministik.
- Jangan taruh timeout hanya di client: tetap tambahkan `AbortSignal.timeout` agar kegagalan muncul sebagai error jelas, bukan hang tanpa batas.
- Debug tip: `undici` melaporkan `UND_ERR_HEADERS_TIMEOUT` (default 300 s) untuk hang server-side — pakai `AbortSignal.timeout(N)` saat memprobe.

## 2026-12-07 — `get_all_diagrams_info` tidak urut waktu pembuatan
- `.at(-1)` pada `get_all_diagrams_info` BUKAN diagram terbaru: `app.repository.select('@Diagram')` menelusuri pohon model, urutannya tergantung posisi insert. Ini membuat e2e memeriksa diagram yang salah (mis. `stateDiagram` dilaporkan sebagai `ERDDiagram`, 404 saat cek layout).
- Fix: `generate_diagram` sekarang mengembalikan `{id,type,name}` diagram baru (fork v6.3), dan e2e memakai diff ID sebelum/sesudah. Agent juga tidak perlu lagi menebak.
- Jalankan e2e berulang (minimal 2×) sebelum menyimpulkan: run pertama bisa gagal karena state project/urutan, run berikutnya lulus.
- Perf `flattenPngOnWhite` (pure JS, zlib): 120 kelas → PNG 10377x5150, 3.6 s, 724 KB. Wajar; jauh lebih baik daripada hang.

## 2026-12-07 — `gh release` di repo dengan dua remote
- Repo punya `origin` (fork) dan `upstream`; `gh` menebak repo dari remote dan memilih **upstream** → `gh release create v0.3.0` gagal (`tag doesn't exist in staruml/staruml-mcp-server`). Selalu pakai `-R <owner>/<repo>` untuk operasi release, atau `gh repo set-default`.
- `--verify-tag` mencegah rilis tanpa tag; tag lokal harus sudah di-push ke remote yang benar.

## 2026-12-08 — Triage audit MCP fork v6.3
- `get_diagram_image_by_id` dilaporkan "sukses = `null`", ternyata **bukan bug server**: endpoint mengembalikan MCP image content block (PNG opaque). `null` yang terlihat di OpenCode Code Mode adalah artefak rendering klien. Probe balik dulu sebelum menambal berdasarkan tampilan tool result.
- `execute_script` v6.3 memakai `vm` persisten (parity Script Console v8): `const`/`let` bentrok antar-call adalah **default yang disengaja**, bukan bug. Perbaikan yang benar = opsi `isolated` + `timeoutMs`, bukan mengubah default.
- S-14 (120 s di `/request_api_token`): endpoint v6.3 membalas 404 instan, jadi timeout berarti **renderer StarUML stall** (startup/modal/GC). Jangan retry timeout (v7/v8 bisa membuka dialog token ganda; data call bisa double-execute); retry hanya error koneksi, plus preflight `GET /` 1.5 s + pesan actionable.
- Opsi baru pada body API harus **omit-by-default** (zod `.optional()` tanpa `.default()`) supaya v7/v8 yang menolak field asing tidak rusak.
- `vm.runInNewContext` mengisolasi deklarasi global, **bukan** sandbox keamanan atau efek samping `app`.
- Saat memindahkan sesi worker Herdr ke worktree, gunakan `opencode.session.move` (bukan sekadar `cd`); sediakan `node_modules` (symlink) dan regenerate `build/` sebelum verifikasi.
- `get_diagram_image_by_id` mengembalikan image content block; memanggilnya dari Code Mode berarti hasil JS bisa `null` sementara gambar tetap ter-render.
- **WSL + StarUML Windows:** StarUML berjalan di Windows, jadi extension harus masuk `%APPDATA%\StarUML\...`, bukan `~/.config/StarUML`. Deteksi WSL via env (`WSL_DISTRO_NAME`/`WSL_INTEROP`/`WSLENV`) atau `/proc/version`, ambil `%APPDATA%` lewat `cmd.exe /c echo %APPDATA%`, konversi path `C:\` → `/mnt/c/`. Seam env `STARUML_WINDOWS_APPDATA` untuk test; `--extension-dir=DIR` untuk override manual.
- Bandingkan file extension dengan **isi** (size lalu byte-compare), bukan `mtime`; setiap install menulis ulang mtime sehingga `doctor` melaporkan semua file "different".

## F10 — update notice (2026-12-13)

- **Worker tidak commit → `git merge` tidak berguna.** Karena aturan repo melarang
  commit otomatis, branch worktree tetap di `main` dan `git merge --ff-only`
  menghasilkan "Already up to date". Integrasi harus **salin file** dari worktree
  ke repo utama (`cp`), lalu verifikasi ulang dengan `npm test`.
- **`node_modules` di worktree baru tidak ada.** Symlink ke `node_modules` repo
  utama lebih cepat daripada `npm ci` di `/mnt/d` (`ln -sfn`). Ingat: symlink itu
  untracked → jangan `git add -A`.
- **`execFileSync` memblokir event loop.** Stub HTTP server in-process tidak akan
  pernah menjawab saat memverifikasi CLI dengan `execFileSync` → cek versi selalu
  timeout. Pakai `execFile` (async) atau proses terpisah + `close()`.
- **Membaca keluaran agent Herdr.** Scrollback pane memotong jawaban panjang;
  minta agent menulis hasil ke file (`/tmp/opencode/...`) lalu baca file itu.
- **`herdr agent prompt --timeout` butuh `--wait`.** Tanpa itu: `--timeout requires --wait`.
- **Kill proses Node dapat menghilangkan stdout yang belum ter-flush.** Untuk bukti
  protokol, tutup stdin dan biarkan proses exit sendiri, lalu baca stdout.
- Worktree `/mnt/d/github-repo/wt-*` yang dipakai proses worker sering tidak bisa
  dihapus (Permission denied) meski sudah `remove --force`; `git worktree prune`
  membersihkan registrasinya, direktori kosong sisa bisa dibuang belakangan.
- **Cap ukuran diagram harus menghitung relasi, bukan hanya node.** `A --> B` ×5000 = 2 node + 5000 edge: lolos cap node, lalu layout-nya membekukan renderer StarUML tanpa balasan. Hitung elemen total (node + relasi + member + message + kolom) sebelum `build`.
- **Stress test memakai pola berulang**, bukan hanya pola besar: pola "kecil tapi berulang" paling mudah melewati guard dan paling mudah membekukan UI.

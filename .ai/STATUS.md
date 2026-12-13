# STATUS — Port MCP StarUML v6.3

> Planner konsolidasi. Sumber per-worker: `.ai/status/worker-1.md`, `.ai/status/worker-2.md`.

## Ringkas
| Fase | Owner | Status |
|---|---|---|
| F0 Setup & recon | Planner + W1 + W2 | done |
| F1 Extension core | Worker 1 | done + E2E |
| F2 Mermaid generator | Worker 2 | done + fix sequence + E2E |
| F3 Integrasi & MCP compat | Planner | done + E2E |
| F4 Dokumentasi & cleanup | Planner | done |
| F5 Kerapian diagram + CLI/install/doctor/logging | Worker 1 + Worker 2 + Planner | done + E2E |

## Bukti verifikasi akhir (StarUML terpasang: exe 6.3.4, app.asar 6.3.1)
- `npm test` — 54/54 pass (45 server/mermaid/layout + 9 CLI).
- `npm run build` — tsc hijau.
- `npm run e2e` — 40/40 PASS (8.3 s): health, 7 jenis Mermaid (generate, type benar, PNG valid + **opaque white background**, 1 undo menghapus, redo memulihkan, **tidak ada runaway explorer scroll**, **konten tidak di (0,0)**, **0 overlap**), current diagram, error cases.
- `npm run mcp:smoke` — 7/7 cek via MCP stdio client: `get_all_diagrams_info`, `get_current_diagram_info`, `generate_diagram`, `get_diagram_image_by_id` (image/png), `execute_script` (`42`), `check_diagram_layout` (+ penolakan id tak dikenal).
- `doctor` (extension baru): `API health OK`, `extension ver 0.3.0`, `StarUML ver 6.3.1`, `Verdict OK (StarUML 6.3.1)`.
- `install` ke HOME sementara: 12 file tersalin, `Files: all present`.
- Sweep 55 diagram di project: hanya 4 `stateDiagram` LAMA (dibuat sebelum fix) yang overlap; semua diagram baru (termasuk nested region, 8 node) `ok=true`, 0 overlap. Class 120 node & flowchart 102 node bersih.
- Stress: diagram class 40 node → `scrollTop` konstan (748), `:animated` false.

## F5 — kerapian + operability
- `check_diagram_layout` (tool MCP + endpoint `/check_diagram_layout` + `extension/lib/layout-check.js`): membandingkan bounding box view **node** saja (edge & frame dikecualikan); `ok`, `nodes`, `overlaps[]`, `overlapCount`.
- `stateDiagram`: pseudo-state `[*]` jadi node sintetis di `layoutState()` (ikut `layoutGraph`), region bersarang pakai kursor global → 0 overlap.
- CLI: `help|/help|--help|help` (menyatakan target **StarUML 6.3.1**, versi lain tak bergaransi, daftar 6 tool + contoh config), `version`, `serve` (default), `doctor`, `install`; flag `--api-port`, `--staruml-home`, `--log-file`, `--debug`.
- `doctor`: deteksi direktori + versi StarUML (exe), direktori ekstensi user, file ekstensi hilang/ketinggalan, health API (`/get_server_info` → versi ekstensi + `app.version`), verdict peringatan bila versi ≠ 6.3.x.
- `install`: menyalin `extension/` ke direktori ekstensi user per-OS.
- Logging: stderr + file (`--log-file`, default `%TEMP%\staruml-mcp-server.log`), `--debug`/`STARUML_MCP_DEBUG=1` men-stream request API.
- `scripts/install-windows.ps1` (one-liner `irm ... | iex` → `npx -y github:Alfar0nt/staruml-mcp-server install`).

## F5b — hotfix bug hang image (kritis)
- Gejala: `get_diagram_image_by_id` menggantung sampai timeout client (300 s), e2e tampak "looping"; endpoint lain (`/`, `/get_all_diagrams_info`) tetap responsif.
- Akar masalah: `await img.decode()` di `flattenOnWhite` — Chromium menunda decode gambar ketika window StarUML tidak terlihat/ter-occlude. Terbukti: bypass → 84/75/38/16 ms; tanpa bypass → timeout 20 s per request (6/6).
- Fix: `extension/lib/png-flatten.js` — komposit alpha ke putih **sinkron** dengan `zlib` (decode IDAT → unfilter → blend → encode RGB8), tanpa DOM. Plus timeout HTTP client 120 s di `src/utils.ts` agar kegagalan muncul sebagai error, bukan hang.
- `generate_diagram` kini mengembalikan `{id,type,name}` diagram baru; MCP tool menampilkannya. e2e memakai diff ID (`.`at(-1)` tidak reliable: `select('@Diagram')` tidak urut waktu).
- Verifikasi: `npm test` 61/61; e2e 3× berturut-turut lulus (9–14 s/run) walau window tidak fokus; `mcp:smoke` 7/7; PNG 120 kelas (10377x5150) = 3.6 s / 724 KB.

## Fix pasca-E2E
- `sequenceDiagram`: `UMLSeqLifelineView`/`UMLSeqMessageView` tanpa `_parent` → PNG 500. Fixed (`build.js`).
- Model Explorer scroll liar: handler `repository.on("created")` StarUML mengantre animasi 500ms per elemen. Fixed dengan `settleExplorer()` (`$viewContent.stop(true,true)` + `select(diagram,false)`).
- Diagram mepet pojok: koordinat konten mulai 0. Fixed dengan `applyMargin()` (`MARGIN = 40`); regression `content not stuck at (0,0)`.
- PNG transparan: `getImageData('image/png')` ber-alpha 0. Fixed dengan `flattenOnWhite()` (canvas komposit putih) di `endpoints.js`; regression `PNG has opaque white background` (decode IHDR + min alpha = 255).
- Layout melar: satu rank = satu kolom → rantai panjang. Fixed dengan wrapping graf besar (`MAX_SPAN = 4000`, `bestCols`) di `layoutGraph`/`layoutTree`; unit test `test/mermaid/layout.test.mjs`.
- `execute_script` timeout 2000 → 5000 ms + `settleExplorer` di `finally` (`script-runner.js`).

## Stress test — studi kasus "Sistem Informasi Perpustakaan Kampus"
Bagian 1 (Worker 1, `/execute_script`, satu `OperationBuilder` per diagram):
| Diagram | HTTP | Durasi | Elemen |
|---|---|---|---|
| DFD Context | 200 | 371 ms | 1 proses + 4 entitas + 8 flow |
| DFD Level 0 | 200 | 533 ms | 7 proses + 4 entitas + 4 store + 28 flow |
| DFD Level 1 Sirkulasi | 200 | 766 ms | 8 proses + 2 entitas + 6 store + 34 flow |
| Use Case | 200 | 719 ms | 4 aktor + 19 UC + 34 asosiasi + 4 include + 4 extend |

Semua PASS: PNG valid, 1 undo = 1 diagram (redo memulihkan), jumlah elemen terverifikasi, tanpa 500.

Bagian 2 (Worker 2, `/generate_diagram`) — 9/9 PASS (setelah fix wrapping): class 120 kelas/100 relasi, flowchart 90 node TD+LR, sequence 15 participant/40 message, state 40 state/51 transisi, ERD 25 entity/30 relasi, mindmap 60 node/depth 5, requirement 25/10, dan input 250 node ditolak `HTTP 400` ("too large (250 nodes, limit 200)"). PNG maksimum turun dari 35977x3150 / 1025x33100 → ≤ ~10377x5150; explorer `animated=false` queue 0.

## Catatan
- Extension terpasang di `%APPDATA%\StarUML\extensions\user\staruml-api-server\` dan sedang berjalan di `127.0.0.1:58321`.
- Project uji berisi beberapa diagram hasil E2E (aman dihapus user).
- Repo remote: `origin` = fork `Alfar0nt/staruml-mcp-server`, `upstream` = official. Belum ada commit/push.
- Tidak mengubah `C:\Program Files\StarUML`.

## Worker 1
F1.1–F1.6 selesai, E2E lulus (lihat `.ai/status/worker-1.md`).

## Worker 2
F2a/F2b + fix sequence `_parent` selesai, test 15/15 (lihat `.ai/status/worker-2.md`).
## Cleanup sebelum commit (2026-12-07)
- Project StarUML dibersihkan: 53 diagram hasil uji dihapus lewat `app.engine.deleteElements`, tinggal `Main`.
- Artefak recon/uji di `/tmp/opencode` dihapus (extract asar v6.3, deb v8, stress-w1/w2, probe script).
- Regression test di repo DIPERTAHANKAN (`test/`, `scripts/e2e.mjs`, `scripts/mcp-smoke.mjs`).
- Verifikasi akhir: `npm test` 61/61, `npm run e2e` all checks passed, `npm run mcp:smoke` 6 tool OK, `npm run build` hijau.

## F6 — Tindak lanjut audit MCP (2026-12-08)
- Scope disetujui user: fix repo-owned + dokumentasi native; PDF di-skip; S-2 persistent + opsi `isolated`; S-5/S-9 non-bug; S-14 repro; acuan 6.3.1 (app.asar), 6.3.4 peringatan.
- 2 worktree: `wt-w1-audit` (`worker/1-audit-core`), `wt-w2-audit` (`worker/2-mcp-client`); sesi worker dipindah via `opencode.session.move`.
- Kode: `extension/lib/script-runner.js` (isolated, timeoutMs, console closure), `extension/lib/endpoints.js` (forward + validasi), `src/mcp-server.ts` (schema optional, omit-by-default), `src/utils.ts` (preflight 1.5 s, timeout terpisah, retry hanya error koneksi, pesan actionable).
- Test baru: `test/server/script-runner.test.mjs` (7), `test/cli/utils.test.mjs` (12).
- Verifikasi: `npm test` 80/80 (59 server/mermaid + 21 CLI); `npm run build` hijau; `git diff --check` bersih.
- S-14: bukti deterministik T4 (~1517 ms "not responding") + T5 (~1339 ms "not reachable ... doctor"); live tidak dijalankan agar sesi user tidak terganggu.
- Docs: `MCP-STARUML-AUDIT.md` (resolusi), `README.md` (limitations/troubleshooting/execute_script), `LESSONS.md`, `.ai/TRD.md` + `.ai/DESIGN.md` (timeout 2000→5000 + opsi).
- **Live verified (2026-12-08)**: extension disalin ke AppData + StarUML restart. `npm run e2e` all checks passed (7 jenis, PNG opaque, 0 overlap, undo/redo); `npm run mcp:smoke` 7/7; live `isolated:true` redeclare `const` OK; persistent default tetap bentrok (by design); `timeoutMs:7000` busy 6 s OK; `isolated:"true"` → 400. Diagram uji dibersihkan (12→4; hanya ID baru).
- Worktree `wt-w1-audit`/`wt-w2-audit` deregistered + branch `worker/1-audit-core`/`worker/2-mcp-client` dihapus. Dua direktori kosong masih terkunci cwd proses worker; bisa dihapus setelah worker di-restart.
- Installed extension = `extension/` (identik). Commit lokal + tag `v0.4.0`, lalu **push `main` + tag `v0.4.0`** ke fork Alfar0nt.
- **F7** docs: README ditulis ulang (template Best-README-Template + penting saja), tambah `AGENT-INSTALL.md` (panduan AI agent), `llms.txt`; installer Windows diperbaiki. Verifikasi raw 200 (main + tag).
- **F7 fix (WSL):** CLI deteksi WSL → install ke `%APPDATA%` Windows (sebelumnya salah ke `~/.config`), tambah `--extension-dir`, baca versi exe Windows dari WSL, banding file extension by-content (bukan mtime). Rilis **v0.4.1** dipush + tag `v0.4.1`; verifikasi `npx ...#v0.4.1 install` → `%APPDATA%`, `doctor` deteksi exe 6.3.4. Test 83/83.
- **F8** PR #1 (`Pharb-z`, StarUML 5.1.0.0 compat report) ditinjau + klaim diuji ulang: 4 klaim salah karena memakai sintaks Mermaid tidak valid (#4 shapes, #5 dashed-label, #6 quoted verb/`element`), #1 inline ER juga bukan sintaks Mermaid. Bug nyata: `--staruml-home` menggeser extension dir (false "13 missing") + parser diam-diam kosong + `void +m(...)` jadi nama method. Diperbaiki + test 88/88; laporan dikoreksi → `docs/staruml5-compat.md`.
- **F8b** README: tabel kompatibilitas (6.3.1 supported / 5.1.0.0 best-effort). `doctor` + `install` memberi warning bila StarUML 5.x terdeteksi (belum diuji penuh, arahkan ke issue/PR tracker). Test 90/90.
- **F9** Rilis **v0.4.2**: tabel kompatibilitas dipindah ke atas README; versi `package.json` + `extension/package.json` + pin `#v0.4.2` (README/AGENT-INSTALL) dinaikkan; changelog di GitHub Release.

## Worker 1 — F10 (update engine)
- Menunggu kritik plan → implementasi `src/update-check.ts` + `test/cli/update-check.test.mjs`.

## Worker 2 — F10 (MCP notice)
- Menunggu kritik plan → implementasi `src/mcp-server.ts` + `test/cli/mcp-update.test.mjs`.
- **F10** Update notice (v0.4.3): `src/update-check.ts` (redirect manual `Location` → tag, timeout 1500 ms, cache single-flight, gagal → `null`, tag wajib awalan `v`, prerelease diabaikan) + `src/mcp-server.ts` (`createMcpServer` dengan `updateCheck` disuntik, `instructions`, `appendNotice` HANYA pada sukses `generate_diagram`/`check_diagram_layout`, sekali per proses) + `src/cli.ts` (`--no-update-check`, baris update di `doctor`/`version`, injeksi ke `startServe`). Kritik W1/W2 diterapkan (test race/cache/reject/isError/execute_script; `timeoutMs` seam). Test 117/117. E2E: stdio stdout 100% JSON-RPC, `generate_diagram` 2 blok (notice), `get_all_diagrams_info` + panggilan prosa kedua 1 blok; `STARUML_MCP_UPDATE_BASE` stub 302 → baris update; offline exit 0. `npm run mcp:smoke` butuh StarUML hidup (gagal "not responding", bukan regresi). Dirilis: commit `8fead01`, tag `v0.4.3`, GitHub release (latest), pin `#v0.4.3` di README/AGENT-INSTALL/`scripts/install-windows.ps1`; raw URL @v0.4.3 200; `version` live tanpa false positive.
- **F11** Bug dari stress test live (2026-12-13): cap ukuran hanya menghitung node (`countNodes`), sehingga `flowchart` dengan 2 node + 5000 edge lolos guard lalu **membekukan StarUML** (request `POST /generate_diagram` tak pernah balas; `UND_ERR_HEADERS_TIMEOUT` di klien). Fix: `countElements(ir)` (node + relasi + member + message + kolom) + `checkSize(ir, {maxNodes=200, maxElements=800})` murni di `extension/lib/mermaid/parse.js`, dipakai `index.js` sebelum `build`. Test 119/119; 120-class diagram (479 elemen) tetap diizinkan, 5000 edge ditolak seketika. Docs (mermaid README, README, AGENT-INSTALL, deskripsi tool) diperbarui. Verifikasi live menunggu StarUML di-restart.
- **F11 verifikasi live (2026-12-13/14, extension 0.4.3+fix terpasang):** `doctor` OK; `npm run e2e` **40 PASS**; `npm run mcp:smoke` **7/7**; stress lanjutan semua PASS — guard baru menolak 5000 edge (97 ms), 1500 member (16 ms), 1200 message (10 ms), 1200 transisi (11 ms), sedangkan 120-class (479 elemen) tetap diterima (layout 0 overlap); limit/envelope 400/403/405 benar; `execute_script` timeout, clamp 100 ms, isolated redeclare, console capture, `require` tak tersedia; 12 read + 6 script + 2 generate paralel aman; update check asli diam saat up-to-date. Dua FAIL awal murni salah asumsi test (context persisten memang bentrok; `timeoutMs` numerik **di-clamp** bukan 400 — hanya non-number yang 400). Sesi StarUML sempat `EADDRINUSE` karena instance hung lama masih memegang port → pesan klien + troubleshooting README/AGENT-INSTALL diperjelas. Semua diagram uji dibersihkan (21 undo → hanya `Main`).

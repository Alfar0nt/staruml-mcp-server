# IMPLEMENTATION-PLAN — Port MCP StarUML ke v6.3

> Planner-only. Worker **tidak** mengedit file ini.
> Status per worker: `.ai/status/worker-N.md` (file terpisah) → Planner konsolidasi ke `.ai/STATUS.md`.

## Keputusan (disetujui user)
- Deliverable: extension v6.3 **di repo ini**.
- Boleh download v7/v8 (v8.1.0 `.deb` di `/tmp/opencode/staruml_8.1.0_amd64.deb`, ekstrak `/tmp/opencode/v8deb`).
- Boleh jalankan StarUML 6.3.1 GUI Windows + pasang extension ke `%APPDATA%\StarUML\extensions\user`.
- Paritas **5/5 tool**. Worker: **2** (`wN:p2`, `wN:p3`).
- app.asar v6.3.1 diekstrak read-only: `/tmp/opencode/staruml-6.3.1`.

## Revisi pasca-kritik (sudah diterapkan)
- Kontrak `generateDiagram(app, code, opts)`; endpoint `data: true`; file mermaid = `parse.js`+`build.js`+`index.js`.
- Urutan jenis: er → mindmap → class → flowchart-core → state → requirement → sequence. Gate F2a/F2b.
- Builder: **satu** OperationBuilder per diagram (undo batching); `layoutDiagram` setelah `doOperation`.
- Server: `EADDRINUSE`, cleanup `server.close()`, `runOnStart` sebelum listen, multi-jendela.
- Prefer `require(app.getAppPath()/src/engine/diagram-export.js)`; fallback hanya bila terbukti gagal.
- `@Diagram`/`getInstancesOf('Diagram')`; builder feature-detect `type.*`.
- Verifikasi E2E wajib: 1 undo menghapus 1 diagram, PNG non-kosong, semantik per jenis, console bersih.

## Catatan verifikasi
- Tanpa UI web → Playwright/Brave **N/A**. Pengganti: `node --test`, cURL, MCP Inspector.
- `npm run build` (tsc) tetap hijau.

## Task & DoD

### F0 — Setup & recon
- [x] **F0.1 (Planner)** Worktree `wt-worker-1` (`worker/1-extension-core`), `wt-worker-2` (`worker/2-mermaid`).
- [x] **F0.2 (W1)** Kritik/recon: loader, preferences, `@Diagram`, `diagram-export` — tertulis di `.ai/status/worker-1.md`.
- [x] **F0.3 (W2)** Kritik/recon: tabel v8 hanya referensi, urutan jenis, builder/undo — tertulis di `.ai/status/worker-2.md`.

### F1 — Extension core (W1)
- [x] F1.1 `package.json` + `main.js` (`exports.init`, baca pref sebelum listen).
- [x] F1.2 `lib/server.js`: bind 127.0.0.1:58321, validasi (POST/json/charset/Origin/limit), envelope, `GET /` health, `EADDRINUSE`, cleanup.
- [x] F1.3 `lib/endpoints.js`: `/request_api_token`→404, `get_all_diagrams_info`, `get_current_diagram_info`, `get_diagram_image_by_id`.
- [x] F1.4 `lib/script-runner.js`: vm persisten, inject `app/type/console`, capture, format, timeout 2s.
- [x] F1.5 `preferences/api-server.json` (`{id,name,schema}`, `apiServer.runOnStart`, `apiServer.port`).
- [x] F1.6 `test/server/*.test.mjs` (routing, validasi, envelope, mock handler).
- **DoD F1**: `node --test test/server` hijau; smoke require tanpa error sintaks; terpasang → `curl http://127.0.0.1:58321/` = `Hello from StarUML API Server!`; `curl` 4 endpoint non-mermaid pada project uji → `success:true`; PNG valid saat didecode; restart & port-conflict tidak crash.

### F2a — Mermaid gate 1 (W2)
- [x] F2a.1 `parse.js` (preprocessor + dispatch header) & `index.js` (kontrak).
- [x] F2a.2 `er` (parse+build).
- [x] F2a.3 `mindmap`.
- [x] F2a.4 `classDiagram`.
- [x] F2a.5 `build.js` kerangka: satu OperationBuilder, `createDiagram`, layout, feature-detect.
- **DoD F2a**: `node --test test/mermaid` hijau (fixture input→IR per jenis + kasus negatif); tidak menyentuh file W1; integrasi E2E: ketiga jenis jadi diagram valid, **1 undo** menghapus seluruh diagram, PNG non-kosong.

### F2b — Mermaid gate 2 (W2)
- [x] F2b.1 `flowchart` core (node shape dasar, edge label, rantai; subgraph/style menyusul).
- [x] F2b.2 `stateDiagram` (initial pseudostate, region).
- [x] F2b.3 `requirementDiagram` (map ke SysML + relasi).
- [x] F2b.4 `sequenceDiagram` (interaction, lifeline, message/frame).
- [x] F2b.5 `extension/lib/mermaid/README.md` (cakupan/batasan) + cap `maxNodes`.
- **DoD F2b**: test hijau per jenis; E2E semantik: kompartemen ERD PK/FK, arrowhead/cardinality class, frame+lifeline+message sequence, initial state, nesting mindmap, relasi requirement terlihat; console bersih; generate 2x tidak tabrakan nama.

### F3 — Integrasi & MCP compat (Planner)
- [x] F3.1 Merge `worker/1-*` + `worker/2-*`.
- [x] F3.2 Wiring `/generate_diagram` → `lib/mermaid`.
- [x] F3.3 Cek `src/` (404 token path); minimal diff.
- [x] F3.4 E2E MCP Inspector kelima tool.
- **DoD F3**: APP-FLOW §C lulus; `npm run build` hijau.

### F4 — Dokumentasi & cleanup (Planner)
- [x] F4.1 README bagian v6.3 (pasang, batasan, troubleshooting).
- [x] F4.2 `LESSONS.md`.
- [x] F4.3 Hapus worktree + branch sementara.
- **DoD F4**: README akurat; worktree bersih; no commit/push tanpa izin.

## Worker 1 — block
- Worktree `/mnt/d/github-repo/wt-worker-1`, branch `worker/1-extension-core`.
- Scope: F1.* + file di tabel DESIGN (W1).
- Larangan: `extension/lib/mermaid/**`, `.ai/*` spec, `docs/*`, `README.md`, `src/` (kecuali instruksi).
- Lapor: append `.ai/status/worker-1.md` (repo utama).

## Worker 2 — block
- Worktree `/mnt/d/github-repo/wt-worker-2`, branch `worker/2-mermaid`.
- Scope: F2a.*, F2b.* + `extension/lib/mermaid/**`, `test/mermaid/**`.
- Larangan: `extension/main.js`, `extension/lib/server.js`, `extension/lib/endpoints.js`, `.ai/*` spec, `docs/*`, `README.md`, `src/`.
- Lapor: append `.ai/status/worker-2.md` (repo utama).

### F5 — Polish pasca-stress: kerapian diagram + operability CLI (Planner + W1 + W2)
Temuan stress: hanya `stateDiagram` punya view bertumpuk (pseudo-state Initial/Final menempel state baris pertama); 120 kelas / 102 node flowchart bersih. Tidak ada tool pemeriksa. Belum ada CLI (`--help`, install, doctor, log).

- [x] F5.1 (W2) Perbaiki penempatan pseudo-state (`[*]`) agar tidak menimpa state; semua jenis diagram 0 overlap.
- [x] F5.2 (W1) `extension/lib/layout-check.js` + endpoint `/check_diagram_layout` (`{diagramId}` → daftar overlap view *node*; edge/frame dikecualikan; 404 bila id tak dikenal).
- [x] F5.3 (W1) Endpoint `/get_server_info` (versi ekstensi, `app.version`, electron/node, port, platform) untuk `doctor`.
- [x] F5.4 (W1) Tool MCP `check_diagram_layout`.
- [x] F5.5 (W1) CLI `src/cli.ts`: `help`/`/help`/`--help`, `--version`, `serve` (default = stdio MCP), `doctor`, `install`, `--api-port=`, `--log-file=`, `--debug`, `--staruml-home=`.
- [x] F5.6 (W1) Logger terstruktur: stderr + file (`--log-file`, default `%TEMP%/staruml-mcp-server.log`); `--debug` men-stream tiap request/response API ke stderr.
- [x] F5.7 (W1) Deteksi versi + direktori StarUML (install dir, ekstensi terpasang, health API) di `doctor`/`install`; peringatan eksplisit "hanya StarUML 6.3.1 yang diuji".
- [x] F5.8 (W1) `scripts/install-windows.ps1` (one-liner: `npx -y github:Alfar0nt/staruml-mcp-server install`).
- [x] F5.9 (Planner) README: instalasi lengkap per-OS, referensi CLI, logging/debugging, troubleshooting, catatan versi.
- [x] F5.10 Hotfix hang `get_diagram_image_by_id` (`await img.decode()` ditunda Chromium saat window ter-occlude) → `extension/lib/png-flatten.js` (sinkron, zlib, tanpa DOM) + timeout HTTP client 120 s di `src/utils.ts`.
- [x] F5.11 `generate_diagram` mengembalikan `{id,type,name}`; e2e memakai diff ID (bukan `.at(-1)`).
- **DoD F5**: `/help` menyatakan dukungan **StarUML 6.3.1** (versi lain tak bergaransi) + daftar tool; `doctor` melaporkan direktori+versi StarUML, status ekstensi, dan health API; `install` menyalin ekstensi ke direktori user yang benar; `check_diagram_layout` → 0 overlap untuk ketujuh jenis diagram; `npm test`, `npm run e2e`, `npm run mcp:smoke` hijau; no commit/push.

### F6 — Tindak lanjut audit MCP (repo-owned + dokumentasi native)
Konteks: `MCP-STARUML-AUDIT.md` (2026-12-08). Keputusan user:
- Kerjakan **temuan repo-owned** saja + dokumentasikan temuan native StarUML.
- **PDF (S-1) di-skip** (bukan requirement).
- S-2: persistence **dipertahankan** (parity Script Console v8) + opsi `isolated` + param `timeoutMs`.
- S-5 & S-9 = **non-bug** (S-5 terbukti: server balikin image block; `null` = artefak render Code Mode).
- S-14: **repro dulu**, lalu tambal bila terbukti.
- Acuan versi: **6.3.1 (app.asar)**; runtime 6.3.4 hanya peringatan (perilaku `doctor` sekarang).
- Native (S-3,4,6,7,8,10,12,13,15): didokumentasikan sebagai batasan scripting StarUML, bukan dikode.

### Kontrak beku `/execute_script` (revisi pasca-kritik W1/W2)
Request `{code, isolated?: boolean, timeoutMs?: number}` → `{result, error, output}`.
- **Omit-by-default**: klien (zod) TIDAK mengirim `isolated`/`timeoutMs` bila user tidak memberi (kompatibel v7/v8 yang mungkin menolak field asing). Pakai `.optional()` **tanpa** `.default()`; susun body kondisional.
- **Validasi berlapis**: zod menolak di luar range (fail fast, pesan MCP jelas); extension clamp sebagai defense untuk klien non-MCP (`curl`).
- **Kebijakan nilai**: range `[100, 30000]` ms; `undefined` → `5000`; non-finite/di luar clamp ke batas. `timeoutMs` = batas JS **sinkron** `vm`, bukan batas HTTP, tidak membatalkan async.
- **`isolated:false` (default)**: context persisten (parity Script Console v8); `let`/`const` boleh bentrok.
- **`isolated:true`**: context `vm` baru per panggilan; `let`/`const` boleh dideklarasi ulang. **Bukan sandbox keamanan** (akses `app` penuh); tak dikenal di v7/v8.
- **Console per-call berbasis closure** (bukan state global `currentOutput`) agar output dua panggilan paralel tidak tercampur. Bentuk respons tidak berubah.

- [x] F6.1 (W1) `extension/lib/script-runner.js`: `executeScript(code, app, type, { isolated = false, timeoutMs = 5000 } = {})`; `isolated` → `vm.runInNewContext` (sandbox `{app,type,console}` sama), default persisten; console capture closure per-call; normalize timeout (finite → clamp `[100,30000]`, invalid → `5000`); `settleExplorer(app)` tetap di `finally` (best-effort, tak menutupi error utama). `extension/lib/endpoints.js` meneruskan `args.isolated`/`args.timeoutMs` + validasi tipe.
- [x] F6.1b (W1) `test/server/script-runner.test.mjs`: persistent const bentrok vs isolated const ok; global isolated tak bocor ke call berikut/persistent; `timeoutMs` memicu timeout loop sinkron + output pra-error tetap ada + call berikut tetap jalan; clamp min (0/negatif/<100) & max (>30000) + batas tepat 100/30000 (uji normalizer langsung, tanpa delay panjang); invalid → 5000; console per-call terpisah; `settleExplorer` 1× pada sukses/throw/timeout + aman bila explorer hilang.
- [x] F6.2 (W2) `src/mcp-server.ts`: schema execute_script + `isolated: z.boolean().optional()`, `timeoutMs: z.number().int().min(100).max(30000).optional()` (zod 3.22.4 — `.int()`, bukan `z.int()`); body kondisional (omit bila undefined); update deskripsi (isolated, clamp, default 5000, caveat sync-only/not-sandbox). `src/utils.ts`: preflight `GET /` sekali saat cold (`PROBE_TIMEOUT_MS=1500`, hanya bila `apiToken===undefined`); timeout terpisah (`TOKEN_TIMEOUT_MS=30000`, `API_TIMEOUT_MS=120000` tetap); `timeoutOr(err, slug, ms)` pakai ms aktual; retry maks 2 + backoff 250ms→1000ms (+jitter) HANYA error koneksi (`ECONNREFUSED`/`ECONNRESET`), TIDAK untuk timeout token; TIDAK retry data call (efek samping) — refresh sekali saat `401` (aman); pertahankan single-flight `tokenRequest`; pesan actionable ("not reachable … run doctor" / "not responding … busy renderer/modal"); export `_resetApiToken()` (test-only) + seam env `STARUML_API_TIMEOUT_MS`.
- [x] F6.2b (W2) `test/cli/utils.test.mjs` (port `0`, tanpa StarUML): T1 token 404 no-auth; T2 token 200 → `Authorization`; T3 single-flight; T4 koneksi tak pernah balas → gagal <3s pesan "not responding" (bukan 120s); T5 port tertutup → "not reachable" + doctor; T6 401→refresh 1×; T7 envelope gagal bawa error+slug; T8 tanpa opsi → body hanya `{code}`; T9 dengan opsi → diteruskan apa adanya; T10 zod tolak 50/40000/1.5, terima 100/30000; T11 pesan timeout memuat ms aktual; T12 retry koneksi terbatas. `beforeEach` `_resetApiToken()`.
- [x] F6.3 (Planner) Integrasi + verifikasi: merge W1+W2; `npm run build`; `npm test`; `npm run e2e`; `npm run mcp:smoke` (spawn `build/index.js` lokal → `opencode.jsonc` tak diubah). Live: `curl /execute_script {isolated:true}` redeclare `const` sukses; `timeoutMs:7000` membuktikan batas naik (>5000). **Status: `npm test` 80/80, build hijau; `e2e` all checks passed; `mcp:smoke` 7/7; live isolated 1→2 OK, persistent tetap bentrok, `timeoutMs:7000` busy 6 s OK, `isolated:"true"` 400. Diagram uji dibersihkan (12→4).**
- [x] F6.4 (Planner) Dokumentasi: `MCP-STARUML-AUDIT.md` (S-1 skip + alasan; S-2/S-11 resolved; S-5/S-9 non-bug; S-14 akar masalah = stall renderer/transport, bukan handshake token, + mitigasi + status repro), `README.md` §v6.3 limitations/troubleshooting (PDF tak didukung; `isolated`/`timeoutMs` + caveat; native S-3,4,6,7,8,10,12,13,15), `LESSONS.md`, sinkronkan `.ai/TRD.md` / `.ai/DESIGN.md` yang masih menyebut timeout 2000 ms. Acuan versi 6.3.1 (app.asar); 6.3.4 hanya peringatan.
- **DoD F6 (terpenuhi, live 2026-12-08)**: `node --test test/server/script-runner.test.mjs` + `node --import tsx --test test/cli/utils.test.mjs` hijau **tanpa StarUML**; assert payload omit-by-default; `npm test`/`npm run build` hijau; `npm run e2e` + `npm run mcp:smoke` hijau; live `isolated:true` izinkan redeclare `const` + `timeoutMs:7000` naikkan batas; S-14 bukti repro deterministik (T4/T5) + status live (time-box 20 cold start/30 menit → "tak tereproduksi" bila habis) + mitigasi terpasang; README/audit akurat; no commit/push.

## Worker 1 — F6 block
- Worktree `/mnt/d/github-repo/wt-w1-audit`, branch `worker/1-audit-core`.
- Scope: `extension/lib/script-runner.js`, `extension/lib/endpoints.js`, `test/server/script-runner.test.mjs`.
- Larangan: `src/**`, `extension/lib/mermaid/**`, `extension/main.js`, `extension/lib/server.js`, `.ai/*`, `docs/*`, `README.md`, `MCP-STARUML-AUDIT.md`, `LESSONS.md`.
- Lapor: append `.ai/status/worker-1.md` (repo utama) + ringkas di pane.

## Worker 2 — F6 block
- Worktree `/mnt/d/github-repo/wt-w2-audit`, branch `worker/2-mcp-client`.
- Scope: `src/mcp-server.ts`, `src/utils.ts`, `test/cli/utils.test.mjs`.
- Larangan: `extension/**`, `.ai/*`, `docs/*`, `README.md`, `MCP-STARUML-AUDIT.md`, `LESSONS.md`.
- Lapor: append `.ai/status/worker-2.md` (repo utama) + ringkas di pane.

### F10 — Update notice (v0.4.3)
Spec: `docs/superpowers/specs/2026-12-13-update-notice-design.md`. Plan rinci: `docs/superpowers/plans/2026-12-13-update-notice.md`.
Konteks: user pin tag (`#v0.4.2`) → tidak pernah tahu ada rilis baru. `serve` pakai stdout untuk MCP, jadi notice harness harus lewat **hasil tool**, bukan stderr. Tanpa auto-update (restart StarUML wajib + bisa buang kerjaan user).

- [x] F10.1 (W1) `src/update-check.ts`: `checkForUpdate` (redirect manual `Location`, timeout 1500 ms, cache single-flight, gagal → `null`), `compareVersions`, `parseLatestTag`, `updateNotice`, `cliUpdateLines`, `isUpdateCheckEnabled` (`STARUML_MCP_NO_UPDATE_CHECK`, `--no-update-check`); seam test `STARUML_MCP_UPDATE_BASE`. Test `test/cli/update-check.test.mjs` (tanpa jaringan).
- [x] F10.2 (W2) `src/mcp-server.ts`: pisah `createMcpServer(apiPort, { debug, updateCheck })` + `startMcpServer`; `instructions` menyatakan `[server notice]` berasal dari server; `appendNotice` (content block kedua) HANYA pada **sukses** `generate_diagram` + `check_diagram_layout`, sekali per proses; tool JSON & `execute_script` tidak disentuh. Test `test/cli/mcp-update.test.mjs` (in-memory transport + fake StarUML API).
- [x] F10.3 (Planner) `src/cli.ts`: `--no-update-check` + baris help; `doctor`/`version` cetak `cliUpdateLines`; `startServe` menyuntik `updateCheck`. Test `test/cli/cli.test.mjs`.
- [x] F10.4 (Planner) Dokumentasi (README §Updating, `AGENT-INSTALL.md`, `llms.txt`, `.ai/*`) + verifikasi + rilis **v0.4.3**.
- **DoD F10**: `npm test` + `npm run build` hijau; `npm run mcp:smoke` hijau (stdout tetap bersih saat startup); `STARUML_MCP_UPDATE_BASE=http://127.0.0.1:1/latest ... version` exit 0 tanpa stack trace; tool prosa dapat blok kedua, tool JSON/`execute_script` tetap 1 blok; Playwright/Brave **N/A** (tanpa UI web); no commit/push tanpa izin user.

## Worker 1 — F10 block
- Worktree `/mnt/d/github-repo/wt-w1-update`, branch `worker/1-update-engine`.
- Scope: `src/update-check.ts`, `test/cli/update-check.test.mjs`.
- Larangan: `src/cli.ts`, `src/mcp-server.ts`, `extension/**`, `.ai/IMPLEMENTATION-PLAN.md`, `docs/*`, `README.md`.
- Lapor: append `.ai/status/worker-1.md`. Tanpa commit.

## Worker 2 — F10 block
- Worktree `/mnt/d/github-repo/wt-w2-update`, branch `worker/2-mcp-notice`.
- Scope: `src/mcp-server.ts`, `test/cli/mcp-update.test.mjs`.
- Larangan: `src/update-check.ts`, `src/cli.ts`, `src/utils.ts`, `extension/**`, `.ai/IMPLEMENTATION-PLAN.md`, `docs/*`, `README.md`.
- Lapor: append `.ai/status/worker-2.md`. Tanpa commit.

## Open questions (verifikasi saat E2E)
- Bentuk `data` respons `/generate_diagram` di v8 asli.
- `app.diagrams.getHiddenEditor()` tersedia saat generate (bukan init).
- `@Diagram` menangkap SysML/ERD/Mindmap/DFD di project nyata.
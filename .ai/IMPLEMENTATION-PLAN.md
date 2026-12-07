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

## Open questions (verifikasi saat E2E)
- Bentuk `data` respons `/generate_diagram` di v8 asli.
- `app.diagrams.getHiddenEditor()` tersedia saat generate (bukan init).
- `@Diagram` menangkap SysML/ERD/Mindmap/DFD di project nyata.
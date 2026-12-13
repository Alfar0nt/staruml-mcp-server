# DESIGN — Keputusan Teknis & Batasan

## Prinsip
- **Minimal diff**: jangan ubah MCP server bila tidak perlu. v0.3.0 sudah menangani "tanpa token" (404).
- **Tanpa dependency baru** untuk extension (`http`, `vm`, `util`, `path`, `fs` builtin). Mermaid diparse manual (subset).
- Extension hanya di folder user; tidak menyentuh instalasi StarUML.
- Perubahan model harus Undo-friendly: **satu** `OperationBuilder` per diagram.

## Keputusan kontrak (dari kritik worker)
1. `generateDiagram(app, code, opts)` — jenis dideteksi dari header; `opts.type` = override opsional. `type` **bukan** parameter wajib.
2. Return internal `{diagram}`; endpoint `/generate_diagram` membalas `data: true`.
3. File mermaid: `parse.js` (semua jenis) + `build.js` + `index.js` (bukan 7 file).
4. Urutan jenis: **er → mindmap → class → flowchart-core → state → requirement → sequence**.
5. `vm` **bukan** sandbox; hanya loopback; tanpa auth. Dokumentasikan di README.

## Struktur file & ownership
| Area | Owner | File |
|---|---|---|
| Skeleton + server + 4 endpoint + execute_script | Worker 1 | `extension/package.json`, `extension/main.js`, `extension/lib/server.js`, `extension/lib/endpoints.js`, `extension/lib/script-runner.js`, `extension/preferences/*`, `test/server/*` |
| Mermaid parser+builder+test | Worker 2 | `extension/lib/mermaid/{index,parse,build}.js`, `extension/lib/mermaid/README.md`, `test/mermaid/*` |
| Wiring, docs, integrasi, E2E | Planner | `extension/main.js` (wiring), `README.md`, `.ai/*` |

W2 **tidak** menyentuh `main.js`/`server.js`/`endpoints.js`. W1 **tidak** menulis parser.

## Kontrak antar-worker (beku)
```js
// extension/lib/mermaid/index.js  (W2)
// @param {object} app   - global StarUML app
// @param {string} code  - mermaid source
// @param {object} [opts]- { type?: 'classDiagram', maxNodes?: number }
// @returns {{ diagram: object }}
// throws Error(ramah) untuk jenis tak didukung / type.* hilang / input terlalu besar
exports.generateDiagram = function (app, code, opts) {}

// extension/lib/mermaid/parse.js (W2, murni — tanpa app)
// @returns {{ kind: string, [IR fields] }}
exports.parseMermaid = function (code) {}
```
W1 memanggil `require('./lib/mermaid').generateDiagram(app, code)` dan membungkus error ke envelope.

## endpoint handler
```js
// lib/endpoints.js — return `data`; server.js yang bikin envelope/status
exports.generateDiagram = async (args) => true
exports.getAllDiagramsInfo = async (args) => [...]
exports.getCurrentDiagramInfo = async (args) => {...} | null
exports.getDiagramImageById = async (args) => "base64..."
exports.executeScript = async (args) => ({result, error, output})
```
`server.js`: parse body, envelope, status, error, `EADDRINUSE`, cleanup.

## Pembuatan model (W2, wajib)
- Cangkang diagram: `app.factory.createDiagram(...)`.
- Isi: satu `OperationBuilder`; pola `extensions/default/diagram-generator/main.js` (`new ViewType()`, `view._parent=diagram`, `view.model=model`, `view.initialize(...)`, `builder.insert`, `builder.fieldInsert(diagram,'ownedViews',view)`).
- Set properti model sebelum insert; relasi `end1/end2.reference` / `source/target`.
- `layoutDiagram` setelah `doOperation`; beri koordinat awal agar redo tidak 0x0.
- Jangan destructure `app`/`type` di top-level; ambil dari argumen (agar `parse.js` bisa dites di Node polos).

## execute_script
- 1 `vm.Context` persisten (default); `isolated:true` → `vm.runInNewContext` per call; console capture closure per call; `timeoutMs` default 5000, clamp `[100, 30000]`.
- Inject `app`, `type`, `console`. Tidak ada `require`/`process`/timer.
- Format result: string→`JSON.stringify`, lain→`util.inspect`, `undefined`→`"undefined"`.

## Batasan (tulis di README)
- Mermaid subset per jenis (bukan grammar penuh). Detail di `extension/lib/mermaid/README.md`.
- `execute_script` bukan QuickJS; tanpa `await` top-level/`require`/timer/file. Bukan sandbox keamanan.
- Tanpa token/auth (loopback). v8 Bearer tidak relevan.
- `getHiddenEditor()`/layout hanya dipanggil saat generate, bukan init.

## Update notice (v0.4.3)
- Engine `src/update-check.ts`: satu `GET .../releases/latest` dengan `redirect:"manual"` (baca header `Location`), timeout 1500 ms, cache single-flight per proses, **semua** kegagalan → `null`; tag wajib berawalan `v`, tag prerelease diabaikan; opt-out `--no-update-check` / `STARUML_MCP_NO_UPDATE_CHECK`.
- Kanal CLI: stdout `doctor`/`version`. Kanal MCP: content block **kedua** pada **sukses** `generate_diagram`/`check_diagram_layout`, sekali per proses. Tool JSON (`get_all_diagrams_info`, `get_current_diagram_info`) dan `execute_script` tidak disentuh (agent mem-`JSON.parse` hasilnya).
- Tanpa auto-update: extension hanya reload saat StarUML restart, dan restart otomatis bisa membuang pekerjaan user.

## Instalasi
`%APPDATA%\StarUML\extensions\user\staruml-api-server\` (WSL: `/mnt/c/Users/<user>/AppData/Roaming/StarUML/extensions/user/staruml-api-server/`). Restart StarUML.

## Rollback
Hapus folder extension user → restart. Tidak ada perubahan instalasi.
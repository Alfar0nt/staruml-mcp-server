# TRD — Extension API Server StarUML v6.3

## Fakta hasil recon (evidence)
- StarUML terpasang: **6.3.1** (`/mnt/c/Program Files/StarUML/resources/app.asar`; `package.json` → `version 6.3.1`, `apiVersion 6.3.1`).
- v6.3 extension bawaan: `extensions/default` + `extensions/essential` (aws bpmn c4 common dfd erd flowchart gcp mindmap sysml uml wireframe). **Tidak ada** api-server / mermaid / script-console.
- Extension renderer: folder berisi `package.json` (`{"order":n}`) + `main.js` yang `exports.init`. Loader: `src/extensibility/extension-loader.js`. Renderer punya `require()` Node.
- User extension dir: `path.join(userData, '/extensions/user')` (`ExtensionLoader.getUserExtensionPath`).
- v6.3 API: `app.getAppPath()` (renderer → `ipcRenderer.sendSync('get-app-path')`, `src/app-context.js:468`), `app.diagrams.getCurrentDiagram()` (`src/ui/diagram-manager.js:262`), `src/engine/diagram-export.js` → `getImageData(diagram,"image/png")` → base64 tanpa prefix.
- `app.preferences.get('apiServer.port')`; preference schema object `{id,name,schema}`, tiap key: `text`,`type`,`default` (kecuali `section`).
- Selector `@Diagram` = `instanceof type.Diagram` → menangkap UML, ERD (`ERDDiagram`), Flowchart (`FCFlowchartDiagram`), Mindmap (`MMMindmapDiagram`), DFD (`DFDDiagram`). Alternatif API: `app.repository.getInstancesOf('Diagram')`.
- **Undo & builder (kritikal)**: `app.engine.addModel`/`addModelAndView` dan `app.factory.defaultModelAndViewFn` **masing-masing** membuka OperationBuilder sendiri → factory per elemen = N langkah undo. Bulk wajib **satu** OperationBuilder untuk seluruh diagram (pola `extensions/default/diagram-generator/main.js`). `layoutDiagram` **bukan** undoable → panggil setelah `doOperation`.
- v8.1.0 (referensi): binary native, JS di-bundle; `extensions/*/` stub. `extensions/default/mermaid/parser/*.json` = tabel Jison (`symbols/terminals/productions/table/defaultActions/lexer`) **tanpa semantic action** (action ada di Rust) → tidak bisa dipakai langsung, hanya referensi grammar. API server = string Rust `StarUML::main_process::api_server`; string kontrak: `Invalid request body`, `Content-Type must be application/json`, `Requests from web browsers are not allowed`, `127.0.0.1`, `Hello from StarUML API Server!`, `appName: Required`, `code: Required`, `diagramId: Required`, `WWW-Authenticate: Bearer`, `apiServer.runOnStart`, `apiServer.port`.
  > **Open question** (verifikasi saat E2E): bentuk `data` respons `/generate_diagram` di v8 (TRD ini asumsi dari string).

## Kontrak HTTP (target v6.3, cocok dengan MCP v0.3.0)
- Bind **hanya** `127.0.0.1`, default port `58321` (pref `apiServer.port`).
- Endpoint: `POST`, `Content-Type: application/json` (terima `; charset=utf-8`).
- Sukses: `{"success": true, "data": <any>}`. Gagal: `{"success": false, "error": "<msg>"}` + status (400/404/500).
- `POST /request_api_token` → **404** (sengaja; `src/utils.ts` ⇒ `apiToken=null`, tanpa auth). *(ponytail: no auth di v6.3, loopback; tambahkan token bila perlu hardening. `vm` bukan sandbox.)*
- `GET /` → `text/html` `Hello from StarUML API Server!`.
- Tolak request ber-`Origin` → 403 `Requests from web browsers are not allowed`.
- Tangani: JSON body kosong/rusak/melebihi limit, `Content-Type` salah, method salah, query string, request putus, `EADDRINUSE` (log jelas + health tidak bohong).

### Payload
| Slug | Request | Response `data` |
|---|---|---|
| `/generate_diagram` | `{code}` | `true` |
| `/get_all_diagrams_info` | `{}` | `[{id,type,name,description}]` |
| `/get_current_diagram_info` | `{}` | `{id,type,name,description}` \| `null` |
| `/get_diagram_image_by_id` | `{diagramId}` | base64 PNG string |
| `/execute_script` | `{code}` | `{result:string\|null, error:string\|null, output:[{level,message}]}` |

`id` = `diagram._id`; `type` = `diagram.constructor.name`.

## Struktur file
```
extension/
  package.json            # {"order": 999}
  main.js                 # init(): baca prefs → start server; exports.init
  lib/server.js           # http server, routing, validasi, envelope, cleanup
  lib/endpoints.js        # 5 handler (pakai `app` global)
  lib/script-runner.js    # execute_script via node:vm
  lib/mermaid/index.js    # generateDiagram(app, code, opts) -> {diagram}
  lib/mermaid/parse.js    # code -> IR (murni, unit-testable)
  lib/mermaid/build.js    # IR -> model+view StarUML (argumen app/type, builder tunggal)
  preferences/api-server.json
  menus/api-server.json   # opsional fase 2 (start/stop)
test/
  server/*.test.mjs
  mermaid/*.test.mjs
```

## Detail
### server.js
- `http.createServer`, listen 127.0.0.1 pada `app.preferences.get('apiServer.port') || 58321`; `runOnStart` dicek sebelum listen.
- Tangani `server.on('error')` `EADDRINUSE` → log jelas, jangan crash diam.
- Cleanup `server.close()` saat `window` unload/quit.
- Multi jendela renderer → extension dimuat per jendela; hanya jendela pertama yang bind sukses, sisanya catat EADDRINUSE (jangan lempar).
- Router: cocokkan method+path persis (abaikan query). Kumpulkan body (limit ~10MB) → `JSON.parse` aman.

### endpoints.js
- `get_all_diagrams_info`: `app.repository.select('@Diagram')` → map. `get_current_diagram_info`: `app.diagrams.getCurrentDiagram()` boleh `null`. Diagram tak dikenal → 404.
- `get_diagram_image_by_id`: `require(path.join(app.getAppPath(),'src','engine','diagram-export.js'))` → `getImageData(diagram,'image/png')`. Modul butuh `document`/`window` → renderer saja. Fallback hanya bila require terbukti gagal (jangan preemptif).

### script-runner.js
- `vm.createContext` **persisten** per sesi (default); `isolated:true` → `vm.runInNewContext` per call. Inject `app`,`type`,`console` (log/info/warn/error → output; closure per call). Intrinsics vm otomatis.
- `vm.runInContext(code, ctx, {timeout: timeoutMs})`; `timeoutMs` default 5000, clamp `[100, 30000]`, invalid → 5000 (batas JS sinkron).
- Format: string → `JSON.stringify`; lain → `util.inspect(v,{depth:4})`; `undefined` → `"undefined"`. `error` = message+stack; `result=null` bila error.
- Catatan: bukan sandbox (akses `app` penuh); timeout hanya membatasi JS sinkron; tanpa top-level await/require/timer; bukan QuickJS identik. Dokumentasikan.

### Mermaid
- Tanpa dependency mermaid/v8-tables. Parser baris/regex manual + preprocessor (buang frontmatter `---`, `%%{init}%%`, komentar `%%`, `;` separator, unescape `#quot;/#amp;`, normalisasi CRLF/BOM).
- `parseMermaid(code)` → IR; lempar Error terstruktur untuk header tak dikenal.
- `build.js` feature-detect `type.*` (essential extension bisa dimatikan) → Error ramah, bukan `TypeError`. Set properti model **sebelum** `builder.insert`. Relasi: `end1/end2.reference` (undirected) atau `source/target` (directed). ERD kolom → `entity.columns` (`type/primaryKey/foreignKey/unique`). State butuh `UMLRegion` lebih dulu. Mindmap anak → `MMNode.ownedElements` + `MMEdge`, view via `containerView/containedViews`.
- Cangkang diagram via `app.factory.createDiagram` (wrapper/frame benar), isi via satu `OperationBuilder`.
- Cap input: `maxNodes` (200) **dan** `maxElements` (800) yang menghitung node + relasi + member + message + kolom; cek dilakukan sebelum `build` (fungsi murni `checkSize`) → error ramah. Cap node saja tidak cukup: `A --> B` ×5000 = 2 node tapi membekukan renderer.
- Urutan implementasi: **er → mindmap → class → flowchart-core → state → requirement → sequence** (sequence paling mahal).

## Risiko & mitigasi
| Risiko | Mitigasi |
|---|---|
| Undo jadi N langkah | satu OperationBuilder per diagram; E2E buktikan 1 undo |
| `EADDRINUSE` / multi jendela | tangani error listen, jangan crash |
| Extension essential dimatikan → `type.X` undefined | feature-detect di builder |
| Geometri 0x0 setelah redo | beri koordinat awal di `initialize`; `layoutDiagram` setelah `doOperation` |
| `diagram-export.js` require dari asar gagal | fallback render canvas manual (hanya bila terbukti) |
| `getHiddenEditor()` belum ada saat init | verifikasi E2E; hindari panggil di init |
| Mermaid subset tidak lengkap | definisi subset + README + fixture per jenis |
| Dua worker sentuh `main.js` | W2 tidak menyentuh `main.js`/`server.js`/`endpoints.js` |

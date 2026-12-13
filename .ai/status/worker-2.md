# Worker 2 — status

## Critique (fase plan)

### 1. Strategi parser
- Tabel v8 (`/tmp/opencode/v8deb/opt/StarUML/extensions/default/mermaid/parser/*.json`) **tidak bisa dipakai langsung**. Isi: `symbols`, `terminals`, `productions`, `table`, `defaultActions`, `lexer`. `productions` = `[lhs, len]` saja → **tanpa semantic action** (action ada di Rust). Lexer punya `conditions` + `actions` (bisa tokenisasi), tapi tabel LR hanya menghasilkan accept/reduce; seluruh pembentukan IR/DB tetap harus ditulis manual. Biaya: driver LR generik ±250–400 LOC + mapping reduce-by-index (brittle, unreadable) → nol manfaat vs parser tulisan tangan.
- Pakai tabel v8 **hanya sebagai referensi grammar**: daftar token relasi (`AGGREGATION/EXTENSION/COMPOSITION/DEPENDENCY/LOLLIPOP`), bentuk node flowchart, token cardinality class/ER. Menghilangkan tebakan tanpa menambah kode runtime.
- Dependency npm `mermaid` **ditolak**: ESM + `exports` map, butuh DOM/d3/cytoscape, tanpa bundler di renderer; vendoring `node_modules` = ratusan file di folder extension user, dan versi grammar beda dari yang dipakai StarUML v8. Alternatif ringan (`@mermaid-js/parser`/langium) juga ESM + generated parser besar.
- Rekomendasi: parser baris/regex manual per jenis, **tanpa dependency**, dengan preprocessor bersama: buang frontmatter `---`, `%%{init}%%`, komentar `%%`, `;` sebagai separator, unescape `#quot;/#amp;`, normalisasi CRLF/BOM.
- Konsekuensi yang harus diterima eksplisit: bukan grammar Mermaid penuh. `parseMermaid` harus **melempar error terstruktur** untuk header tak dikenal, bukan menebak.

### 2. Cakupan & urutan (kritik utama: urutan plan salah risiko)
- Urutan plan `class → flowchart → er → sequence → state → mindmap → requirement` menaruh yang termahal terlalu awal dan yang termurah terlalu akhir. Usul: **er → mindmap → class → flowchart(core) → state → requirement → sequence**.
- Alasan: ERD & mindmap = grammar paling kecil + langsung menguji pipa builder/undo. Sequence = paling mahal (butuh `UMLInteraction` → `UMLLifeline.represent` → `linePart`/Frame → `UMLMessage`), walau sintaksnya kelihatan sederhana. Flowchart = paling banyak varian sintaks (rantai `A-->B-->C`, 30 bentuk node, subgraph, style/classDef, `&`, `-.->`, `==>`), jadi pecah: core dulu, subgraph/style belakangan.
- Semua 7 jenis **ada** di v6.3, tapi tersebar di extension berbeda: `uml` (class/sequence/state), `erd`, `flowchart`, `mindmap`, `sysml` (requirement: `extensions/essential/sysml/elements.js:74`, `sysml-factory.js:379`).
- Risiko nyata: user bisa **menonaktifkan** essential extension → `type.SysMLRequirementDiagram`/`type.FCDecision` undefined. Setiap builder wajib feature-detect dan melempar pesan ramah, bukan `TypeError`.
- `requirementDiagram` jangan bikin model baru: map ke `SysMLRequirement` + `SysMLSatisfy/DeriveReqt/Verify/Copy/Trace/Refine` (verb mermaid → kelas itu). `SysMLRequirementDiagram` butuh wrapper `UMLModel` + frame.
- Jangan meniru bug v8 (README-nya mengakui: ERD `identifying` selalu false, Actor/Box tidak didukung, state `--` error, requirement `type/docRef` diabaikan). Definisi subset sendiri, tulis di `extension/lib/mermaid/README.md`.

### 3. Model+view & Undo (bagian paling berisiko di plan)
- `app.engine.addModel`/`addModelAndView` **masing-masing membuka OperationBuilder sendiri** (`src/engine/engine.js:39`, `:104`), dan `app.factory.defaultModelAndViewFn` juga (`src/engine/factory.js` ~527). Tidak ada API transaksi di repository v6.3. Memakai factory per elemen = **N langkah undo** (50 node = 50 undo) → melanggar semangat DoD "Undo jalan".
- Pola benar untuk bulk: **satu** OperationBuilder untuk seluruh diagram, meniru `extensions/default/diagram-generator/main.js:27-57`, `:169-199`: `new ViewType()`, `view._parent = diagram`, `view.model = model`, `view.initialize(null, x1,y1,x2,y2)`, `builder.insert(view)`, `builder.fieldInsert(diagram,'ownedViews',view)`; relasi: set `tail/head` **sebelum** insert. Simpan `model.getViewType()` untuk memilih ViewType.
- Pakai `app.factory.createDiagram(...)` hanya untuk **cangkang diagram** (ia menangani wrapper model + frame SysML/sequence/ERD/flowchart/mindmap dengan benar). Elemen isi tetap lewat builder tunggal.
- Urutan wajib: set properti model **sebelum** `builder.insert` (relasi `end1/end2.reference` untuk undirected; `source/target` untuk directed seperti `MMEdge`/`UMLTransition`; kolom ERD ke `entity.columns` bukan `attributes`, dengan `type/primaryKey/foreignKey/unique`; state butuh `UMLRegion` dibuat lebih dulu lalu region jadi parent; mindmap anak = `MMNode.ownedElements` + `MMEdge`, view anak lewat `containerView`/`containedViews`).
- `layoutDiagram` **bukan** bagian undo. Panggil setelah `doOperation`, pola `main.js:145-152` (`getHiddenEditor()`, `repaint()` dua kali, `app.engine.layoutDiagram(editor, diagram, dir, {node,edge,rank})`; konstanta `app.type.Diagram.LD_TB/LD_LR` ada di `src/core/core.js:4374/4386`). Konsekuensi: geometri awal harus sudah diberikan di `initialize` supaya redo tidak menghasilkan tumpukan 0x0.
- Builder **tidak boleh** destructure global di top-level (`const {Element} = app.type` seperti factory bawaan). Ambil `app`/`type` dari argumen/lazy, supaya (a) `parse.js` bisa diuji di node polos, (b) type yang hilang bisa dideteksi.

### 4. Test murni vs E2E
- Parser: fixture tabel `input → IR deep-equal` per jenis; plus kasus negatif (header tak dikenal, kosong, CRLF+BOM, quote tak tertutup, `%%` comment, `direction LR`, `stateDiagram-v2`) harus menghasilkan Error yang menyebut jenis yang didukung.
- Builder: **jangan** mock `app`/`type` — stub palsu bikin hijau palsu. Biarkan builder tipis dan diverifikasi E2E. Kalau ingin unit, pisahkan fungsi murni kecil (mis. `classMemberToAttr()`), bukan seluruh builder.
- E2E minimum yang **wajib** divalidasi Planner per jenis (bukan cuma `success:true`):
  - diagram muncul di Explorer dengan tipe tepat; view tidak bertumpuk setelah layout.
  - **satu** undo menghapus seluruh diagram (buktikan batching); redo memulihkan; save `.mdj` → reopen tanpa error.
  - `get_diagram_image_by_id` → PNG non-kosong (bukti view benar-benar render, bukan cuma model).
  - detail semantik: arrowhead/cardinality class, kompartemen kolom ERD (PK/FK), frame+lifeline+message sequence, initial pseudostate state, nesting mindmap tidak flat, relasi requirement terlihat.
  - DevTools console bersih; generate dua kali di project sama tidak tabrakan nama.

### 5. Ambiguitas & saran pemecahan
- Kontrak `generateDiagram(app, type, code)` vs payload `{code}` (TRD): `type` **tidak** dikirim endpoint → argumen itu redundan. Usul: `generateDiagram(app, code, opts)` dengan jenis dideteksi dari header, `type` jadi override opsional. Perlu keputusan Planner sebelum beku.
- Beda kontrak: DESIGN return `{diagram}`, TRD response endpoint `true`. Tegaskan: internal `{diagram}`, endpoint `true` (atau id); jangan dua-duanya.
- 7 file `<jenis>.js` = wiring require berlebih untuk manfaat kecil; usul 2 file: `parse.js` (semua jenis) + `build.js` (+ `index.js`). README tetap.
- Pecah F2 jadi 2 gate: **F2a** er+mindmap+class (bukti builder+undo+layout), **F2b** flowchart-core, state, requirement, lalu sequence. Planner dapat checkpoint E2E lebih awal, bukan big-bang.
- Cap input: `maxLines`/`maxNodes` (~200 node) → error ramah; layout pada ratusan node membekukan UI renderer.
- Kasus tepi lain: tidak ada project terbuka (`app.project.getProject()` null) → error; relasi self-loop (`A --> A`); node id tak pernah dideklarasikan (`A-->B` implisit) harus auto-create dengan nama = id; duplicate edge; subgraph id vs label; class generic `~T~` dan member `+foo(x: int) : String$`; ER attribute key `PK, FK`; cardinality `||--o{`; mindmap indentasi tab vs spasi.
- Missing info yang perlu diverifikasi Planner/W1 sebelum E2E: apakah `app.diagrams.getHiddenEditor()` sudah ada saat extension init (method exist, lifecycle belum terbukti); apakah `@Diagram` menangkap diagram SysML/ERD/MM; bentuk response `generate_diagram` v8 sebenarnya (TRD masih asumsi dari string).

## F2a — ER + Mindmap + classDiagram (milestone)

Status: **selesai**, belum di-E2E (butuh StarUML).

Files (worktree `wt-worker-2`):
- `extension/lib/mermaid/parse.js` — pure parser, zero deps: preprocessor (BOM/CRLF, frontmatter, `%%{...}%%`, `%%`, `;` splitting), header dispatch, er/mindmap/class (+ flowchart/state/requirement/sequence untuk F2b), `countNodes`.
- `extension/lib/mermaid/build.js` — `createDiagram` shell + **satu** `OperationBuilder` untuk semua isi; feature-detect setiap `type.*` (pesan ramah bila extension pembawa nonaktif); deterministik layout sendiri (layered grid / tree) supaya 1 undo tetap utuh; `reveal` lewat `app.diagrams.openDiagram`.
- `extension/lib/mermaid/index.js` — kontrak beku `generateDiagram(app, code, opts) -> { diagram }` + cap `maxNodes` (default 200).
- `extension/lib/mermaid/README.md` — subset, aturan parsing, simplifikasi, deviasi.
- `test/mermaid/parse.test.mjs` — 15 test `node:test`.

Keputusan yang menyimpang dari catatan kritik (dan alasannya):
- `app.factory.createDiagram` **tidak** dipakai. Factory membuka OperationBuilder sendiri per panggilan → cangkang jadi operasi undo terpisah. Cangkang (wrapper model + diagram) dibuat manual di builder yang sama, jadi 1 undo menghapus seluruh diagram termasuk shell.
- `layoutDiagram` tidak dipanggil: itu operasi undo tersendiri (`src/engine/engine.js:1514-1546`). Koordinat dihitung sendiri; layout StarUML tetap tersedia manual bagi user. Terdokumentasi di README.
- `type` bukan parameter wajib: jenis dideteksi dari header, `opts.type` hanya override.

Bukti:
```
node --test 'test/mermaid/*.test.mjs'
ℹ tests 15
ℹ pass 15
ℹ fail 0
```

## F2b — flowchart, state, requirement, sequence (milestone)

Status: **selesai** di level kode + parser test, belum di-E2E (butuh StarUML).

- flowchart: `FCProcess/FCAlternateProcess/FCTerminator/FCDecision/FCConnector/FCDatabase/FCPredefinedProcess/FCPreparation/FCData/FCManualInput`, `FCFlow` edges, label `-->|x|`, `-- text -->`, `&` group fan-out, dashed/thick, `subgraph` diabaikan (didokumentasikan).
- stateDiagram(-v2): `UMLStateMachine` → `UMLRegion.vertices/transitions`, nested state = region di dalam `UMLState`, `[*]` → `UMLPseudostate.PSK_INITIAL` / `UMLFinalState`, label transisi → `UMLTransition.triggers` (`UMLEvent`).
- requirementDiagram: `SysMLRequirement` (`id`/`text`, risk+verifymethod → `documentation`), `element` → `UMLClass`, verb → `SysMLSatisfy/DeriveReqt/Verify/Refine/Copy/Trace`, `contains` → composite `UMLAssociation`, unknown verb → `SysMLTrace`, plus `UMLFrameView`.
- sequenceDiagram: host `UMLClass` → `UMLInteraction` → `UMLSequenceDiagram`, `UMLLifeline.represent` = `UMLAttribute` milik host class (syarat `UMLSeqLifelineView`), `UMLSeqMessageView.tail/head` = `linePart`, self-message memakai 4 point.

Bukti (gabungan F2a+F2b):
```
node --test 'test/mermaid/*.test.mjs'
ℹ tests 15   ℹ pass 15   ℹ fail 0
```

## Blocker / belum diverifikasi

- E2E di StarUML 6.3 belum dijalankan (tidak ada instance GUI di sesi worker): 1-undo, PNG non-kosong, nesting view composite state, dan tampilan lifeline sequence harus diverifikasi Planner per DoD.
- `app.diagrams.openDiagram` diasumsikan ada saat extension init (ada di `src/ui/diagram-manager.js:66`); `open:false` disediakan sebagai jalan keluar.
- `SysML*`/`FC*`/`ERD*`/`MM*` types bergantung pada extension bawaan yang aktif; semua sudah feature-detect dengan pesan ramah.
- Belum ada `git commit`/`push` (sesuai instruksi).

## FIX F2 — sequenceDiagram image 500 (planner E2E)

Gejala: `UMLSeqLifelineView`/`UMLSeqMessageView` dibuat tanpa `_parent`; `View.getDiagram()` (`src/core/core.js:1805`) menelusuri `_parent` dan mengembalikan `null`, lalu `UMLSeqMessageView.update` memanggil `this.getDiagram().showSequenceNumber` → `Cannot read properties of null (reading 'ownedViews')`.

Perubahan (hanya `extension/lib/mermaid/build.js`, fungsi `buildSequence`):
- `UMLFrameView`, `UMLSeqLifelineView`, `UMLSeqMessageView` sekarang memakai `addView(builder, dgm, view)` (yang men-set `view._parent = diagram` + insert + `fieldInsert`), dan `_parent` juga di-set eksplisit sebelum `initialize`.
- `linePart` tetap subview lifeline (dibuat oleh constructor `UMLSeqLifelineView`); geometri linePart tetap di-set sebelum insert.
- `tail`/`head` = `linePart` masing-masing lifeline; `points` 2 titik untuk pesan normal, 4 titik untuk self-message (koordinat absolut, sesuai `EdgeView.points`).
- `UMLMessage.messageSort`: `reply` untuk `-->>`/`-->`, `synchCall` untuk sisanya. `sendEvent`/`receiveEvent` tidak ada di v6.3 (`UMLMessage` hanya punya `messageSort`/`signature`/`connector`/`sequenceNumber`), jadi tidak di-set.

Tidak ada perubahan parser → fixture test tidak berubah.

Bukti:
```
node --test 'test/mermaid/*.test.mjs'
ℹ tests 15   ℹ pass 15   ℹ fail 0
```

## FIX F2 — Model Explorer auto-scroll setelah generate

Gejala: setelah `generate_diagram`, tree Model Explorer menggulir sendiri beberapa detik (runtime: scrollTop 528→550→594) dan scroll manual kalah. Sebab: `src/app-context.js:825-836` memanggil `modelExplorer.select(elem, true)` untuk **setiap** elemen pada event repo `created`; satu OperationBuilder membuat semua model sekaligus → N animasi `scrollTop` 500ms berantre (`src/views/model-explorer-view.js:485-503`).

Perubahan (`extension/lib/mermaid/build.js`, fungsi baru `settleExplorer`, dipanggil di `build()` tepat setelah `reveal(...)`, jadi setelah `doOperation` dan setelah `app.diagrams.openDiagram`):
- `app.modelExplorer.$viewContent.stop(true, true)` — buang animasi yang sedang jalan + antreannya.
- `app.modelExplorer.select(diagram, false)` — highlight diagram baru tanpa scroll (`scrollTo !== true` → `animate(...)` tidak dipanggil).
- Seluruh helper dibungkus `try/catch` + guard `app && app.modelExplorer &&`; explorer/`$viewContent` tidak ada → no-op.
- `settleExplorer` dipanggil juga saat `open:false`, karena antrean animasi berasal dari `created`, bukan dari `openDiagram`.

Catatan: worktree `/mnt/d/github-repo/wt-worker-2` sudah tidak ada (F2 sudah di-merge Planner), jadi patch diterapkan langsung di salinan hasil merge `staruml-mcp-server/extension/lib/mermaid/build.js`. Tidak ada file W1 yang disentuh.

Bukti:
```
node --test 'test/mermaid/*.test.mjs'
ℹ tests 15   ℹ pass 15   ℹ fail 0
```

## FIX F2 — konten menempel pojok kiri-atas / ter-crop

Gejala: view hasil generate mulai di (0,0) (`left/top = 0`), jadi konten mepet tepi kanvas dan kadang terpotong.

Perubahan (`extension/lib/mermaid/build.js` saja):
- `const MARGIN = 40` (baris ~21).
- Helper baru `applyMargin(positions)` — menggeser seluruh koordinat agar tepi kiri-atas konten = `MARGIN`; sekaligus memperbaiki `x` negatif dari grup ter-center (dulu grup 2 node menghasilkan `x = -(w+60)/2` → ter-crop di kiri).
- `layoutGraph()` dan `layoutTree()` sekarang `return applyMargin(positions)`.
- stateDiagram: `place(null, rootRegion, MARGIN, MARGIN)`; posisi pseudostate initial/final di-clamp `Math.max(MARGIN, ...)` (initial dulu bisa `y = -40`).
- Frame requirementDiagram & sequenceDiagram: `frame.initialize(null, MARGIN, MARGIN, ...)` (dulu `8`).

Bukti:
```
node --test 'test/mermaid/*.test.mjs'
ℹ tests 15   ℹ pass 15   ℹ fail 0
```

## Stress test (planner)

Target: `http://127.0.0.1:58321`, StarUML 6.3.4 live (tidak di-restart). Skrip: `/tmp/opencode/stress-w2/run.mjs`, hasil mentah `/tmp/opencode/stress-w2/results.json`.

| # | Skenario | Status | HTTP | generate | PNG | PNG (WxH) | type | undo | redo | explorer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | classDiagram 120 kelas / 100 relasi (+member) | PASS | 200 | 6507 ms | 3.31 MB / 2011 ms | 35977x3150 | UMLClassDiagram | count -1, id hilang, 0 diagram lama terhapus | id kembali | animated=false, queue=0 |
| 2a | flowchart 90 node TD (rantai bercabang, decision, label) | PASS | 200 | 6460 ms | 1.48 MB / 639 ms | 1025x33100 | FCFlowchartDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 2b | flowchart 90 node LR | PASS | 200 | 6811 ms | 0.87 MB / 518 ms | 58575x525 | FCFlowchartDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 3 | sequenceDiagram 15 participant / 40 message (termasuk `-->>`) | PASS | 200 | 3320 ms | 0.75 MB / 558 ms | 6377x4302 | UMLSequenceDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 4 | stateDiagram-v2 40 state / 51 transisi (`[*]` awal+akhir) | PASS | 200 | 4747 ms | 0.72 MB / 331 ms | 8977x1290 | UMLStatechartDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 5 | erDiagram 25 entity / 30 relasi (PK/FK/UK) | PASS | 200 | 2593 ms | 0.50 MB / 367 ms | 11475x1150 | ERDDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 6 | mindmap 60 node / kedalaman 5 | PASS | 200 | 5400 ms | 0.80 MB / 349 ms | 2825x4875 | MMMindmapDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 7 | requirementDiagram 25 req / 10 element / 35 relasi | PASS | 200 | 4307 ms | 0.68 MB / 478 ms | 9727x1550 | SysMLRequirementDiagram | id hilang, count -1 | id kembali | animated=false, queue=0 |
| 8 | negatif 250 node | PASS | **400** | 8 ms | — | — | — | — | — | — |

Detail yang diverifikasi tiap skenario 200:
- `get_all_diagrams_info` tepat **1** diagram baru, `type` sesuai.
- PNG base64: signature `89504e47…`, chunk IHDR terbaca, width/height > 0, ukuran > 1 KB.
- Undo: jumlah diagram turun tepat 1, id baru hilang, **tidak ada** diagram lama yang ikut terhapus.
- Redo: id baru kembali dan jumlah diagram pulih.
- `app.modelExplorer.$viewContent.is(":animated")` = **false** dan `queue().length` = **0** pada semua kasus (fix settleExplorer terbukti pada beban besar).
- Skenario 8: pesan persis `Mermaid diagram is too large (250 nodes, limit 200). Split it or raise the maxNodes option.`, tidak ada diagram setengah jadi (jumlah diagram tidak berubah).

Temuan (tidak diperbaiki, hanya dilaporkan):
1. **Layout melar ekstrem.** `layoutGraph` menaruh satu rank = satu kolom/baris, jadi rantai 90 node → 33100 px (TD) dan 58575 px (LR); class 120 → 35977 px lebar. PNG tetap valid di mesin ini, tapi > 32767 px berada di batas canvas Chromium dan bisa gagal/blank di environment lain. Usul: bungkus rank jadi grid (mis. maks 8 rank per baris) atau batasi span; perlu keputusan Planner.
2. **Redo via `/execute_script` balik `error` (vm timeout 2 s)** pada op besar, walau redo **benar-benar diterapkan** (id & count terverifikasi). Itu batas `script-runner` (`vm.runInContext(..., {timeout:2000})`), bukan bug extension. Untuk E2E, pakai undo/redo via UI atau naikkan timeout.
3. Waktu generate 2.6–6.8 s untuk 60–120 node, dominan waktu pembuatan model+view; export PNG 0.3–2.0 s. Belum ada jaminan UI tidak freeze > 1 frame pada ukuran ini (perlu cek manual di StarUML).
4. Project sekarang berisi 21 diagram (12 baseline + 9 hasil stress test) — Planner mungkin ingin menghapusnya sebelum demo.

Catatan: skrip hanya memanggil endpoint HTTP; tidak ada perubahan kode extension, tidak ada restart StarUML, tidak ada git commit/push.

## FIX F2 — layout melar (wrap graf besar)

Perubahan (`extension/lib/mermaid/build.js`, `extension/lib/mermaid/README.md`, `test/mermaid/layout.test.mjs`; parse tidak berubah):
- `MAX_SPAN = 4000` (px per sumbu) + `WRAP_GAP = 80` + `MAX_COLS = 40`.
- `layoutGraph`: setelah rank dihitung, bila panjang sumbu utama (`rankCount * mainStep`) > `MAX_SPAN`, rank dibungkus ke grid. Jumlah kolom dipilih `bestCols()` — mencoba 1..40 dan memilih yang meminimalkan sumbu terbesar (deterministik, tie-break kolom terkecil). Rank yang isinya banyak juga dipecah menjadi sub-baris (`perLine = floor(MAX_SPAN / crossStep)`) supaya satu rank fan-in besar tidak jadi garis 7000 px.
- `layoutTree`: bila baris daun > `MAX_SPAN`, baris dilipat per band (`rowsPerBand = floor(MAX_SPAN / rowStep)`) dan band berikutnya digeser ke kanan sejauh lebar pohon.
- Garis besar tidak berubah untuk graf kecil: 1 rank = 1 baris/kolom (test "short graph keeps one rank per row").
- `app.engine.layoutDiagram` tetap **tidak** dipakai → 1 undo = 1 diagram masih berlaku.
- Diekspor untuk test murni: `layoutGraph`, `layoutTree`, `applyMargin`, `MARGIN`, `MAX_SPAN`.

Span sebelum → sesudah (dihitung dari fungsi layout, px):
- chain 90 rank TD: `150x11630` → **`1640x1920`**
- chain 90 rank LR: `20620x60` → **`2030x1720`**
- class 120 (60 inheritance + 30 dependency): → **`3820x1570`**
- mindmap 200 daun: `12780` (satu sumbu) → **`1580x3988`**
- mindmap 61 node / depth 5: tidak di-wrap (sudah < 4000): **`1120x1940`**

Catatan: PNG StarUML lebih besar dari koordinat layout karena tinggi/lebar view minimum + label; rasio terukur di stress test ~2.8x pada flowchart, jadi chain 90 TD yang dulu 33100 px diperkirakan turun ke ~5500 px. E2E PNG tetap perlu diverifikasi Planner.

Test (`node --test 'test/mermaid/*.test.mjs'`):
```
ℹ tests 22   ℹ pass 22   ℹ fail 0
```
Test baru `test/mermaid/layout.test.mjs` (7 test, tanpa `app`): tidak ada posisi bertumpuk, span maksimum ≤ 6000 untuk chain 90 TD/LR + class 120 + mindmap 200 daun, determinisme (input sama → output sama), `MARGIN` dihormati, graf kecil tidak di-wrap, layout kosong aman.

## F5 — stateDiagram: pseudo-state `[*]` tidak lagi menumpuk

Akar masalah terkonfirmasi: pseudo-state ditempatkan `top - 80` / `top + 100` lalu di-clamp `Math.max(MARGIN, ...)`, jadi pada baris pertama clamp menaruhnya persis di slot state tujuan/sumber (24x24 atau 30x30 menimpa `UMLStateView`).

Perubahan (`extension/lib/mermaid/build.js`, `test/mermaid/state-layout.test.mjs` baru; tidak menyentuh file W1):
- Fungsi murni baru **`layoutState(ir, width, height)`** (diekspor): pseudo-state `[*]` sekarang **node sintetis** (`'<scope>|initial'`, `'<scope>|final'`) yang ikut `layoutGraph`, lengkap dengan edge sintetis `initial -> state` / `state -> final`, sehingga otomatis dapat sel sendiri dan ranknya benar (initial di atas, final di bawah). Tidak ada clamp, tidak ada penempatan manual.
- `buildState` memakai rect dari `layoutState`: model/view state dibuat dari rect, lalu pseudo (view 24/30 px di tengah sel), lalu transitions lewat `entries` map. Masih satu `OperationBuilder` → 1 undo = 1 diagram.
- Region bersarang (`Running { ... }`) ditempatkan **di bawah** konten yang sudah ada dengan kursor global (`cursorY`), bukan lagi `parent + 40`. Hasilnya semua rect (state, pseudo, semua scope) saling lepas; deterministik.
- Tidak ada perubahan pada ERD/class/flowchart/mindmap/requirement/sequence.

Bukti unit (tanpa `app`, kasus persis dari laporan planner):
```
final  (Idle1 --> Final1, Idle1 --> [*]) : views=3 overlaps=[]
nested (Running1 { [*] --> Fast ... }, Running1 --> [*]) : views=7 overlaps=[]
```
Sebelum (runtime live, extension AppData masih build lama): `UMLStateView:Idle1 <> UMLFinalStateView:Final1 overlap 30x6`, `UMLStateView:Running1 <> UMLPseudostateView:Initial1 overlap 24x24`.

Test:
```
node --test 'test/mermaid/*.test.mjs'
ℹ tests 29   ℹ pass 29   ℹ fail 0
```
(7 test baru `state-layout.test.mjs`: initial-only, final-only, keduanya, push-down MARGIN, nested region, determinisme, 40 state/50 transisi — semuanya assert 0 overlap.)

Catatan E2E: server live `127.0.0.1:58321` masih menjalankan salinan extension di AppData (build sebelum fix ini), jadi diagnostik `/execute_script` di sesi ini masih mereproduksi bug lama (30x6 dan 24x24 — sama dengan laporan). Setelah Planner sync AppData + reload, jalankan ulang; perkiraan 0 overlap karena jumlah view dan slot layout identik (3 dan 7 view).

## F6.2 — execute_script opts + S-14 handshake (milestone)

Status: **selesai**, verifikasi hijau. Hanya 3 file:
- `src/mcp-server.ts` — `executeScriptSchema` (diekspor, dipakai `server.tool`): `isolated`/`timeoutMs` **`.optional()` tanpa `.default()`**; body dibangun kondisional (key tak diisi → tidak dikirim; aman untuk v7/v8 yang bisa menolak field asing). `timeoutMs` = `z.number().int().min(100).max(30000)` (tolak di luar range, bukan clamp senyap; extension tetap clamp sebagai defense). Deskripsi tool diperbarui: isolasi konteks vm, default 5000, clamp, dan caveat sync-only (tanpa `await`/`require`/timer/file), plus `timeoutMs` tidak memperpanjang timeout HTTP.
- `src/utils.ts` — `probe()` `GET /` sekali per cold start (`PROBE_TIMEOUT_MS=1500`, auth-free); `TOKEN_TIMEOUT_MS=30000` (v7/v8 dialog user); `API_TIMEOUT_MS=120000` **tetap** untuk data call + seam env `STARUML_API_TIMEOUT_MS`; `timeoutOr(err,slug,ms)` pakai ms aktual (pesan `...ms`); retry maks 2 (250/1000 ms + jitter 0–100) **hanya** `ECONNREFUSED/ECONNRESET/EHOSTUNREACH/ENETUNREACH` — timeout tidak di-retry (dialog token), data call tidak di-retry (hanya refresh token sekali saat 401, aman karena request tak dieksekusi); `tokenRequest` single-flight dipertahankan; `_resetApiToken()` test-only; pesan actionable (`not reachable ... run staruml-mcp-server doctor` / `not responding within 1500ms ... modal dialog`).
- `test/cli/utils.test.mjs` — 12 test T1–T12, mock `127.0.0.1:0` (port 58321 tak pernah disentuh), `beforeEach`/`afterEach` reset token + `STARUML_API_TIMEOUT_MS`, tanpa StarUML.

S-14 (bukti deterministik, bukan live):
- T4 (server terima koneksi, tak pernah balas): gagal **~1517 ms** dengan "not responding within 1500ms" — kode lama menggantung 120 s. Ini mereproduksi kelas kegagalan S-14 di level klien.
- T5 (tidak ada listener): **~1339 ms** (3 percobaan probe) → "not reachable ... doctor".
- T12: probe kena `ECONNRESET` → retry tepat sekali, sukses.
- Interpretasi: extension v6.3 membalas `/request_api_token` 404 instan, jadi 120 s = renderer stall (startup/modal/GC), bukan handshake token. Perbaikan tidak menghilangkan stall StarUML, tapi memangkas worst-case dari 120 s ke ~1.5–3 s + pesan yang bisa ditindak. Live StarUML tidak dijalankan/diuji (tidak mengganggu sesi user); verifikasi live `isolated`/`timeoutMs` tetap milik Planner (butuh extension W1 terpasang).

Bukti:
```
node --import tsx --test test/cli/utils.test.mjs   → tests 12, pass 12, fail 0
node --import tsx --test test/cli/*.test.mjs      → tests 21, pass 21, fail 0
npm run build (tsc)                               → hijau (artefak build/ dikembalikan agar scope tetap 3 file)
```

Catatan: `build/` sempat teregenerasi oleh `npm run build` lalu di-`git checkout` supaya diff worker hanya 3 file; Planner menjalankan build ulang saat integrasi. Tidak ada commit/push. Tidak menyentuh `extension/**`, `.ai/*` spec, docs, README, audit, LESSONS.

## F10b — MCP channel: notice pada prose tools (Task 2)

Status: **selesai**, hijau. 2 file + status ini.

### Perubahan
- `src/mcp-server.ts`:
  - `McpServerOptions { debug?, updateCheck? }`, `createMcpServer(apiPort, opts)` (semua registrasi tool, body tak berubah) dan `startMcpServer = createMcpServer + StdioServerTransport` (satu-satunya `console.error`, stdout tetap bersih).
  - `INSTRUCTIONS` di `ServerOptions.instructions` (satu kalimat soal `[server notice]` berasal dari server, bukan user).
  - Fire-and-forget `Promise.resolve().then(opts.updateCheck).then(v => notice = v, () => {})` — reject tidak jadi unhandled rejection (Node 22 mati).
  - `withNotice(result)`: take-once (`notice = null`), dipakai **hanya** di success `generate_diagram` (kedua cabang) dan `check_diagram_layout` (laporan layout). "No current diagram selected" tidak diberi notice.
  - `appendNotice(result, notice)` pure, diekspor; tidak memutasi input.
  - Tidak menyentuh `get_all_diagrams_info`, `get_current_diagram_info`, `get_diagram_image_by_id`, `execute_script`, atau jalur `response.error`.
- `test/cli/mcp-update.test.mjs` (baru): 5 test, fake StarUML API `node:http` di port 0, `InMemoryTransport.createLinkedPair()` (SDK 1.15.0), tanpa spawn proses.
  1. notice 1×/process + JSON tool & execute_script tetap 1 blok + instructions memuat "server notice";
  2. tanpa checker → tanpa notice;
  3. updateCheck reject → silent, 0 `unhandledRejection`;
  4. jalur 500 → `isError:true`, 1 blok, notice tidak terpakai (call sukses berikutnya tetap dapat);
  5. `appendNotice` tidak memutasi.

### Deviasi / catatan untuk Planner
- **`updateCheck` mengembalikan teks notice siap tampil**, bukan tag mentah. Karena itu Task 3 wiring harus `() => checkForUpdate({current: version}).then(t => t && updateNotice(version, t))` (spec Task 3 masih menulis `.then`-nya tidak ada → notice akan berisi `v0.4.3` saja).
- Urutan connect penting: `server.connect(t2)` **dulu**, baru `client.connect(t1)`. Urutan sebaliknya deadlock (`Request timed out -32001`).
- Teardown wajib: `client.close()`, `server.close()`, `httpServer.closeAllConnections()` + `close()`. Tanpa itu `node --test` menggantung.
- `test/cli/check_diagram_layout` tidak diuji via transport (butuh endpoint fake tambahan); mekanismenya identik dengan `generate_diagram`.
- `node_modules` di worktree ini symlink ke repo utama (untracked). Jangan `npm ci`; `.gitignore` tidak disentuh (di luar scope).

### Bukti
```
node --import tsx --test test/cli/mcp-update.test.mjs   → tests 5, pass 5, fail 0
npm test                                               → pass (semua suite), fail 0
npm run build (tsc)                                    → hijau; build/ di-checkout ulang
```
Tidak ada commit/push. Tidak menyentuh `src/update-check.ts`, `src/cli.ts`, `src/utils.ts`, `extension/**`, `docs/*`, `README.md`, `.ai/IMPLEMENTATION-PLAN.md`.

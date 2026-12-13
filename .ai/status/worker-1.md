# Worker 1 — status

Block milik Worker 1. Planner-only file? Tidak: Worker 1 menulis di sini. Worker lain jangan edit.

## F0.2 Recon
- status: pending
- findings:

## F1.1 extension skeleton
- status: complete
- evidence: `extension/package.json` (`{"order":999}`), `main.js` membaca `apiServer.runOnStart` + `apiServer.port` sebelum listen, listen `127.0.0.1`, log `EADDRINUSE`, `dispose`/`beforeunload` close. Copied to `/mnt/c/Users/maman/AppData/Roaming/StarUML/extensions/user/staruml-api-server/`; StarUML loaded extension and listened on port 58321.

## F1.2 server.js
- status: complete
- evidence: `node --test test/server` — 9 pass, termasuk method/content-type/charset/Origin/JSON/body-limit/envelope/404/EADDRINUSE. `curl -i http://127.0.0.1:58321/` — HTTP 200, `Hello from StarUML API Server!`. Handler error 500 logged; server stayed up.

## F1.3 endpoints.js
- status: complete
- evidence: cURL `POST /request_api_token {}` — 404 `Not found`; `POST /get_all_diagrams_info {}` — 200 `success:true`, satu `UMLClassDiagram` (`Main`); `POST /get_current_diagram_info {}` — 200, diagram sama. `POST /get_diagram_image_by_id {"diagramId":"AAAAAAFF+qBtyKM79qY="}` — 200, base64 PNG; assert signature `89504e470d0a1a0a`, 508 bytes, 125x125. `POST /generate_diagram` sengaja belum diimplementasikan (501).

## F1.4 script-runner.js
- status: complete
- evidence: cURL `POST /execute_script {"code":"console.log(\"hi\", 3); 42"}` → `result:"42"`, output `[{"level":"log","message":"hi 3"}]`. Persistent context probe: `var worker1Probe = 40; ... worker1Probe + 2` → `42`; call berikutnya `worker1Probe + 1` → `41`. `while (true) {}` → timeout ~2000 ms; health tetap HTTP 200.

## F1.5 preferences
- status: complete
- evidence: `extension/preferences/api-server.json`, schema v6.3 `{id,name,schema}`, `check` default true + `number` default 58321. Extension nyata membaca preference dan bind port tersebut.

## F1.6 tests
- status: complete
- evidence: `node --test test/server` — 9 tests, 9 pass. Smoke require seluruh JS + parse JSON berhasil. `git diff --check` bersih.

## Blockers / catatan
- E2E terpasang lulus pada StarUML Windows yang tersedia, tetapi `StarUML.exe` melaporkan `ProductVersion 6.3.4.0`, bukan 6.3.1; jangan klaim verifikasi runtime v6.3.1 hingga diuji di versi itu. Static recon tetap dari app.asar v6.3.1.
- Multi-window GUI belum diuji langsung; unit test mengonfirmasi server mengeluarkan `EADDRINUSE` tanpa crash, `main.js` menangani/log error. Tidak mengubah instalasi StarUML.

## Stress test (planner)
- Lingkungan: StarUML 6.3.4 Windows, extension terpasang, server `127.0.0.1:58321`; project "Untitled" dengan diagram E2E lama. Tidak restart, tidak ubah AppData/Program Files/kode extension.
- Skrip uji: `/tmp/opencode/stress-w1/{gen,run,verify,finalize}.js` + payload `dfd-context.json`, `dfd-level0.json`, `dfd-level1.json`, `usecase.json`. Model+view tiap diagram dalam satu `OperationBuilder`; tidak memakai `/generate_diagram`.
- Hasil per call `POST /execute_script`:
  | Diagram | HTTP | Durasi | Respons | Elemen dibuat |
  |---|---|---|---|---|
  | DFD Context | 200 | ~371 ms | 280 B | 1 proses + 4 entitas + 8 flow |
  | DFD Level 0 | 200 | 533 ms | 282 B | 7 proses + 4 entitas + 4 store + 28 flow |
  | DFD Level 1 Sirkulasi | 200 | 766 ms | 292 B | 8 proses + 2 entitas + 6 store + 34 flow |
  | Use Case | 200 | 719 ms | 349 B | 4 aktor + 19 use case + 34 asosiasi + 4 include + 4 extend |
  - DFD Context awal dibuat sebelum runner (curl: HTTP 200, 0.371 s, 280 B); rerun terukur 366 ms untuk konfirmasi. Tidak ada timeout 2000 ms; call terberat 766 ms.
- `get_all_diagrams_info`: keempat diagram ada dengan tipe benar — 3× `DFDDiagram`, 1× `UMLUseCaseDiagram`; total project 13 diagram (9 diagram E2E lama tetap).
- `get_diagram_image_by_id`: keempat PNG valid, signature `89504e470d0a1a0a`, IHDR: 2375×1385 (142102 B), 2975×1535 (288147 B), 3050×1535 (335569 B), 3302×1685 (657169 B). Durasi 90–289 ms. PNG memakai alpha transparan (mayoritas piksel alpha 0; konten putih/abu), bukan gambar kosong.
- Undo/redo: `edit:undo` #1 menghapus tepat Use Case (`total 13→12`, DFD tetap); undo #2 menghapus tepat DFD Level 1 (`11`, Context & Level 0 tetap); `edit:redo` 2× memulihkan keduanya (`13`, Use Case `ownedViews` tetap 65). Satu operasi = satu diagram.
- Model Explorer: segera setelah create/open, `$viewContent.is(":animated")` bisa `true` dengan antrean animasi (queue sampai 99; probe kecil queue 2). `scrollTop` sendiri stabil (tidak berubah 5 s pada 1320). `$viewContent.stop(true,true)` membersihkan queue → `animated:false`, queue 0; setelah itu scrollTop tetap (1320 → 2464 saat stop, lalu stabil). Jadi bukan runaway scroll, tetapi antrean animasi tertinggal bila tidak di-settle eksplisit.
- Jumlah elemen terbukti: project `DFDProcess` 16, `DFDExternalEntity` 10, `DFDDataStore` 10, `DFDDataFlow` 70, `UMLActor` 4, `UMLUseCase` 19, `UMLAssociation` 34, `UMLInclude` 4, `UMLExtend` 4; breakdown per diagram: Context 1/4/0/8, Level 0 7/4/4/28, Level 1 8/2/6/34, Use Case views 65 (4 aktor + 19 UC + 34 asosiasi + 4 include + 4 extend).
- Temuan/bug:
  - PNG diagram transparan: latar alpha 0 sehingga tampak hitam di viewer tanpa komposit; bukan crop/kosong, tetapi kurang ramah untuk lampiran.
  - Antrean animasi Model Explorer tertinggal (`:animated true`) sampai `stop(true,true)` dipanggil; E2E assertion `=== false` bisa gagal tak lama setelah create bila tidak settle.
  - Use Case: aktor/use case/relasi disimpan di project (`ownedElements` diagram 0), view di diagram; undo/redo tetap konsisten.
  - Tidak ada error HTTP 500, elemen hilang, atau gambar crop. Satu probe diagram dan satu duplikat Context dihapus kembali via builder; 4 diagram deliverable tetap ada.
- Status: **PASS** DFD Context, **PASS** DFD Level 0, **PASS** DFD Level 1, **PASS** Use Case; catatan di atas untuk PNG transparan dan antrean explorer.

## Fix pasca-stress (planner)
- `extension/lib/endpoints.js`: `getImageData(..., 'image/png')` sekarang dilewatkan `flattenOnWhite()` — decode via `Image`/`canvas`, isi latar putih, `drawImage`, return base64 PNG komposit. `try/catch` mengembalikan base64 asli bila DOM/canvas tidak tersedia (mis. unit test Node). Helper diekspor untuk test.
- `extension/lib/script-runner.js`: timeout `2000 → 5000` ms; `finally` memanggil `settleExplorer(app)` (`modelExplorer.$viewContent.stop(true, true)`, try/catch, seleksi tidak diubah) supaya antrean animasi tidak tertinggal.
- Test baru `test/server/endpoints.test.mjs`: fallback tanpa DOM, settle dipanggil `(true, true)` tanpa mengubah seleksi, dan explorer hilang/melempar tidak menggagalkan script.
- `npm test`: 27/27 pass (9 server + 15 mermaid + 3 endpoint/script). Tidak menyentuh `build.js`/mermaid, tidak sync AppData, tidak restart StarUML, tidak commit/push.

## Critique (fase plan)
- **Arsitektur/lifecycle:** Arah benar: v6.3 loader memanggil extension `main.js` pada renderer; Node `require`, `app`, `type` tersedia. Main process memuat metamodel/elements/rules, bukan entry point extension user. Namun setiap jendela renderer memuat extension dan berpotensi bind port sama; uji dua jendela, tangani `EADDRINUSE` dengan jelas (log/status health), jangan biarkan kegagalan init terjadi diam-diam. Extension/config baru hanya dimuat saat startup; perlu restart untuk menerapkannya. Definisikan cleanup `server.close()` khi renderer unload/quit, tránh socket treo và lỗi restart. `runOnStart` cần đọc preference trước khi listen; đăng ký preference diễn ra trước `init()`.
- **Xuất ảnh:** Ưu tiên `require(path.join(app.getAppPath(), 'src/engine/diagram-export.js'))` ngay trong renderer. `getImageData(diagram, 'image/png')` trả base64 thuần; module cần `document`, `window`, canvas nên không chạy được ở main process. Đây là API nội bộ v6.3, cần smoke test trên bản cài thực tế; fallback nên chỉ thêm nếu require hỏng. Không copy mã hoặc export file temp trước: tăng bảo trì, I/O và cleanup mà chưa có bằng chứng cần thiết.
- **Preferences:** v6.3 yêu cầu object `{id, name, schema}`. Mỗi key trong `schema` phải có `text`, `type`, `default` (trừ `section`); `number` được preference dialog hỗ trợ. Dùng key đầy đủ như `apiServer.runOnStart`, `apiServer.port`, kiểu `check`/`number`, default tương ứng `true`/`58321`. Phần `schema` mô tả UI/default; đọc runtime qua `app.preferences.get(key)` và validate port, vì preference có thể bị sửa/lưu sai.
- **Chọn diagram:** `select('@Diagram')` là đúng: selector dùng `instanceof type.Diagram`; UML, ERD, FCFlowchartDiagram, MMMindmapDiagram và DFDDiagram đều kế thừa lớp này. Không cần fallback `repository.all()` (không thấy API đó); nếu muốn API trực tiếp có thể `getInstancesOf('Diagram')`. `getCurrentDiagram()` có thể trả `null`; serialize `type` từ constructor và ID `_id`.
- **`execute_script`/`vm`:** `node:vm` không phải ranh giới bảo mật; script có `app`/`type` là quyền truy cập đầy đủ vào model, còn endpoint không có auth. Bind loopback và chặn `Origin` không ngăn process cục bộ gọi API. Chỉ chạy trong môi trường tin cậy, ghi rõ giới hạn; không quảng bá vm như sandbox an toàn. Timeout `runInContext` chủ yếu giới hạn JS đồng bộ; không bảo đảm chặn công việc async/side effect đã khởi chạy. Persistent context giữ global và trạng thái giữa lần gọi; cân nhắc reset console mỗi lần, giữ globals có chủ đích. Hành vi không trùng QuickJS: Node/V8, intrinsics, Promise, lỗi/stack và inspect khác; không hỗ trợ top-level await nếu dùng `runInContext` đồng bộ. Chốt format: string được quote (`JSON.stringify`), `undefined`, null/object, circular values, lỗi/stack; `console` cần serialize nhiều đối số nhất quán và trả đúng `level/message`. `util.inspect` là gần đúng, không phải giao thức ổn định.
- **Edge/missing:** Chỉ route method/path chính xác; xử lý query string có chủ đích; kiểm tra POST, JSON MIME có thể kèm `charset`, body rỗng/JSON lỗi/body quá giới hạn, response 404/400/500 envelope và request đóng giữa chừng. Validate `diagramId`, 404 khi không tồn tại, không có project/current diagram, lỗi canvas/kích thước cực lớn, CORS/Origin và port đã dùng. Test unit với mock không xác nhận extension được loader nhận, preferences thực sự đọc, export PNG hợp lệ hay selector từng nhóm diagram.
- **Thứ tự đề xuất:** 1) xác nhận extension user load + `package.json`/preferences trong StarUML 6.3.1; 2) start/stop server, restart, port conflict và nhiều cửa sổ; 3) endpoint metadata/current diagram + selector và null cases; 4) export PNG qua module asar, decode PNG; 5) script result/console/error/timeout/persistent state; 6) unit test routing/validation/envelope rồi E2E cURL và MCP. Trước khi chốt, xác minh cleanup event phù hợp renderer v6.3 và test trên Windows path thật.
## F5 hotfix — `get_diagram_image_by_id` hang (worker 1)
- Root cause: `flattenOnWhite()` used `await img.decode()` in the renderer; Chromium defers image decode while the StarUML window is occluded/minimized, so the promise never settled and the request hung until the client timeout.
- `extension/lib/png-flatten.js` (new): synchronous, DOM-free PNG flattener using Node `zlib`. Parses IHDR/IDAT/IEND, `inflateSync`, unfilters scanlines (filters 0–4), composites alpha on white with rounding, re-encodes 8-bit color type 2 (filter 0 rows, `deflateSync`, CRC32). Only RGBA8 non-interlaced input is converted; color types 0/2/3, 16-bit, interlaced, truncated/corrupt or non-PNG input is returned unchanged. Exports `flattenPngOnWhite(buffer|base64)` and `crc32`.
- `extension/lib/endpoints.js`: old `flattenOnWhite` removed (single implementation); `/get_diagram_image_by_id` now returns `flattenPngOnWhite(getImageData(...))`; export renamed to `flattenPngOnWhite`.
- `src/utils.ts`: `AbortSignal.timeout(120000)` on `post()` and `/request_api_token`; timeouts surface as `StarUML did not respond within 120s (<slug>)` instead of hanging; 401 retry unchanged.
- `scripts/e2e.mjs`: picks the newly created diagram by ID diff (with a short settle poll) instead of assuming `.at(-1)`, checks undo/redo by diagram count, one retry on a dropped socket, layout check runs before undo. Needed because a long-running StarUML session accumulates diagrams and generation can settle a tick after the response.
- Tests: `test/server/png-flatten.test.mjs` (7 tests: RGBA→RGB composite incl. alpha 0/128/255, filters 1–4, unchanged for color types 0/2/3, 16-bit, interlaced, corrupt/truncated, deterministic, 800×600 < 1 s). `test/server/endpoints.test.mjs` updated to the new export. `npm test`: 52/52 server+mermaid, 9/9 CLI, 0 fail. `npm run build`: clean.
- E2E (`npm run e2e`, window not focused): run 1 6896 ms, run 2 7788 ms, both `all checks passed` (`get_diagram_image_by_id` ~20 ms per diagram; PNGs reported `ct=2 minAlpha=255`). Earlier flaky runs were e2e bookkeeping (stale `.at(-1)`), not image latency.
- Not done here: no AppData sync, no StarUML restart, no git commit/push.

## F10a — Task 1: update-notice engine (worker 1)
- Files (scope only): `src/update-check.ts` (new), `test/cli/update-check.test.mjs` (new).
- Interfaces implemented: `DEFAULT_UPDATE_URL`, `isUpdateCheckEnabled(env, disabledByFlag?)`, `parseLatestTag(location)` (v-prefix wajib, else null), `compareVersions(a,b)`, `updateNotice(current,latest)` (teks beku), `cliUpdateLines(current,latest)` (teks beku), `checkForUpdate({current,url?,fetchImpl?,timeoutMs?})` (tidak pernah throw, 1500 ms default, single-flight cache), `_resetUpdateCache()`.
- Tests: 21/21 pass (`node --import tsx --test test/cli/update-check.test.mjs`): parseLatestTag, compareVersions, isUpdateCheckEnabled, checkForUpdate (302 newer/equal/older/prerelease, 200 no-Location, 200 with-Location proxy, 404, 500, fetch rejection, redirect+signal assert, timeout-hang <500 ms, single-flight race, cache after settle, no-v tag), notice text exact.
- Verification: `npm run build` clean; `git checkout -- build/` applied so diff stays in scope.
- Deviasi dari rencana awal: ditambah param `timeoutMs` (default 1500) agar test timeout cepat; IIFE dibungkus try/catch internal sehingga janji yang dikembalikan tidak pernah tolak.
- No git commit/push.

## F6.1 — execute_script isolated/timeout
- status: implemented; tests pass; no live StarUML verification.
- `extension/lib/script-runner.js`: default context remains persistent; `isolated:true` uses a fresh `vm.runInNewContext`; per-call closure console capture; timeout invalid→5000, finite clamped `[100, 30000]`; `settleExplorer` remains best-effort in `finally`.
- `extension/lib/endpoints.js`: forwards `isolated`/`timeoutMs`; rejects non-boolean `isolated` and non-number `timeoutMs` with HTTP 400.
- `test/server/script-runner.test.mjs`: 7 tests cover persistence/redeclare, isolated global non-leak, sync timeout/output/follow-up call, timeout normalization bounds/invalid, reentrant console isolation, settle behavior, endpoint forwarding/validation.
- Verification: `node --test test/server/script-runner.test.mjs` — 7/7; `node --test test/server/*.test.mjs test/mermaid/*.test.mjs` — 59/59; `git diff --check` clean. No commit/push.

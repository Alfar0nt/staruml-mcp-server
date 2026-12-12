# Audit MCP StarUML (fork) — Bug, Hasil Uji, & Usulan Fix

Status: **terverifikasi** lewat reproduksi langsung pada instance StarUML.
Tanggal: 2026-12-08.

> Untuk kompatibilitas **StarUML v5** (uji komunitas, best-effort), lihat
> [docs/staruml5-compat.md](docs/staruml5-compat.md). Laporan awal PR #1 sudah
> diverifikasi ulang; beberapa klaimnya berasal dari sintaks Mermaid yang tidak valid.

## Lingkungan

- **StarUML 6.3.1** (versi di mesin ini). Plugin MCP fork ini hanya mendukung 6.3.1.
- Upstream/fork resmi (yang jadi basis) menargetkan StarUML v7/v8 → sebagian temuan mungkin sudah beda di upstream (lihat "Catatan upstream").
- Klien: OpenCode (Code Mode). Pemanggilan: `tools.staruml.execute_script({code})` + tool native.
- Metode: buka project `Untitled` (1 diagram `Main`) di instance MCP, jalankan skrip uji terisolasi, ukur waktu, cek efek samping di filesystem. Semua artefak uji dibersihkan.
- Jumlah uji: ±25 panggilan `execute_script`/tool native.

## Severity & status

| # | Severity | Status | Ringkasan |
|---|---|---|---|
| S-1 | Critical | **Di-skip** (bukan requirement) | Tidak ada export PDF headless yang aman |
| S-2 | High | **Diperbaiki** (opsi `isolated`) | `execute_script` konteks persisten → `let`/`const` bentrok antar-panggilan |
| S-3 | High | Native StarUML | `createModelAndView` gagal senyap (`null`/`undefined`, tanpa throw) |
| S-4 | High | Native StarUML | Export PNG **gagal senyap** bila direktori output tak ada (`project:export-diagram-to-png`) |
| S-5 | Medium | **DIBATALKAN** (non-bug) | `get_diagram_image_by_id`: `null` = artefak render klien, bukan endpoint |
| S-6 | Medium | Native StarUML | Path relatif → resolve ke folder instalasi (`EPERM`) |
| S-7 | Medium | Native StarUML | View/getter kosong sebelum serialisasi (`getViewsOf` → `[]`) |
| S-8 | Medium | Native StarUML | `@UMLDiagramView` selalu `0` walau view ada |
| S-9 | — | **DIBATALKAN** | `factory.modelFn` ternyata terisi (89 entri) — bukan bug |
| S-10 | Low | Native StarUML | Nama properti view tidak konsisten + `getViewsOf` tanpa filter tipe |
| S-11 | Low | **Diperbaiki** (`timeoutMs`) | Timeout `execute_script` keras 5000 ms |
| S-12 | Low | Native StarUML | `createDiagram` mengabaikan `"model-init".name` |
| S-13 | Low | Native StarUML | `engine.deleteElements` validasi argumen lemah |
| S-14 | Medium | **Dimigrasi** | Intermiten: `StarUML did not respond within 120s (/request_api_token)` |
| S-15 | Low | Native StarUML | Selektor multi-tipe `"@A,@B"` tidak didukung (balik `0`) |

Positif (jangan diubah): panggilan **paralel** `execute_script` berjalan benar; path **forward-slash** diterima; pesan timeout & "(Diagram not found)" jelas.

> **Native StarUML** = perilaku `app.*` milik StarUML, **bukan** kode extension fork. Tidak dipatch di repo; didokumentasikan sebagai caveat di `README.md` §v6.3 limitations.

### Resolusi fork v6.3 (F6, 2026-12-08)
- **S-2**: `execute_script` tetap **persisten** secara default (parity Script Console v8), ditambah opsi `isolated: true` (context vm baru per panggilan, `let`/`const` boleh dideklarasi ulang). Console capture kini per-call (closure), jadi output panggilan paralel tidak tercampur.
- **S-11**: `timeoutMs` opsional (100–30000, default 5000) + clamp; zod menolak nilai di luar range, extension clamp sebagai defense untuk `curl`.
- **S-1**: tidak diimplementasikan (bukan requirement). `cli:pdf` yang memanggil `ipcRenderer.send("quit")` tetap tidak dipakai.
- **S-5**: dibatalkan. Probe langsung: `get_diagram_image_by_id` valid mengembalikan content block `image/png` (PNG opaque putih). `null` yang terlihat di Code Mode adalah artefak rendering klien, bukan respons endpoint.
- **S-14**: akar masalah = **renderer StarUML stall** (startup/modal/GC), bukan handshake token (`/request_api_token` v6.3 membalas 404 instan). Mitigasi klien: preflight `GET /` (1.5 s) + retry hanya error koneksi + pesan actionable; worst-case turun dari 120 s ke ~1.5–3 s. Bukti deterministik ada di `test/cli/utils.test.mjs` (T4/T5).
- **Native (S-3,4,6,7,8,10,12,13,15)**: didokumentasikan, tidak dikode.
- Verifikasi (live 2026-12-08, extension terpasang + restart): `npm test` 80/80, `npm run build` hijau, `npm run e2e` all checks passed (7 jenis), `npm run mcp:smoke` 7/7, live `isolated:true` redeclare `const` OK, `timeoutMs:7000` busy 6 s OK, `isolated:"true"` → HTTP 400; diagram uji dibersihkan.

---

## S-1 (Critical) — Export PDF headless tidak aman

> **Status fork:** **Di-skip** — bukan requirement. Tidak ada endpoint PDF; `cli:pdf` (yang memanggil `ipcRenderer.send("quit")`) tetap tidak dipakai. Didokumentasikan sebagai tidak didukung.

**Bukti**
```js
typeof DiagramExport  // "undefined"
typeof require, process, module, window, exports, define  // semua "undefined"
```
- Jalur PDF yang ada:
  - `cli:pdf` → di dalamnya `DiagramExport.exportToPDF(...)` lalu `setTimeout(() => ipcRenderer.send("quit"), 500)` → **mematikan StarUML**.
  - `project:print-to-pdf` → `PrintDialog.showDialog()` (modal).
- `app` tak mengekspos metode `pdf/export/print`. `DiagramExport` tak bisa diakses dari scope skrip.

**Dampak**: MCP tak bisa export PDF UML tanpa mematikan sesi.

**Usulan fix**
1. Tool MCP `export_diagram_to_pdf` (atau `app.project.exportDiagramToPDF`) yang memanggil `DiagramExport.exportToPDF` di scope benar.
2. Pisahkan `cli:pdf` dari `ipcRenderer.send("quit")` (opsi `detach`/`keepAlive`).
3. Ekspos `DiagramExport` sebagai global yang dapat dipakai `execute_script`.

---

## S-2 (High) — `execute_script` memakai konteks vm persisten

> **Status fork:** **Diperbaiki** — default tetap persisten (parity Script Console v8); `isolated: true` memberi context baru per panggilan (redeclare `let`/`const`). Console capture per-call.

**Repro**
```js
await es('var v="a"; v;');   // ok
await es('var v="b"; v;');   // ok (var boleh redeclare)
await es('const k="x"; k;'); // ok (pertama)
await es('const k="y"; k;'); // SyntaxError
```
**Aktual**
```
SyntaxError: Identifier 'k' has already been declared
    at evalmachine.<anonymous>:1:1
    at Script.runInContext (node:vm:134:12)
```
**Harapan**: tiap `execute_script` terisolasi.

**Dampak**: `const`/`let` bocor antar-panggilan; skrip berikutnya acak-acakan gagal. Wajib IIFE.

**Fix**: `vm.runInNewContext` per panggilan (default), atau opsi `isolated:true`; jika persistensi disengaja, paksa deklarasi global eksplisit (`globalThis.*`) dan jangan bawa `let/const`.

---

## S-3 (High) — `createModelAndView` gagal senyap

**Repro A — id salah**
```js
app.factory.createModelAndView({id:"UMLFinalNode", parent:A, diagram:D, x1:10,y1:10,x2:40,y2:40, "model-init":{}})
// -> null   (tanpa throw)
```
(id yang benar: `UMLActivityFinalNode`)

**Repro B — `UMLControlFlow` tanpa `parent`**
```js
app.factory.createModelAndView({id:"UMLControlFlow", diagram:D, tailModel:m, headModel:m, tailView:v, headView:v})
// -> undefined   (tanpa throw)
```

**Bukti konsistensi**: dengan id valid + `parent` → mengembalikan objek view (`type=UMLControlNodeView`).

**Harapan**: throw error deskriptif (mis. `Invalid factory id: UMLFinalNode`) atau `{error}`. Bandingkan: koneksi `UMLAssociation` sudah memberi pesan baik (`Invalid connection (UMLAssociation)`).

**Tambahan**: opsi `"model-init"` (dipakai `createModelAndView` untuk node) vs `modelInitializer` (dibutuhkan `UMLControlFlow`) tidak konsisten.

---

## S-4 (High, revisi) — Export PNG gagal senyap bila direktori output tidak ada

**Repro**
```js
// dir "C:/.../__nodir_audit__" TIDAK ada
app.commands.commands["project:export-diagram-to-png"](diagram, "C:/.../__nodir_audit__/x.png");
// -> tidak melempar error, tidak membuat direktori, tidak ada file
```
Uji kontrol: export ke direktori yang **ada** → file tercipta (508 B untuk diagram kosong). Jadi **bukan** `openDiagram`. (Observasi lama "butuh `openDiagram`" **dicabut**.)

Kontras: `cli:pdf` memakai `fs.ensureFileSync(output)` sehingga membuat direktori — tetapi `project:export-diagram-to-png` tidak.

**Fix**: `fs.ensureDirSync(path.dirname(out))`, atau lempar error jelas bila direktori tak ada/tak bisa ditulis.

---

## S-5 (Medium) — `get_diagram_image_by_id`: sukses = `null`

> **Status fork:** **Dibatalkan (non-bug)** — probe ulang mengembalikan content block `image/png` (PNG opaque putih). `null` yang tampak di Code Mode adalah artefak rendering klien, bukan respons endpoint.

**Bukti**
```
diagramId salah        -> Error: Failed to get diagram image by id: Failed to execute command(/get_diagram_image_by_id)
                          with args: {"diagramId":"NOT_A_REAL_ID"} (Diagram not found)
diagramId valid        -> null   (gambar tersedia; kembalian null)
```
**Masalah**: `null` = sukses tidak intuitif; tak ada metadata (mime/dimensi).

**Fix**: kembalikan `{ok:true, mime, width, height, base64|path}`; `null`/error hanya untuk gagal. Sufiks `(Diagram not found)` sudah bagus — pertahankan.

---

## S-6 (Medium, revisi) — Penanganan path

**Bukti**
```
app.project.save("C:/Users/maman/Documents/adsi/_audit_save.mdj")  -> ok        (forward-slash DITERIMA)
app.project.save("_audit_rel.mdj")  -> Error: EPERM: operation not permitted, open 'C:\Program Files\StarUML\_audit_rel.m...'
```
- Path forward-slash **berhasil** (koreksi: tidak harus backslash).
- Path **relatif** resolve ke direktori instalasi (`C:\Program Files\StarUML\`) → `EPERM` membingungkan.
- `save` tampaknya wajib argumen path (belum ada "simpan dokumen aktif"); *tidak diuji* tanpa argumen (berisiko membuka dialog).

**Fix**: resolve path relatif ke direktori dokumen (bukan instalasi); sediakan `app.project.save()` tanpa argumen (simpan ke path aktif); kembalikan path final.

---

## S-7 (Medium) — View/getter kosong sebelum serialisasi

-**Bukti**: setelah `createModelAndView` membuat node (view ada, mis. `UMLControlNodeView`), `app.repository.getViewsOf(model)` mengembalikan `[]` saat menghimpun view untuk `deleteElements`. Getter `cls.attributes`/`ownedElements` untuk elemen baru juga sering kosong sampai siklus serialize.

**Fix**: materialisasi model/view secara sinkron saat create, atau dokumenkan kewajiban `app.project.save()` sebelum membaca.

---

## S-8 (Medium) — `@UMLDiagramView` selalu `0`

**Bukti**: setelah membuat diagram + node, `app.repository.select("@UMLDiagramView").length === 0`, sementara tipe spesifik (`@UMLActionView`, `@UMLControlNodeView`, dst.) terisi di project berisi.

**Fix**: dukung selektor supertype, atau sediakan `app.repository.getViewsOf(diagram)` yang andal.

---

## S-9 — DIBATALKAN

`Object.keys(app.factory.modelFn).length === 89` (terisi). Kesalahan awal berasal dari filter `/Final|Initial/` yang memang tak ada di `modelFn` (node kontrol memang hanya ada di `modelAndViewFn`, wajar). **Bukan bug.**

---

## S-10 (Low) — Nama properti view & filter `getViewsOf`

- View class diagram memakai `left/top/width/height`; node aktivitas dibuat dengan `x1/y1/x2/y2`.
- `app.repository.getViewsOf(model)` mengembalikan **semua** tipe view → harus difilter `instanceof type.UMLClassView` / cek `_type`.

**Fix**: properti akses seragam (`x/y/width/height`) atau dokumentasi per tipe; tambah `getViewsOf(model, typeFilter)`.

---

## S-11 (Low) — Timeout keras 5000 ms

> **Status fork:** **Diperbaiki** — `timeoutMs` opsional (100–30000, default 5000) + clamp; zod menolak nilai di luar range, extension clamp untuk `curl`.

**Bukti**
```
busy 3000 ms -> ok  (3012 ms)
busy 6000 ms -> Error: Script execution timed out after 5000ms
                at Script.runInContext (node:vm:134:12)
```
**Fix**: naikkan default (20–30 s) atau param `timeoutMs` per panggilan. Pesan errornya sudah jelas — pertahankan.

---

## S-12 (Low) — `createDiagram` mengabaikan `"model-init".name`

**Bukti**
```js
var dg = app.factory.createDiagram({id:"UMLActivityDiagram", parent:act, "model-init":{name:"AuditDiag"}});
// dg.name === "ActivityDiagram1"   (bukan "AuditDiag")
```
Butuh `app.engine.setProperty(dg,"name","AuditDiag")` sesudahnya.

**Fix**: terapkan `model-init`/`view-init` saat `createDiagram` (atau sediakan opsi `name`).

---

## S-13 (Low) — `engine.deleteElements` validasi argumen lemah

**Repro (argumen salah)**: `app.engine.deleteElements([idA,idB], true)` → `TypeError: views.push is not a function`.

**Kontrak benar**: `deleteElements(models, views)` — **dua array**. Dengan `(models, views)` benar, delete berhasil.

**Fix**: validasi tipe + pesan jelas (mis. "views must be an array"); `console.error` saat parameter hilang tidak cukup (tak terlihat oleh klien MCP).

---

## S-14 (Medium, teramati) — Intermiten `StarUML did not respond within 120s (/request_api_token)`

> **Status fork:** **Dimigrasi.** Akar masalah = renderer StarUML stall (startup/modal/GC), bukan handshake token (`/request_api_token` v6.3 membalas 404 instan). Klien kini: preflight `GET /` (1.5 s), retry hanya error koneksi, timeout terpisah, pesan actionable. Worst-case 120 s → ~1.5–3 s. Bukti deterministik T4/T5 di `test/cli/utils.test.mjs`.

**Bukti**: dua panggilan `execute_script` berturut-turut (saat "cold") gagal:
```
Failed to execute script: StarUML did not respond within 120s (/request_api_token)
```
Panggilan berikutnya normal (9–12 ms). Tidak selalu reproducible.

**Dugaan**: handshake `request_api_token` ke StarUML (startup/IDLE) belum siap, lalu request menunggu penuh 120 s.

**Fix**: retry/backoff pada `request_api_token`; timeout handshake lebih pendek + pesan actionable; `health-check` sebelum request pertama.

---

## S-15 (Low, teramati) — Selektor multi-tipe

`app.repository.select("@UMLActivity,@UMLDiagram")` mengembalikan `0`. Gunakan satu tipe per panggilan.

**Fix**: dukung daftar koma, atau dokumenkan sebagai tidak didukung.

---

## Catatan upstream (v7/v8)

Plugin ini di mesin = StarUML **6.3.1**. Fork resmi menargetkan v7/v8, jadi saat menulis fix:
- Jangan asumsikan API `app.*` sama antar versi; tambahkan guard versi.
- Beberapa temuan (isolasi vm, timeout, export PDF) berkemungkinan sudah berbeda di upstream — cek dulu sebelum menambal, agar tak konflik saat rebase.

## Server MCP lain (di luar cakupan audit ini)

- **pdfcraft**: `doc_open` dibatasi direktori root (`... is outside the allowed directory \?\C:\Users\maman`). Konfigurasi, bukan bug.
- **figcraft**: argumen pengenal perintah pada `run_command` bernama `command` (katalog menyebut `id`) → mudah salah; `file.export` satu page penuh (`width 1600`) gagal `render failed (empty or too large)`, per-frame berhasil.

## Sisa pertanyaan (terjawab)

1. Lokasi repo MCP StarUML → **repo ini** (fork `Alfar0nt/staruml-mcp-server`); laporan ini tinggal di root repo.
2. Patch contoh → **sudah diimplementasikan** di F6 (`.ai/IMPLEMENTATION-PLAN.md`): opsi `isolated`/`timeoutMs`, mitigasi S-14. PDF sengaja di-skip. Belum ada commit/push.

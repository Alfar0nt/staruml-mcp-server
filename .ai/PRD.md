# PRD — StarUML MCP Server untuk StarUML v6.3

## Latar
Repo ini = StarUML MCP Server resmi (v0.3.0). Server MCP (stdio) meneruskan tiap tool call ke HTTP API StarUML di `127.0.0.1:58321`. Endpoint HTTP itu hanya ada di StarUML v7/v8 (sebagai extension/built-in). Mesin user terpasang **StarUML 6.3.1** yang **tidak** punya API server itu, sehingga MCP server tidak bisa dipakai.

## Tujuan
Membuat MCP server resmi ini **berfungsi penuh pada StarUML 6.3.1** yang terpasang, tanpa mengubah instalasi StarUML dan tanpa mengubah perilaku terhadap v7/v8.

## Bentuk Deliverable
1. **Extension StarUML v6.3 "API Server"** di repo ini (`extension/`), dipasang ke `%APPDATA%\StarUML\extensions\user\staruml-api-server\`. Mengimplementasikan endpoint HTTP yang setara v7/v8.
2. Penyesuaian MCP server (`src/*`) bila perlu agar kompatibel dengan v6.3 (tanpa merusak v7/v8).
3. Dokumentasi cara pasang + verifikasi E2E nyata di StarUML 6.3.1 Windows.
4. Test harness (Node) untuk endpoint & parser.

## Non-Goals
- Tidak memodifikasi `C:\Program Files\StarUML` (instalasi asli tetap utuh).
- Tidak mem-*bundle ulang* StarUML.
- Tidak menambah tool MCP baru di luar 5 tool yang sudah ada.
- Tidak `git commit` / `git push` tanpa instruksi user.

## Tool Parity yang Diharapkan (5/5)
| Tool MCP | Endpoint | Catatan v6.3 |
|---|---|---|
| `generate_diagram` | `POST /generate_diagram` | Mermaid → model. Mayoritas kerja: parser 7 jenis diagram. |
| `get_all_diagrams_info` | `POST /get_all_diagrams_info` | `app.repository.select("@Diagram")` |
| `get_current_diagram_info` | `POST /get_current_diagram_info` | `app.diagrams.getCurrentDiagram()` |
| `get_diagram_image_by_id` | `POST /get_diagram_image_by_id` | `DiagramExport.getImageData(diagram,"image/png")` (base64) |
| `execute_script` | `POST /execute_script` | Tanpa QuickJS; pakai Node `vm` context persisten + globals `app`,`type`,`console`. |

## Kriteria Sukses (tingkat produk)
- Klien MCP (mis. MCP Inspector / Claude Desktop) memakai MCP server ini terhadap StarUML 6.3.1, dan **kelima** tool berhasil dijalankan E2E pada project uji nyata.
- `generate_diagram` menghasilkan diagram valid untuk minimal: `classDiagram`, `flowchart`, `erDiagram`, `sequenceDiagram`, `stateDiagram`, `mindmap`, `requirementDiagram`.
- `execute_script` mengembalikan `result`, `error`, dan `output` console sesuai kontrak MCP.
- Tidak ada regresi untuk v7/v8 (kode MCP lama tetap jalan).

## User & Konteks
Single user (pemilik laptop), Windows 11 + WSL Debian. Planner di sesi OpenCode `wN:p1`; 2 worker idle di panel `wN:p2`, `wN:p3`.

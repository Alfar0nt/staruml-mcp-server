# APP-FLOW — Alur Runtime & Verifikasi

## A. Alur pemakaian (target)
```
MCP client (Claude Desktop / Inspector)
  │ stdio (JSON-RPC)
  ▼
staruml-mcp-server (Node, WSL/Windows)
  │ HTTP POST 127.0.0.1:58321
  ▼
StarUML 6.3.1 (Electron renderer)
  └─ extension "staruml-api-server" (main.js → lib/server.js)
       ├─ /request_api_token      → 404 (no auth)
       ├─ /generate_diagram       → lib/mermaid/*
       ├─ /get_all_diagrams_info  → app.repository.select('@Diagram')
       ├─ /get_current_diagram_info → app.diagrams.getCurrentDiagram()
       ├─ /get_diagram_image_by_id → DiagramExport.getImageData()
       └─ /execute_script         → node:vm persistent context
```
Prasyarat: StarUML jalan + project terbuka + extension terpasang + port sama dengan `--api-port`.

## B. Alur instalasi extension
1. Build/copy `extension/` → `%APPDATA%\StarUML\extensions\user\staruml-api-server\`.
2. Restart StarUML.
3. Cek log/health: `curl http://127.0.0.1:58321/` → `Hello from StarUML API Server!`.
4. Buka project uji (atau `File > New`) → jalankan tool.

## C. Alur verifikasi E2E (DoD)
```
1. Start StarUML 6.3.1 (Windows, project uji terbuka).
2. curl health  → 200 "Hello..."
3. curl /get_all_diagrams_info → {"success":true,"data":[...]}
4. curl /generate_diagram (classDiagram) → success; diagram muncul di StarUML.
5. curl /get_current_diagram_info → data diagram tsb.
6. curl /get_diagram_image_by_id → base64 PNG; decode → file .png valid.
7. curl /execute_script {"code":"app.repository.select('@UMLClass').length"} → result angka.
8. MCP Inspector: hubungkan ke build/index.js, panggil kelima tool (bukan cURL) → sukses.
9. Regresi: `npm run build` tetap sukses.
```

## D. Alur debugging
- Log extension: StarUML `Debug > Show DevTools` (console renderer) → `[api-server] ...`.
- Port bentrok → `netstat -ano | findstr 58321`.
- 404 di `/request_api_token` = **normal** (menandakan no-auth).
- ECONNREFUSED → StarUML tidak jalan / extension gagal load / port beda.
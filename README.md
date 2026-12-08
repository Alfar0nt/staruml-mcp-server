# StarUML MCP Server

[StarUML](https://staruml.io) is a sophisticated modeler for agile and concise modeling. **StarUML MCP Server** is a [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI assistants such as Claude work with StarUML: create diagrams from prompts, read the diagrams in the current project, see diagram images, and query or modify models with scripts (e.g. generate code from diagrams).

> **Fork.** This repository is a fork of the official
> [StarUML MCP Server](https://github.com/staruml/staruml-mcp-server) by MKLabs Co., Ltd.
> It adds support for **StarUML v6.3**, which has no built-in API server, by shipping a
> StarUML extension that implements the v7/v8 API server endpoints, so the same MCP server
> works on v6.3.
> Fork maintained at <https://github.com/Alfar0nt/staruml-mcp-server>.
> All credit for the original MCP server, tool design, and the v7/v8 API goes to the upstream authors.
> Licensed under MIT; the fork keeps the upstream copyright notice.

## Why This Fork

| | Upstream | This fork |
| --- | --- | --- |
| StarUML v7 / v8 | yes | yes |
| StarUML v6.3 | no (no API server exists) | yes, via the bundled `extension/` API server (6.3.1 tested) |

The `extension/` folder is a StarUML v6.3 extension that runs a local HTTP API on
`127.0.0.1:58321` with the same endpoints the MCP server already calls
(`generate_diagram`, `get_all_diagrams_info`, `get_current_diagram_info`,
`get_diagram_image_by_id`, `execute_script`, plus `check_diagram_layout` and
`get_server_info`). It was built and tested against **StarUML 6.3.1**; other
versions are untested. StarUML v6.3 must be running with a project open, exactly
like v7/v8.

## How It Works

StarUML runs a local API server (`http://127.0.0.1:58321` by default). StarUML MCP Server is a small Node.js program that the AI client runs over stdio, and it translates each MCP tool call to a request to the StarUML API server.

```
AI client (Claude Desktop, Claude Code, ...) ──stdio──▶ StarUML MCP Server ──HTTP──▶ StarUML (API server)
```

StarUML must be running with a project open while you use the tools.

## Requirements

- [StarUML](https://staruml.io/) `v7.0.0` or higher (`v8.1.0` or higher for `execute_script`),
  **or** StarUML `v6.3.1` with this fork's bundled [`extension/`](extension/)
- [Node.js](https://nodejs.org/) `v22` or higher

Use the version of StarUML MCP Server matching your StarUML:

| StarUML | StarUML MCP Server |
| ------- | ------------------ |
| `v8`    | `0.3.x` (latest)   |
| `v7`    | `0.1.0`            |
| `v6.3`  | this fork + `extension/` — built for `6.3.1`, other versions untested (see [Why This Fork](#why-this-fork)) |

## Setup

### Claude Desktop

Add the server to `claude_desktop_config.json` (**Settings > Developer > Edit Config**) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "staruml-mcp-server": {
      "command": "npx",
      "args": ["-y", "staruml-mcp-server"]
    }
  }
}
```

For StarUML `v7`, use `staruml-mcp-server@0.1.0` instead of `staruml-mcp-server`.

### Claude Code

```bash
claude mcp add staruml -- npx -y staruml-mcp-server
```

### OpenCode (v2)

Add a project-local `opencode.jsonc` in the directory that should get the tools
(only that directory connects); put the same `mcp.servers` block in
`~/.config/opencode/opencode.jsonc` to make it global instead:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "staruml": {
        "type": "local",
        "command": [
          "npx",
          "-y",
          "github:Alfar0nt/staruml-mcp-server#v0.3.0",
          "serve",
          "--api-port=58321"
        ],
        "protocol": "legacy"
      }
    }
  }
}
```

- Use `github:Alfar0nt/staruml-mcp-server#main` instead of `#v0.3.0` to track
  the latest commit, or a global install (`npm i -g
  Alfar0nt/staruml-mcp-server#v0.3.0`) plus `"command": ["staruml-mcp-server",
  "serve", "--api-port=58321"]` to avoid re-resolving the git package on start.
- `"protocol": "legacy"` skips the 2026-07-28 protocol probe; this is a classic
  stdio server.
- OpenCode reloads config live — no restart needed. Verify with
  `opencode mcp list` (`✓ staruml connected`) or `/mcps` in the TUI, then call
  the tools as `tools.staruml.*` in Code Mode.
- `--api-port` must match **Preferences > API Server** in StarUML, and StarUML
  must be running with a project open.

**WSL (OpenCode in Debian, StarUML on Windows).** The extension binds the
Windows loopback address only, so WSL must share it: set
`networkingMode=mirrored` under `[wsl2]` in `%USERPROFILE%\.wslconfig`, run
`wsl --shutdown`, and confirm `curl http://127.0.0.1:58321/` answers from
inside WSL. Without mirrored networking the API is unreachable from WSL.

### Other MCP Clients

Any MCP client that supports stdio servers can run the server with the command
`npx -y staruml-mcp-server`, or this fork's pinned release
`npx -y github:Alfar0nt/staruml-mcp-server#v0.3.0 serve`.

### Options

- `--api-port=<port>`: Port of the StarUML API server (default: `58321`). Use it when you change the port in StarUML.

More commands and flags (`doctor`, `install`, `--debug`, `--log-file`, `--staruml-home`, `--help`) are documented in [CLI](#cli) below.

```json
{
  "mcpServers": {
    "staruml-mcp-server": {
      "command": "npx",
      "args": ["-y", "staruml-mcp-server", "--api-port=60000"]
    }
  }
}
```

## StarUML v6.3 (this fork)

StarUML v6.3 has no built-in API server, so this fork ships one as a StarUML
extension in [`extension/`](extension/). All six tools work on v6.3.

> **Version support.** This fork was built for **StarUML 6.3.1**. Other versions
> have not been tried and are **not guaranteed** to work (`staruml-mcp-server doctor`
> tells you which version it detected). The extension targets StarUML `6.3.x`;
> on `v7`/`v8` use the upstream server instead — those versions have their own API
> server and do not need the extension.

### Install the extension

One line (PowerShell, Windows) — installs the extension into your user
extensions folder, then reports the detected StarUML install directory, version,
extension status and API health:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/scripts/install-windows.ps1 | iex"
```

Or with the packaged CLI (any OS):

```bash
npx -y github:Alfar0nt/staruml-mcp-server install
```

<details>
<summary>Manual install</summary>

1. Copy the `extension/` folder to your StarUML user extensions directory:
   - Windows: `%APPDATA%\StarUML\extensions\user\staruml-api-server\`
   - macOS: `~/Library/Application Support/StarUML/extensions/user/staruml-api-server/`
   - Linux: `~/.config/StarUML/extensions/user/staruml-api-server/`
2. Restart StarUML and open a project.
3. Verify: `curl http://127.0.0.1:58321/` should print
   `Hello from StarUML API Server!`.
</details>

The port and "run on start" are in **Preferences > API Server**. If you change
the port, pass the same value with `--api-port`.

### Check your installation

```bash
npx -y github:Alfar0nt/staruml-mcp-server doctor
```

`doctor` looks for the StarUML installation (`Program Files`, `LocalAppData`,
`/Applications`, `/opt`, or `--staruml-home`), reads the executable version,
locates the user extensions directory, compares the installed extension against
the bundled one (reporting missing/outdated files), and pings the API server:

```
StarUML MCP Server — doctor
----------------------------
OS                : win32 x64
StarUML install   : C:\Program Files\StarUML
StarUML exe ver   : 6.3.4
Extension dir     : C:\Users\you\AppData\Roaming\StarUML\extensions\user\staruml-api-server
Ext. installed    : yes
API health        : OK
  extension ver     : 0.3.0
  StarUML ver       : 6.3.1
  port              : 58321
Verdict           : OK (StarUML 6.3.x) — catatan: hanya 6.3.1 yang diuji (terdeteksi 6.3.4)
```

A version outside `6.3.x` prints `PERINGATAN: versi 8.1.0 — hanya 6.3.1 yang diuji`,
and a stale extension prints `reinstall recommended` (or the missing/different
file counts).

### CLI

`staruml-mcp-server` is both the MCP stdio server and a small CLI. Run
`staruml-mcp-server --help` (or `/help`) to see the full reference; the help text
always states the supported StarUML version so an agent or a shell script can
read the capabilities without guessing.

```
staruml-mcp-server [command] [options]

Commands:
  serve      Start MCP server over stdio (default)
  doctor     Diagnose StarUML installation, extension, and API health
  install    Copy extension to user extensions directory
  help       Show help
  version    Print version

Options:
  --api-port=N         Port of the StarUML API server (default 58321)
  --staruml-home=DIR   Override the detected StarUML installation directory
  --debug              Live-debug log of every API request (stderr + log file)
  --log-file=PATH      Log file (default %TEMP%\staruml-mcp-server.log on Windows,
                       /tmp/staruml-mcp-server.log elsewhere)
```

Running the bare binary (no arguments) is equivalent to `serve`, so existing
MCP client configs keep working.

### Logging and debugging

- Every command logs to **stderr** (never stdout — stdout is reserved for the
  MCP stdio protocol) and appends the same lines to the log file.
- `--debug` (or `STARUML_MCP_DEBUG=1`) logs each request to StarUML with port,
  duration and status, so you can watch a live session in the terminal:

  ```
  2026-12-07T14:17:11.703Z [debug] POST /generate_diagram 127.0.0.1:58321 -> 200 (412 ms)
  ```

- Extension-side errors (`[api-server] ...`) appear in StarUML's
  **Debug > Show DevTools** console, not in the MCP log.
- Live-preview while developing the extension: copy `extension/` into the user
  extensions folder and restart StarUML (`Ctrl+R` in DevTools is not enough —
  the extension loader only runs at startup).

### v6.3 limitations

- `generate_diagram` supports the documented Mermaid diagram types as a
  practical subset, not the full Mermaid grammar. Node limit: 200 per diagram.
  Large graphs are wrapped so the PNG stays within ~5000 px per side.
  Details: [`extension/lib/mermaid/README.md`](extension/lib/mermaid/README.md).
- `execute_script` runs on Node's `vm` module, not QuickJS. It is **not a
  security sandbox**: scripts get the same `app` access as the Script Console.
  Top-level `await`, `require()`, timers, and file access are unavailable.
  - Default context is **persistent** (`let`/`const` collide across calls, like
    the Script Console). Pass `isolated: true` for a fresh context per call.
  - `timeoutMs` (100–30000, default 5000) bounds synchronous execution only.
  - `isolated`/`timeoutMs` are v6.3-extension options; `v7`/`v8` ignore or
    reject them.
- **PDF export is not supported** on v6.3: `DiagramExport` is not reachable from
  scripts and the built-in `cli:pdf` path quits StarUML. Use PNG
  (`get_diagram_image_by_id`) or export from the StarUML UI.
- Native StarUML scripting sharp edges (not fork bugs; documented as workarounds):
  `createModelAndView` can return `null` silently on a bad id or missing
  `parent`; `createDiagram` ignores `"model-init".name` (set `name` afterwards);
  `engine.deleteElements(models, views)` needs two arrays; `app.repository.select()`
  takes one type per call and supertype selectors like `@UMLDiagramView` can
  return `0`; new views may not appear in `getViewsOf()` until the document is
  serialized; view geometry uses different names (`left/top/width/height` vs
  `x1/y1/x2/y2`).
- No API token/authorization on v6.3 (the MCP server treats the missing token
  endpoint as "no auth needed"). The server binds `127.0.0.1` only and rejects
  requests that carry a browser `Origin` header.

### v6.3 troubleshooting

| Symptom | Fix |
| --- | --- |
| `doctor` says `StarUML install: (not found)` | Pass `--staruml-home="C:\Program Files\StarUML"`. |
| `Ext. installed: no` / `outdated` | Run `... install` again, then restart StarUML. |
| `/` does not answer on `58321` | StarUML is not running, no project is open, or the extension failed to load. |
| API health `extension is old (no /get_server_info)` | The installed extension is older than the CLI: reinstall it. |
| Extension not loaded | Open **Debug > Show DevTools**, look for `[api-server]` errors, restart StarUML after copying the folder. |
| Port already in use | Another StarUML window owns `58321`, or another process does: `netstat -ano | findstr 58321`. |
| Diagram not generated / error 400 | Unsupported Mermaid header, or more than 200 nodes. |
| `StarUML API server not reachable ... run doctor` | StarUML not running, extension failed to load, or wrong `--api-port`. |
| `StarUML is not responding within 1500ms ...` | Renderer busy or a modal dialog is open. Close it and retry; this replaces the old 120 s hang. |
| PDF export | Not supported on v6.3. Use `get_diagram_image_by_id` (PNG) or the StarUML UI. |

## StarUML Settings

In StarUML `v8.1.0` or higher, the API server is configured in **Preferences > API Server** (restart StarUML after changing them):

- **Run on Start**: Run the API server when StarUML starts (default: on).
- **Port**: Port number of the API server (default: `58321`). If you change it, pass the same port with `--api-port`.

The API server listens on the loopback address (`127.0.0.1`) only, so it cannot be reached from other machines.

## API Access

With StarUML `v8`, when the MCP server calls StarUML for the first time, StarUML asks you to allow API access for "StarUML MCP Server". Click **Allow** to continue. The access is kept until StarUML is restarted, and StarUML asks again after a restart (the MCP server requests a new access automatically).

StarUML `v7` does not ask for API access.

## Tools

| Tool                       | Description                                                                                                                                                                                                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generate_diagram`         | Generate a diagram from [Mermaid](https://mermaid.js.org) code. Supported diagrams: `classDiagram`, `sequenceDiagram`, `flowchart`, `erDiagram`, `mindmap`, `requirementDiagram`, `stateDiagram`. On this fork's v6.3 extension it also returns the new diagram's `id`, `type` and `name`. |
| `get_all_diagrams_info`    | Get the ID, type, name and description of all diagrams in the project.                                                                                                                                                                                                      |
| `get_current_diagram_info` | Get the ID, type, name and description of the diagram currently open in the editor.                                                                                                                                                                                         |
| `get_diagram_image_by_id`  | Get a PNG image of a diagram by its ID (from `get_all_diagrams_info` or `get_current_diagram_info`), so the AI can see the diagram.                                                                                                                                         |
| `execute_script`           | Execute JavaScript code with the [Scripting API](https://docs.staruml.io/developing-extensions/scripting-api/) in StarUML and get the result of the evaluation and the console outputs (StarUML `v8.1.0` or higher upstream, `v6.3` via this fork's extension). The AI can read models, modify them, and run commands. |
| `check_diagram_layout`     | Check a diagram for overlapping node views (by `diagramId`, or the current diagram). Returns `ok`, the node count, and the overlapping view pairs with their overlap area. v6.3 extension only. |

### `check_diagram_layout`

Diagrams generated by this fork's `generate_diagram` are laid out on a
deterministic grid and are checked for overlap before they are returned, so a
freshly generated diagram is normally clean. Use this tool to verify an existing
or hand-edited diagram:

```jsonc
// check a specific diagram
{ "diagramId": "AAAAAAFF+qBtyKM79qY=" }
// or the current diagram
{}
```

```json
{ "diagramId": "AAAAAAFF+qBtyKM79qY=", "name": "StatechartDiagram1", "type": "UMLStatechartDiagram",
  "nodes": 4, "overlapCount": 2, "ok": false,
  "overlaps": [ { "a": { "name": "Idle1", "type": "UMLState" },
                  "b": { "name": "Final1", "type": "UMLFinalState" }, "area": 180 } ] }
```

Only *node* views are compared: relationship/flow/association edges may cross
nodes, and sequence/requirement frames contain their nodes by design, so both are
ignored by the check. Diagrams created before the layout fixes (or edited by
hand) can still report overlaps — regenerate them to get the improved layout.

### `execute_script`

The code runs in the same environment as the **Script Console** of StarUML (QuickJS on `v7`/`v8`; Node's `vm` module on `v6.3`, see [v6.3 limitations](#v63-limitations)):

- Globals: `app` (`app.repository`, `app.project`, `app.engine`, `app.factory`, `app.commands`, `app.selections`, `app.diagrams`, `app.dialogs`, `app.toast`, `app.preferences`, `app.metamodels`, ...), `type` (element classes such as `type.UMLClass`) and `console`.
- The value of the last expression is returned as text. Console outputs (`console.log`, ...) are returned too.
- Global variables are kept between executions. On `v6.3`, pass `isolated: true` to run each call in a fresh `vm` context so `let`/`const` can be redeclared.
- On `v6.3`, `timeoutMs` (100–30000, default 5000) bounds synchronous execution only. `isolated`/`timeoutMs` are extension options; `v7`/`v8` ignore or reject them.
- Top-level `await`, `require()`, timers, Node.js APIs and file access are not available.
- Not a security sandbox: scripts have the same full `app` access as the Script Console.
- Changes made with `app.engine`, `app.factory` or an `OperationBuilder` can be undone in StarUML (**Edit > Undo**).

For example:

```js
// names of all classes
app.repository.select("@UMLClass").map((c) => c.name);

// add a `createdAt` attribute to all classes
app.repository.select("@UMLClass").forEach((c) => {
  app.factory.createModel({
    id: "UMLAttribute",
    parent: c,
    field: "attributes",
    modelInitializer: (a) => {
      a.name = "createdAt";
      a.type = "Date";
    },
  });
});
```

Since scripts can change your models, review what the AI is going to run when your client asks for approval of the tool call.

## Example Prompts

- _"Create a class diagram for book store in StarUML"_
- _"Create a sequence diagram for OAuth authentication in StarUML"_
- _"Explain the current diagram in StarUML"_
- _"Review the class diagrams in StarUML and suggest improvements"_
- _"Generate SQL DDL from the current ERD diagram in StarUML"_
- _"Generate TypeScript interfaces from the classes in StarUML"_
- _"Add a `createdAt` attribute to all classes in StarUML"_
- _"Find classes without documentation in StarUML"_

## Troubleshooting

- **Connection refused (`ECONNREFUSED`)**: StarUML is not running, or the API server is off or uses another port. Check **Preferences > API Server** in StarUML and the `--api-port` option.
- **401 errors with StarUML `v8`**: An older version of StarUML MCP Server may be cached by npx. Use `staruml-mcp-server@latest` once or clear `~/.npm/_npx`.
- **"User denied API access"**: You clicked **Deny** in the dialog of StarUML. Call the tool again and click **Allow**.
- **`execute_script` fails**: `execute_script` needs StarUML `v8.1.0` or higher upstream; on `v6.3` the bundled extension provides it (reinstall the extension if the endpoint is missing).

## Dev

1. Clone this repository.
2. Install dependencies with `npm install`.
3. Build with `npm run build`.
4. On StarUML `v6.3`, install the extension (`node build/index.js install`) and restart StarUML.
5. Update `claude_desktop_config.json` in Claude Desktop as below.
6. Restart Claude Desktop.

```json
{
  "mcpServers": {
    "staruml-mcp-server": {
      "command": "node",
      "args": ["<full-path-to>/staruml-mcp-server/build/index.js"]
    }
  }
}
```

You can also test the tools with [MCP Inspector](https://github.com/modelcontextprotocol/inspector) by `npm run inspect` (after building).

Checks (StarUML must be running with a project open for the last two):

| Command | What it covers |
| --- | --- |
| `npm test` | 61 unit tests: HTTP routing/envelope, PNG flattening, layout checker, Mermaid parsing/layout, CLI arg parsing and `doctor` formatting |
| `npm run e2e` | 7 Mermaid types end to end against live StarUML: generate, PNG, layout overlap, explorer scroll, one-undo-per-diagram |
| `npm run mcp:smoke` | All 6 MCP tools over a real stdio MCP client |
| `node build/index.js doctor` | StarUML install dir, version, extension state, API health |

<a id="readme-top"></a>

<div align="center">
  <h1 align="center">StarUML MCP Server</h1>
  <p align="center">
    Drive StarUML from AI assistants over the Model Context Protocol.
    <br />
    Create diagrams, read models, export PNGs, and script StarUML — including <b>StarUML v6.3</b>.
  </p>
  <p align="center">
    <img alt="StarUML 6.3.1 | 7 | 8" src="https://img.shields.io/badge/StarUML-6.3.1%20%7C%207%20%7C%208-blue">
    <img alt="Node.js 22 or newer" src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=nodedotjs&logoColor=white">
    <img alt="MCP stdio" src="https://img.shields.io/badge/MCP-stdio-7c3aed">
    <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg">
  </p>
  <p align="center">
    <a href="#getting-started"><strong>Get started</strong></a>
    ·
    <a href="AGENT-INSTALL.md"><strong>AI install guide</strong></a>
    ·
    <a href="MCP-STARUML-AUDIT.md"><strong>Audit notes</strong></a>
    ·
    <a href="docs/staruml5-compat.md"><strong>StarUML v5 report</strong></a>
  </p>
</div>

## About

**StarUML MCP Server** is a local [Model Context Protocol](https://modelcontextprotocol.io) server that connects an AI client (OpenCode, Claude Desktop, Claude Code, ...) to [StarUML](https://staruml.io). It translates MCP tool calls into requests to StarUML's local API on `127.0.0.1:58321`.

```
AI client ──stdio──▶ StarUML MCP Server ──HTTP──▶ StarUML (API server)
```

StarUML must be running with a project open while you use the tools.

### Why this fork

Upstream targets StarUML v7/v8, which ship an API server. **StarUML v6.3 has no API server.** This fork adds one as a bundled StarUML extension, so the same MCP server works on v6.3 (built and tested against **6.3.1** on Windows 11).

| | Upstream | This fork |
| --- | --- | --- |
| StarUML v7 / v8 | yes | yes |
| StarUML v6.3 | no API server | yes, via `extension/` |

Credit for the original MCP server, tool design, and the v7/v8 API goes to the upstream authors ([`staruml/staruml-mcp-server`](https://github.com/staruml/staruml-mcp-server)). See [Acknowledgments](#acknowledgments).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Compatibility

| StarUML | Status |
| --- | --- |
| 6.3.1 | Supported (tested in CI/local runs) |
| 6.3.x (other patch) | Best-effort |
| 5.1.0.0 | Best-effort, community-tested once — may have bugs; [report](docs/staruml5-compat.md) |
| 7 / 8 | Use upstream (no extension needed) |

`doctor` and `install` print a warning when StarUML 5.x is detected. If you hit a bug there, open an [issue](https://github.com/Alfar0nt/staruml-mcp-server/issues) or pull request.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Built with

- [Node.js](https://nodejs.org/) (>= 22) and TypeScript
- [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk)
- A StarUML v6.3 extension (`extension/`) running a tiny `http` server and `vm` script runner

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Getting started

### Prerequisites

- [StarUML](https://staruml.io/) **6.3.1** (with this fork's extension), or **v7/v8** upstream (no extension needed)
- [Node.js](https://nodejs.org/) **>= 22**
- StarUML running with a project open
- On WSL: mirror networking so WSL can reach the Windows loopback (see [WSL](#wsl-opencode-on-debian-staruml-on-windows))

### Install (AI agents)

Paste this into your AI agent:

```text
Install StarUML MCP Server from https://github.com/Alfar0nt/staruml-mcp-server.
Read https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/AGENT-INSTALL.md and follow it.
Ask me before writing any client config or restarting StarUML.
```

The guide detects your OS/StarUML/Node, installs the extension, verifies the API, and proposes the MCP config for your client. It never edits `C:\Program Files\StarUML`.

### Install (Windows one-liner)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/scripts/install-windows.ps1 | iex"
```

### Install (any OS, CLI)

```bash
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 install
```

Then restart StarUML (extension loading happens at startup) and open a project.

<details>
<summary>Manual extension install</summary>

Copy `extension/` to the StarUML user extensions directory as `staruml-api-server`:

- Windows: `%APPDATA%\StarUML\extensions\user\staruml-api-server\`
- macOS: `~/Library/Application Support/StarUML/extensions/user/staruml-api-server/`
- Linux: `~/.config/StarUML/extensions/user/staruml-api-server/`

Restart StarUML and open a project. Verify: `curl http://127.0.0.1:58321/` → `Hello from StarUML API Server!`.
</details>

### Check the installation

```bash
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 doctor
```

`doctor` reports the detected StarUML install/version, user extension directory, missing/different extension files, and API health. A healthy install ends with `Verdict : OK (StarUML 6.3.x)`.

### Updating

Install commands are pinned to a tag on purpose: nothing changes under you.

```bash
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 install
```

Then **restart StarUML** (the extension only reloads at startup) and update the tag in your MCP client config. You do not have to watch for releases:

- `doctor` and `version` print `Update available: v0.5.0 (you have 0.4.3)` when a newer release exists.
- Over MCP, the first successful `generate_diagram` or `check_diagram_layout` call in a session may end with a `[server notice]` block, so your agent can ask whether you want to update.
- JSON results (`get_all_diagrams_info`, ...) and `execute_script` output are never modified.

The check is a single 1.5 s request to `github.com/.../releases/latest` (no GitHub API, no telemetry). It fails silently when offline and can be disabled with `--no-update-check` or `STARUML_MCP_NO_UPDATE_CHECK=1`.

### Connect your MCP client

**OpenCode (v2).** Add this to a project-local `opencode.jsonc` (or `~/.config/opencode/opencode.jsonc` for global):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "staruml": {
        "type": "local",
        "command": ["npx", "-y", "github:Alfar0nt/staruml-mcp-server#v0.4.4", "serve", "--api-port=58321"],
        "protocol": "legacy"
      }
    }
  }
}
```

OpenCode reloads config live. Verify with `opencode mcp list` (or `/mcps`), then call `tools.staruml.*` in Code Mode.

**Claude Desktop.** Edit `claude_desktop_config.json` (**Settings > Developer > Edit Config**) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "staruml": {
      "command": "npx",
      "args": ["-y", "github:Alfar0nt/staruml-mcp-server#v0.4.4", "serve", "--api-port=58321"]
    }
  }
}
```

**Claude Code.**

```bash
claude mcp add staruml -- npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 serve --api-port=58321
```

**Other stdio clients.** Command: `npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 serve --api-port=58321`.

`--api-port` must match **Preferences > API Server** in StarUML (default `58321`).

#### WSL (OpenCode on Debian, StarUML on Windows)

The extension binds the Windows loopback only. In `%USERPROFILE%\.wslconfig`:

```ini
[wsl2]
networkingMode=mirrored
```

Run `wsl --shutdown`, then confirm from WSL: `curl http://127.0.0.1:58321/`.

From WSL, the CLI detects WSL and installs the extension into the **Windows**
user folder (`%APPDATA%`) automatically, because StarUML runs on Windows. Use
`--extension-dir=PATH` to override the destination.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Usage

| Tool | Description |
| --- | --- |
| `generate_diagram` | Generate a diagram from Mermaid: `classDiagram`, `sequenceDiagram`, `flowchart`, `erDiagram`, `mindmap`, `requirementDiagram`, `stateDiagram`. Returns the new diagram's `id`, `type`, `name`. |
| `get_all_diagrams_info` | List every diagram (`id`, `type`, `name`, `description`). |
| `get_current_diagram_info` | Info for the diagram open in the editor. |
| `get_diagram_image_by_id` | PNG image of a diagram (opaque white background). |
| `execute_script` | Run JavaScript against StarUML's scripting API; returns the last expression plus `console` output. |
| `check_diagram_layout` | Detect overlapping node views (`ok`, `nodes`, `overlaps`). |

Example prompts:

- _"Create a class diagram for a bookstore in StarUML."_
- _"Explain the current diagram."_
- _"Generate TypeScript interfaces from the classes."_
- _"Add `createdAt` to every class."_
- _"Generate SQL DDL from the current ERD."_

### `execute_script`

- Globals: `app`, `type`, `console`.
- Persistent context by default (like StarUML's Script Console). Pass `isolated: true` for a fresh `vm` context per call so `let`/`const` can be redeclared.
- `timeoutMs` (100–30000, default 5000) bounds synchronous execution on v6.3.
- Top-level `await`, `require()`, timers, and file access are unavailable. Not a security sandbox.
- Use `app.engine`, `app.factory`, or an `OperationBuilder` so changes are undoable.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## StarUML v6.3 notes

Built and tested against **StarUML 6.3.1**. Other v6.3.x builds are best-effort; v7/v8 should use upstream instead. See [Compatibility](#compatibility) for the full table.

- **StarUML v5** works for the core tools but is best-effort and untested in CI; see [the v5 compatibility report](docs/staruml5-compat.md).
- **PDF export is not supported.** Use PNG (`get_diagram_image_by_id`) or export from the StarUML UI.
- **Native scripting sharp edges** (not fork bugs): `createModelAndView` can return `null` silently on a bad id or missing `parent`; `createDiagram` ignores `"model-init".name`; `engine.deleteElements(models, views)` needs two arrays; `app.repository.select()` takes one type per call and supertype selectors like `@UMLDiagramView` may return `0`; new views may not appear in `getViewsOf()` until serialization.
- **Port / start:** **Preferences > API Server** controls the port and "Run on start".
- **Extension errors:** StarUML **Debug > Show DevTools** console (`[api-server] ...`), not the MCP log.

### Troubleshooting

| Symptom | Fix |
| --- | --- |
| `StarUML API server not reachable ... run doctor` | StarUML is closed, no project is open, the extension failed to load, or the port is wrong. |
| `StarUML is not responding within 1500ms ...` | Renderer busy, a modal dialog is open, or another StarUML instance still holds the port — close every StarUML window and reopen one. |
| `/` does not answer on `58321` | Extension not loaded. Reinstall, restart StarUML, open a project. |
| Port already in use | Another StarUML window owns the port: `netstat -ano \| findstr 58321`. |
| `Ext. installed: no` / `outdated` | Run `... install` again, then restart StarUML. |
| Want no update notice at all | `--no-update-check`, or `STARUML_MCP_NO_UPDATE_CHECK=1`. The check is one 1.5 s request and fails silently offline. |
| Unsupported Mermaid header / HTTP 400 | Unsupported diagram type, more than 200 nodes, or more than 800 total elements (nodes, relationships, members, messages, columns). |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## CLI

`staruml-mcp-server` is both the MCP stdio server and a small CLI.

```text
staruml-mcp-server [command] [options]

Commands:
  serve      Start MCP server over stdio (default)
  doctor     Diagnose StarUML installation, extension, and API health
  install    Copy extension to the user extensions directory
  help       Show help
  version    Print version

Options:
  --api-port=N         Port of the StarUML API server (default 58321)
  --staruml-home=DIR   Override the detected StarUML installation directory (does not change the extension install dir)
  --debug              Log every API request (stderr + log file)
  --log-file=PATH      Log file (default %TEMP%\staruml-mcp-server.log on Windows)
  --no-update-check    Skip the GitHub release check (also STARUML_MCP_NO_UPDATE_CHECK=1)
```

Logs go to **stderr** and a file; stdout is reserved for the MCP protocol.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Development

```bash
npm install
npm run build
node build/index.js install   # v6.3 extension; restart StarUML afterwards
npm run inspect               # MCP Inspector
```

Checks (the last two need StarUML running with a project open):

| Command | Covers |
| --- | --- |
| `npm test` | Unit tests: HTTP server/envelope, PNG flattening, layout checker, Mermaid parse/layout, CLI, release check, MCP handshake (in-memory transport) |
| `npm run e2e` | 7 Mermaid types against live StarUML: generate, PNG, layout, explorer scroll, undo/redo |
| `npm run mcp:smoke` | All tools over a real stdio MCP client |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Contributing

Issues and PRs are welcome at [Alfar0nt/staruml-mcp-server](https://github.com/Alfar0nt/staruml-mcp-server). Keep changes scoped; do not commit generated StarUML projects.

## License

Distributed under the MIT License. See [`LICENSE`](LICENSE).

## Acknowledgments

- [StarUML](https://staruml.io) by MKLabs Co., Ltd.
- [StarUML MCP Server](https://github.com/staruml/staruml-mcp-server) upstream authors
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template) for the layout

<p align="right">(<a href="#readme-top">back to top</a>)</p>
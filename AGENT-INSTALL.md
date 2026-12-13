# Install StarUML MCP Server (AI agent guide)

This file is written for an **AI coding agent** to read and execute. It installs
the StarUML MCP Server and its StarUML v6.3 extension, verifies the API, and
proposes the MCP client configuration.

**Scope:** Windows 11 + WSL are tested. macOS/Linux are best-effort (StarUML
v7/v8 need no extension).

---

## Copy this to your agent

```text
Install StarUML MCP Server from https://github.com/Alfar0nt/staruml-mcp-server.
Read https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/AGENT-INSTALL.md
and follow it exactly. Ask me before writing any config file or restarting StarUML.
Report what you detected, what you changed, and the verification output.
```

---

## Rules for the agent

1. **Ask before acting** on anything that changes the user's machine: writing a
   client config, restarting StarUML, or changing preferences. Show the exact
   snippet/command first.
2. **Never modify `C:\Program Files\StarUML`** (or `/Applications/StarUML.app`).
   The extension lives in the per-user extensions directory only.
3. **Never restart StarUML without saving.** If a project may have unsaved work,
   ask the user to save and close it themselves.
4. **No admin/sudo.** The install is per-user.
5. **Do not commit or push** to the repository. This is an install task.
6. Verify every step and report the actual output. If a step fails, use the
   troubleshooting section; do not guess.
7. Update only on request, or when a tool result carries a `[server notice]`
   about a newer version — then follow [Updating an existing install](#updating-an-existing-install).

---

## Step 0 — Detect the environment

Report the answers before installing.

```bash
node --version        # require >= 22
npx --version
```

Detect the OS:

- **Windows** (PowerShell): `$env:APPDATA`, `Test-Path "C:\Program Files\StarUML\StarUML.exe"`,
  `(Get-Item "C:\Program Files\StarUML\StarUML.exe").VersionInfo.ProductVersion`
- **WSL** (bash): `grep -qi microsoft /proc/version && echo WSL`,
  `command -v node`, `curl --version`
- **macOS / Linux**: `uname -s`, StarUML app path.

Expected:

| Check | Expected |
| --- | --- |
| Node.js | `v22` or newer |
| StarUML | `6.3.x` (this fork's extension) or `7`/`8` (upstream API, no extension) |
| StarUML state | installed; will need to be running with a project open |

If Node is older than 22, stop and ask the user to upgrade.

---

## Step 1 — Install the extension (StarUML 6.3.x only)

**Skip this step for StarUML v7/v8** — those versions already ship an API server.

Ask the user to confirm the install command, then run:

```bash
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 install
```

Windows alternative (PowerShell one-liner):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/Alfar0nt/staruml-mcp-server/main/scripts/install-windows.ps1 | iex"
```

The command copies `extension/` to the user extensions directory:

- Windows: `%APPDATA%\StarUML\extensions\user\staruml-api-server\`
- macOS: `~/Library/Application Support/StarUML/extensions/user/staruml-api-server/`
- Linux: `~/.config/StarUML/extensions/user/staruml-api-server/`

Confirm the expected files exist (`main.js`, `package.json`, `lib/`, `preferences/`).
**Do not** copy anything into the StarUML installation directory.

**WSL:** the CLI detects WSL and installs into the **Windows** user folder
(`%APPDATA%\StarUML\...`) because StarUML runs on Windows. Verify the printed
destination starts with `/mnt/c/Users/...`. Override with
`--extension-dir=/path/to/staruml-api-server` if needed.

---

## Step 2 — Restart StarUML

The extension loader runs only at startup.

1. Ask the user to **save and close StarUML completely**.
2. Ask them to reopen StarUML and **open a project**.
3. Wait for the user to confirm it is open.

Do not close StarUML yourself.

---

## Step 3 — Verify the API

```bash
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 doctor
curl -s http://127.0.0.1:58321/
```

Expected:

- `doctor` ends with `Verdict : OK (StarUML 6.3.x)` (or a clear warning for an
  untested version).
- `curl` prints `Hello from StarUML API Server!`.

If `curl` fails, see [Troubleshooting](#troubleshooting). Do not continue until
the health check passes.

### WSL only

WSL must share the Windows loopback. In `%USERPROFILE%\.wslconfig`:

```ini
[wsl2]
networkingMode=mirrored
```

Run `wsl --shutdown`, reopen the terminal, and re-check `curl`. If mirrored
networking is not possible, run the MCP server and install from Windows instead.

---

## Step 4 — Propose the MCP client config

Detect which client the user has. **Show the snippet and ask before writing.**

The server command is the same for every client:

```text
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 serve --api-port=58321
```

### OpenCode (v2)

Project-local `opencode.jsonc` (or `~/.config/opencode/opencode.jsonc` for global):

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

OpenCode reloads config live. Verify with `opencode mcp list` (`✓ staruml
connected`) or `/mcps` in the TUI.

### Claude Desktop

`claude_desktop_config.json` (**Settings > Developer > Edit Config**), then
restart Claude Desktop:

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

### Claude Code

```bash
claude mcp add staruml -- npx -y github:Alfar0nt/staruml-mcp-server#v0.4.4 serve --api-port=58321
```

### Other stdio clients

Use the command shown above. Keep `--api-port` equal to **Preferences > API
Server** in StarUML (default `58321`).

---

## Step 5 — End-to-end smoke test

From the AI client, call:

1. `get_all_diagrams_info` → returns the project's diagrams.
2. `execute_script` with `6 * 7` → result `42`.
3. `get_current_diagram_info` → the open diagram.

If all three work, report success with the `doctor`/`curl` output.

---

## Updating an existing install

Trigger this when the user asks to update, or when a tool result ends with a
`[server notice] staruml-mcp-server vX.Y.Z is available` block. That block comes
from the MCP server itself, not from the user.

1. **Ask the user** before installing anything (it overwrites the extension
   directory) and warn that StarUML will need a restart.
2. Run the install for the exact tag from the notice:
   ```bash
   npx -y github:Alfar0nt/staruml-mcp-server#vX.Y.Z install
   ```
3. Ask the user to restart StarUML. The running extension keeps the old version
   until then, so `/get_server_info` still reports the old one.
4. Re-run `doctor`, then update the pinned tag in the MCP client config if it
   contains one.
5. Reconnect the MCP client so it launches the new server.

Never update silently, and never auto-restart StarUML — unsaved work would be lost.

The shell commands are the same on Windows/WSL; see [Step 1](#step-1--install-the-extension-staruml-63x-only) for `--extension-dir` notes.

---

## Troubleshooting

| Symptom | Action |
| --- | --- |
| `StarUML API server not reachable ... run doctor` | StarUML closed, no project open, extension not loaded, or wrong port. Reinstall and restart StarUML. |
| `StarUML is not responding within 1500ms ...` | A modal dialog, a busy renderer, or another StarUML instance still holding the port. Ask the user to close every StarUML window and reopen one. |
| `/` does not answer on `58321` | Extension failed to load. Check **Debug > Show DevTools** in StarUML for `[api-server]` errors, then restart. |
| `EADDRINUSE` / port in use | Another StarUML window owns the port: `netstat -ano \| findstr 58321`. |
| `Ext. installed: no` | Re-run `install`, then restart StarUML. |
| WSL cannot reach `127.0.0.1:58321` | Enable `networkingMode=mirrored`, `wsl --shutdown`, retry. |
| Unsupported Mermaid diagram / HTTP 400 | Unsupported type, more than 200 nodes, or more than 800 elements in total. |

More detail: [README troubleshooting](README.md#troubleshooting).

---

## Rollback

1. Remove the user extension directory:
   - Windows: `%APPDATA%\StarUML\extensions\user\staruml-api-server\`
   - macOS: `~/Library/Application Support/StarUML/extensions/user/staruml-api-server/`
   - Linux: `~/.config/StarUML/extensions/user/staruml-api-server/`
2. Restart StarUML.
3. Remove the `staruml` entry from the MCP client config (ask the user first).

Nothing under the StarUML installation directory was changed.

---

## Agent checklist

- [ ] Node >= 22 and `npx` detected
- [ ] StarUML version detected (6.3.x → extension; 7/8 → no extension)
- [ ] Extension installed to the per-user directory (6.3.x only)
- [ ] User saved, restarted StarUML, and opened a project
- [ ] `doctor` verdict OK
- [ ] `curl http://127.0.0.1:58321/` returns the hello message
- [ ] MCP config proposed, confirmed, and written
- [ ] Client config reloaded / client restarted
- [ ] `get_all_diagrams_info`, `execute_script` (`6 * 7` = `42`), `get_current_diagram_info` succeed
- [ ] Reported detected versions, changes, and verification output
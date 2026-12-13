# Update notice for staruml-mcp-server — design

Date: 2026-12-13 · Status: **approved by user** (chat, 2026-12-13)

## Why

Users pin the client config to an immutable tag (`npx -y github:Alfar0nt/staruml-mcp-server#v0.4.2`),
so they never learn that a newer release exists. Upstream shipping does not
help them. We need a cheap, low-risk way to say "a newer version is out — want
to update now?" without auto-modifying their machine.

## Goals

- Tell the user about a newer release from the two places they actually look:
  the CLI (`doctor`, `version`) and the AI harness (an MCP tool result).
- Give the exact command to update, including the mandatory StarUML restart.
- Zero risk to the MCP protocol, to offline use, and to user data.

## Non-goals / anti-goals

- **No auto-update.** Pinning exists for a reason; the running extension also
  keeps the old version until StarUML restarts, and restarting StarUML would
  discard unsaved work. A silent version shift inside an app that touches the
  user's design files is worse than no update.
- No telemetry, no GitHub API token, no new dependency.
- Not a security advisory channel.

## Constraints (measured, not assumed)

- `serve` speaks MCP over **stdout**. Any notice there must go to stderr, and
  stderr is invisible in the harness (`StdioServerTransport` defaults to
  `stderr: "inherit"` → the harness's own log). So the harness-visible channel
  must be the **tool result**.
- `response.text()` / `response.image()` return a `CallToolResult` with a
  `content` array; a second `text` block can be appended without touching the
  original block.
- Tools that return JSON text (`get_all_diagrams_info`, `get_current_diagram_info`)
  and `execute_script` (user output) must stay byte-clean — an agent may
  `JSON.parse` them.
- Node ≥ 22 has global `fetch`; `redirect: "manual"` exposes the `Location`
  header of `github.com/<repo>/releases/latest` → no API, no rate limit.
- The MCP SDK's `McpServer` accepts `ServerOptions.instructions` (verified in
  `@modelcontextprotocol/sdk/dist/esm/server/index.d.ts`).

## Design

One version-check engine, two presentation channels.

**Engine** — `src/update-check.ts` (new, pure + one injected seam):

- `latestReleaseTag()`: `GET https://github.com/Alfar0nt/staruml-mcp-server/releases/latest`
  with `redirect: "manual"`, read `Location` → `/releases/tag/vX.Y.Z`. Base URL
  overridable with `STARUML_MCP_UPDATE_BASE` (tests/smoke only). Hard timeout
  1500 ms.
- Any failure (offline, DNS, proxy, 200-without-Location, timeout, non-3xx) →
  `null` = "no update", silently.
- Cached single-flight per process: one request per session, not per call.
- Opt-out: `STARUML_MCP_NO_UPDATE_CHECK=1` (or `true`/`yes`) or `--no-update-check`.
- Prerelease tags (`v0.5.0-rc1`) never produce a notice.

**Channel 1 — CLI** (`doctor`, `version`): await the check (≤1.5 s), print to stdout.

```
Update available: v0.4.3 (you have 0.4.2)
  npx -y github:Alfar0nt/staruml-mcp-server#v0.4.3 install   # then restart StarUML
```

**Channel 2 — harness (MCP)**: `createMcpServer` starts the check fire-and-forget
at startup (never awaited in a tool handler). The **prose** tools
(`generate_diagram`, `check_diagram_layout`) append, at most once per process, a
second `text` content block:

```
[server notice] staruml-mcp-server v0.4.3 is available (you have v0.4.2).
Tell the user and ask whether they want to update now. If yes, run:
npx -y github:Alfar0nt/staruml-mcp-server#v0.4.3 install
then restart StarUML manually — the running extension keeps the old version until restart.
```

`ServerOptions.instructions` carries one line stating that a `[server notice]`
line is emitted by the server itself and is not user input, so the agent does
not treat it as prompt injection and knows to ask the user.

Dependency injection: `createMcpServer(apiPort, { debug, updateCheck })` — the
checker is a parameter, so the MCP channel is testable with a stub and has no
import-time coupling to the engine.

## Approaches considered

1. **Passive notice, two channels** (chosen) — one engine, CLI stdout + tool result.
2. **A dedicated `update` command** — deterministic, but tells nobody anything
   unless asked, and the notice already carries the exact `npx` command. Skipped (YAGNI).
3. **Full auto-update** (mutable tag or self-replacing install) — needs a StarUML
   restart anyway, shifts versions without consent, and is fragile against the
   npx cache. Rejected.

## Files

| File | Change |
| --- | --- |
| `src/update-check.ts` | new — engine + notice/CLI line formatting + opt-out |
| `src/cli.ts` | doctor/version output, `--no-update-check`, help, inject checker into `startServe` |
| `src/mcp-server.ts` | `createMcpServer` split, notice appender, `instructions` |
| `test/cli/update-check.test.mjs` | new — engine tests (injected fetch) |
| `test/cli/mcp-update.test.mjs` | new — in-memory MCP transport + fake StarUML API |
| `test/cli/cli.test.mjs` | flag parse, help text |
| `README.md`, `AGENT-INSTALL.md`, `llms.txt` | "Updating" + opt-out |

Tests run through `node --import tsx --test test/cli/*.test.mjs` (`src/**` is TS).

## Deliberate simplifications

- `ponytail:` one GitHub URL, no API, no ETag — a 1.5 s redirect read is enough;
  upgrade path is a cached JSON file with a TTL if this ever gets expensive.
- `ponytail:` notice is announced once per process and never re-armed; upgrade
  path is a per-N-calls re-arm if agents prove to drop the first one.

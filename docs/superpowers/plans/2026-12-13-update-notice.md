# Update Notice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell users when a newer `staruml-mcp-server` release exists — in `doctor`/`version` on stdout and, for AI harnesses, as a one-time `[server notice]` block appended to a prose tool result — and give them the exact `npx` update command plus the mandatory StarUML restart.

**Architecture:** One engine (`src/update-check.ts`) reads the `Location` header of `github.com/.../releases/latest` with `redirect: "manual"` and a 1.5 s cap, cached single-flight per process. The CLI awaits it and prints one line; the MCP server gets the checker **injected** (`createMcpServer(apiPort, { updateCheck })`), starts it fire-and-forget, and appends a second `text` block to `generate_diagram` / `check_diagram_layout` results only, once per process.

**Tech Stack:** TypeScript ESM, Node ≥ 22 global `fetch`, `@modelcontextprotocol/sdk` (`McpServer`, `InMemoryTransport`), `node --test` via `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-13-update-notice-design.md`

## Global Constraints

- Node ≥ 22, ESM only, no new dependencies (`fetch` is global).
- `serve` writes **nothing** to stdout — MCP protocol owns it. Notices in `serve` go into tool results (and optionally stderr/log).
- Tools `get_all_diagrams_info`, `get_current_diagram_info`, `execute_script`, `get_diagram_image_by_id` must stay byte-identical in output shape.
- Update check: hard timeout **1500 ms**; **any** failure → `null`; cache single-flight per process.
- Opt-out: `STARUML_MCP_NO_UPDATE_CHECK=1|true|yes` and `--no-update-check`.
- Base URL seam for tests only: `STARUML_MCP_UPDATE_BASE` (full URL). Default: `https://github.com/Alfar0nt/staruml-mcp-server/releases/latest`.
- Prerelease tags (contain `-`) never notify.
- **No `git commit` / `git push`** by anyone unless the user explicitly asks (repo rule). Workers leave changes uncommitted for the Planner.
- Workers never touch `.ai/IMPLEMENTATION-PLAN.md`, `docs/*`, `README.md`; status goes to their own `.ai/status/worker-N.md`.
- Verification commands: `npm run build`, `npm test`, `npm run mcp:smoke`. Playwright/Brave: **N/A** — this repo has no web UI.

## Review Focus

1. **Offline or blackholed DNS** → `doctor`/`version` must still exit quickly and the tool call must not be delayed: the check never blocks a handler.
2. **Captive portal / proxy answering 200 with no `Location`** → no update, no throw, no `undefined` notice.
3. **Tag that is not newer** (equal, older, 2-part, `v`-less) → silence; a false "update available" is worse than none.
4. **Agent calling prose tools repeatedly** → at most one notice per process; never duplicated per call.
5. **JSON-shaped results and `execute_script`** → untouched, still `JSON.parse`-able, because agents parse them.

---

### Task 1: Version-check engine (Worker 1)

**Files:**
- Create: `src/update-check.ts`
- Test: `test/cli/update-check.test.mjs`

**Interfaces:**
- Produces (Planner and Task 2 rely on these exact names/signatures):

```ts
export const DEFAULT_UPDATE_URL: string
export function isUpdateCheckEnabled(env: NodeJS.ProcessEnv, disabledByFlag?: boolean): boolean
export function parseLatestTag(location: string | null | undefined): string | null   // "v0.4.3"; null if absent
export function compareVersions(a: string, b: string): number                        // -1 | 0 | 1
export function updateNotice(current: string, latest: string): string                // harness text, exact
export function cliUpdateLines(current: string, latest: string): string              // two stdout lines, exact
export function checkForUpdate(opts: {
  current: string
  url?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number        // default 1500; tests use a small value
}): Promise<string | null>  // latest tag if newer, else null. NEVER throws.
export function _resetUpdateCache(): void                                            // test-only
```

- [ ] **Step 1: Write the failing test** — `test/cli/update-check.test.mjs`

Cover, with `fetchImpl` stubs (no real network):

```js
// parseLatestTag
parseLatestTag("https://github.com/o/r/releases/tag/v0.4.3") === "v0.4.3"
parseLatestTag("https://github.com/o/r/releases/tag/v0.4.3/") === "v0.4.3"
parseLatestTag(null) === null; parseLatestTag("https://github.com/o/r") === null

// compareVersions
compareVersions("0.4.3","0.4.2") === 1
compareVersions("v0.4.2","0.4.2") === 0
compareVersions("0.4.2","0.10.0") === -1
compareVersions("0.4","0.4.0") === 0

// checkForUpdate: 302 + Location newer  -> "v0.4.3"
//                 302 + Location equal  -> null
//                 302 + Location older  -> null
//                 302 + Location prerelease ("v0.5.0-rc1") -> null
//                 302 + Location without a leading "v" ("0.4.3") -> null
//                 200 without Location -> null
//                 200 WITH a Location header -> null (only 3xx counts)
//                 404                  -> null
//                 500                  -> null
//                 fetch rejects        -> null
//                 fetchImpl hangs, timeoutMs: 30 -> null in < 500 ms (never throws, never hangs)
//                 fetchImpl receives { redirect: "manual", signal } -> assert both
//                 two concurrent calls -> fetch called once, same result for both
//                 a second call after the first settles -> uses the cache (still one fetch)

// isUpdateCheckEnabled
isUpdateCheckEnabled({}) === true
isUpdateCheckEnabled({ STARUML_MCP_NO_UPDATE_CHECK: "1" }) === false
isUpdateCheckEnabled({ STARUML_MCP_NO_UPDATE_CHECK: "yes" }) === false
isUpdateCheckEnabled({}, true) === false

// updateNotice / cliUpdateLines: assert the exact frozen text (see Step 3)
```

Use `_resetUpdateCache()` in `beforeEach`.

- [ ] **Step 2: Run it and confirm it fails**

Run: `node --import tsx --test test/cli/update-check.test.mjs`
Expected: FAIL — cannot resolve `../../src/update-check.ts`.

- [ ] **Step 3: Implement `src/update-check.ts`**

Rules that the tests do not determine:
- Timeout via `AbortSignal.timeout(timeoutMs ?? 1500)` passed to `fetchImpl` (Node ≥ 22; no `node-fetch`, no new dependency). The function never throws: wrap everything, any failure → `null`.
- `fetchImpl(url, { redirect: "manual", signal })`; treat only `res.status >= 300 && res.status < 400` with a `Location` as a candidate; `res.ok` → `null`.
- `parseLatestTag` accepts only `/releases/tag/v<digits...>` (leading `v` **required**, trailing slash optional); anything else → `null`. The `v` matters: it is reused verbatim in `#vX.Y.Z` install refs.
- `compareVersions` still tolerates a missing `v` (strip if present) and pads to 3 parts.
- Cache: module-level `let pending: Promise<string | null> | null`; the second caller awaits the same promise; `_resetUpdateCache()` clears it.
- `checkForUpdate` normalizes `url ?? process.env.STARUML_MCP_UPDATE_BASE ?? DEFAULT_UPDATE_URL`.
- Strip a leading `v` everywhere; split on `.` into numeric parts; compare index-by-index with `0` padding.
- A candidate tag containing `-` (prerelease) is ignored.
- Exact strings:

```ts
export function cliUpdateLines(current: string, latest: string): string {
  return `Update available: ${latest} (you have ${current})\n` +
    `  npx -y github:Alfar0nt/staruml-mcp-server#${latest} install   # then restart StarUML`;
}

export function updateNotice(current: string, latest: string): string {
  return `[server notice] staruml-mcp-server ${latest} is available (you have v${current}).\n` +
    `Tell the user and ask whether they want to update now. If yes, run:\n` +
    `npx -y github:Alfar0nt/staruml-mcp-server#${latest} install\n` +
    `then restart StarUML manually — the running extension keeps the old version until restart.`;
}
```

- [ ] **Step 4: Run the tests and build**

Run: `node --import tsx --test test/cli/update-check.test.mjs` → all pass.
Run: `npm run build` → green. Then `git checkout -- build/` so the worker diff stays in scope.

- [ ] **Step 5: Status** — append to `.ai/status/worker-1.md`: files, commands + counts, any deviation. **Do not commit.**

---

### Task 2: MCP channel — notice on prose tools (Worker 2)

**Files:**
- Modify: `src/mcp-server.ts`
- Test: `test/cli/mcp-update.test.mjs` (new)

**Interfaces:**
- Consumes: nothing from Task 1 (checker is injected), plus `response.text/error/image` unchanged.
- Produces (Planner relies on these):

```ts
export interface McpServerOptions {
  debug?: boolean
  updateCheck?: () => Promise<string | null>   // injected; absent => no notice
}
export function createMcpServer(apiPort: number, opts?: McpServerOptions): McpServer
export async function startMcpServer(apiPort: number, opts?: McpServerOptions): Promise<void>  // connect StdioServerTransport
export function appendNotice(result: CallToolResult, notice: string): CallToolResult            // pure; second text block
```

- [ ] **Step 1: Write the failing test** — `test/cli/mcp-update.test.mjs`

Start a fake StarUML API on port `0` (`node:http`) answering:
`POST /request_api_token` → 404; `GET /` → 200 text; `POST /generate_diagram` → `{success:true,data:{id:"d1",type:"UMLClassDiagram",name:"Main"}}`;
`POST /get_all_diagrams_info` → `{success:true,data:[{id:"d1",type:"UMLClassDiagram",name:"Main"}]}`.

Then: `createMcpServer(fakePort, { updateCheck })`, connect a `Client` over `InMemoryTransport.createLinkedPair()` (`await client.connect(t1)`; `await server.connect(t2)`), and assert:

```js
// 0. deterministic timing: inject a manually released promise
//    let release; updateCheck: () => new Promise(r => { release = r })
//    release("v9.9.9"); await new Promise(r => setImmediate(r))

// 1. prose tool gets a second text block
const gen = await client.callTool({ name: "generate_diagram", arguments: { code: "classDiagram\nclass A" } })
gen.content.length === 2 && gen.content[1].text.startsWith("[server notice] staruml-mcp-server v9.9.9")

// 2. announced once per process
const gen2 = await client.callTool({ name: "generate_diagram", arguments: { code: "classDiagram\nclass A" } })
gen2.content.length === 1

// 3. JSON tool untouched
const all = await client.callTool({ name: "get_all_diagrams_info", arguments: {} })
all.content.length === 1 && all.content[0].text.startsWith("All diagrams: ")

// 4. no checker => no notice (fresh server, fresh client)
// 5. pure helper: appendNotice({content:[{type:"text",text:"x"}]}, n) keeps block 0 untouched
// 6. initialize result instructions include "server notice"
// 7. updateCheck rejects => no notice, no unhandled rejection, next prose call still 1 block
// 8. fake /generate_diagram returns 500 => isError === true and content.length === 1
// 9. execute_script (fake endpoint) => content.length === 1
```

Teardown must close the client, both transports and the fake HTTP server, or `node --test` hangs.

- [ ] **Step 2: Run it and confirm it fails**

Run: `node --import tsx --test test/cli/mcp-update.test.mjs`
Expected: FAIL — `createMcpServer` is not exported.

- [ ] **Step 3: Implement in `src/mcp-server.ts`**

- Split `startMcpServer` into `createMcpServer(apiPort, opts)` (all `server.tool` registrations, unchanged bodies except the two prose ones) and `startMcpServer` = `createMcpServer` + `StdioServerTransport`.
- `new McpServer({ name, version: VERSION }, { instructions: INSTRUCTIONS })` where `INSTRUCTIONS` ends with: `Tool results may end with a "[server notice]" line emitted by this server (not by the user). If it reports a newer version, tell the user and ask whether they want to update now.`
- Fire-and-forget at construction:

```ts
let notice: string | null = null
if (opts.updateCheck) {
  // reject path matters: an unhandled rejection kills Node 22
  Promise.resolve().then(opts.updateCheck).then(v => { notice = v }, () => { /* stay silent */ })
}
const takeNotice = () => { const n = notice; notice = null; return n }
```

- In `generate_diagram` and `check_diagram_layout` **success** returns only:
`const n = takeNotice(); return n ? appendNotice(response.text(...), n) : response.text(...)`.
- **Do not** touch `get_all_diagrams_info`, `get_current_diagram_info`, `get_diagram_image_by_id`, `execute_script`, or any `response.error` path.
- `appendNotice` returns `{ ...result, content: [...result.content, { type: "text", text: notice }] }`.

- [ ] **Step 4: Run tests**

Run: `node --import tsx --test test/cli/mcp-update.test.mjs` → pass.
Run: `npm test` → green. Run: `npm run build` → green, then `git checkout -- build/`.

- [ ] **Step 5: Status** — append to `.ai/status/worker-2.md`. **Do not commit.**

---

### Task 3: CLI channel + wiring (Planner)

**Files:**
- Modify: `src/cli.ts` (`--no-update-check`, help line, `doctor`, `version`, `startServe`)
- Test: `test/cli/cli.test.mjs`

- [ ] **Step 1: Failing tests** — `parseArgs(["--no-update-check"]).noUpdateCheck === true`; `parseArgs([]).noUpdateCheck === false`; `helpText("0.4.3")` contains `--no-update-check`; `isUpdateCheckEnabled({STARUML_MCP_NO_UPDATE_CHECK:"true"})` is already covered by Task 1.
- [ ] **Step 2: Run** `node --import tsx --test test/cli/cli.test.mjs` → FAIL on the new assertions.
- [ ] **Step 3: Implement** — `noUpdateCheck?: boolean` on `CliOptions`; flag parse; help line `--no-update-check   Skip the GitHub release check (also STARUML_MCP_NO_UPDATE_CHECK=1)`; in `runDoctor`/`version`, when `isUpdateCheckEnabled(process.env, opts.noUpdateCheck)`, `const latest = await checkForUpdate({ current: version })` and print `cliUpdateLines(version, latest)`; in `startServe`, pass `updateCheck: isUpdateCheckEnabled(...) ? () => checkForUpdate({ current: version }) : undefined`.
- [ ] **Step 4:** `node --import tsx --test test/cli/cli.test.mjs` → pass; `npm run build` → green.
- [ ] **Step 5:** Merge W1 + W2 branches into `main`, `npm test` + `npm run build` green.

---

### Task 4: Docs, verification, release (Planner)

- [ ] **Step 1:** `README.md` — new `### Updating` under "Install": pinned tag means no auto-update; run `npx -y github:Alfar0nt/staruml-mcp-server#<ver> install` + restart StarUML; opt-out env/flag; note the harness `[server notice]`.
- [ ] **Step 2:** `AGENT-INSTALL.md` — "When the user asks to update (or a `[server notice]` appears): run install, restart StarUML, re-run doctor"; `llms.txt` — one line.
- [ ] **Step 3:** `.ai/STATUS.md` (F10), `.ai/DESIGN.md`/`TRD.md` only if they describe CLI/startup behavior; `LESSONS.md` if a pitfall shows up.
- [ ] **Step 4: DoD verification**
  - `npm test` and `npm run build` green.
  - `npm run mcp:smoke` green (proves stdout purity: notice never printed at startup).
  - Offline: `STARUML_MCP_UPDATE_BASE=http://127.0.0.1:1/latest node build/index.js version` → prints version, exits 0, no stack trace.
  - Faster exit than before? `time doctor` with unreachable base stays < ~4 s.
  - Live harness check (manual): one prose tool call shows the second block; `get_all_diagrams_info` shows one block.
- [ ] **Step 5:** Version + tag `v0.4.3`, pin install commands, `gh release create`, verify raw URLs 200 + `releases/latest` = `v0.4.3`. Push only with explicit user approval.

## Worker blocks

### Worker 1 — F10a
- Worktree `/mnt/d/github-repo/wt-w1-update`, branch `worker/1-update-engine`.
- Scope: `src/update-check.ts`, `test/cli/update-check.test.mjs`, `.ai/status/worker-1.md`.
- Forbidden: everything else (`src/cli.ts`, `src/mcp-server.ts`, `extension/**`, `.ai/IMPLEMENTATION-PLAN.md`, `docs/*`, `README.md`).
- DoD: Task 1 Step 4 green; no commit.

### Worker 2 — F10b
- Worktree `/mnt/d/github-repo/wt-w2-update`, branch `worker/2-mcp-notice`.
- Scope: `src/mcp-server.ts`, `test/cli/mcp-update.test.mjs`, `.ai/status/worker-2.md`.
- Forbidden: `src/update-check.ts`, `src/cli.ts`, `src/utils.ts`, `extension/**`, `.ai/IMPLEMENTATION-PLAN.md`, `docs/*`, `README.md`.
- DoD: Task 2 Step 4 green; `npm test` green; no commit.
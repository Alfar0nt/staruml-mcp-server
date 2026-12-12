# StarUML MCP Server — Test Report: v0.4.1 on StarUML 5.1.0.0

Test date: 2026-12-13.
Build under test: `staruml-mcp-server` v0.4.1 (targets StarUML 6.3.1).
Runtime under test: StarUML **5.1.0.0** (Electron 15.3.4, Node 16.5.0), API port 58321.
Model: `Sistem OMI.mdj` (43 diagrams: DFD, UML class, activity, sequence).

Method: static unit probes (Node, no app) **plus** live HTTP tests against the running StarUML 5 API and `execute_script` deep inspection. Live results are authoritative.

> Scope note: this is a compatibility report on StarUML 5 (the server is built for 6.3.1). Items marked "static only" were reproduced via pure functions (`lib/mermaid/parse.js`, `lib/layout-check.js`) and were not pushed through a live diagram.

## Summary

| # | Area | Severity | Live | Static |
|---|------|----------|------|-------|
| 1 | `erDiagram` `{ ... }` columns dropped / entities+rel empty | High | Yes | Yes |
| 2 | `erDiagram` multi-card tokens (`||--|o{`, `|x|`) → silently empty | High | n/a | Yes |
| 3 | `classDiagram` method name mangled (`void +m`) | Medium | Yes | Yes |
| 4 | `mindmap` shapes not stripped; feature needs `MMNode` (absent) | Low (env) | Yes (env error) | Yes |
| 5 | `flowchart` dashed label `A -.- label .-> C` → phantom nodes | Medium | n/a | Yes |
| 6 | `requirementDiagram` quoted rels / `element` → empty | High | n/a | Yes |
| 7 | `check_diagram_layout` finds real overlaps in project | Info (working) | Yes | Yes |
| — | `check_diagram_layout` frame exclusion | **Not a bug** | Yes | Yes |

## 1. `erDiagram` columns dropped (live confirmed)

Input:
```
erDiagram
A { id int name varchar }
B { name varchar }
A ||--o{ B : has
```

Live: `generate_diagram` succeeds and creates an ERDDiagram with 2 entity views (A1,B1) + 1 relationship (has), but entity **fields are undefined** — column data is lost.
Static (`parse.js`): returns `entities: [] , relationships: []` for this input.

Expected: entities A,B with columns `id int`, `name varchar` and the relationship.
Severity: High — ER table columns never render.

Note: ER **without** columns (`A ||--o{ B`) works fully live (2 entities + relationship). The bug is specific to the `{ ... }` column block.

## 2. `erDiagram` multi-card tokens silently empty (static only)

Each of these returns `entities: [], relationships: []`:
```
erDiagram
A ||--|o{ B : x
erDiagram
A |x| B : r
```
`||--o{` (single `o`) works. `||--|o{` and `|x|` yield nothing with no error.
Expected: parse entities/relationship, or throw a loud "unsupported cardinality".
Severity: Medium–High — silent data loss for common crow's-foot notations.

## 3. `classDiagram` method name mangled (live confirmed)

Input:
```
classDiagram
class A
A : void +m(int a)
```

Live: generated operation named `'void +m1(a:int)'`, `visibility=public`, `returnType=undefined`. The `void` and `+` are glued into the name; `void` is not treated as return type; an auto-suffix `m1` is added.
Static: member parsed as `name: "void +m"`, `visibility: "public"`, params ok.

Expected: method `m`, return type `void`, visibility public (`+` prefix), param `a:int`.
Severity: Medium — wrong signature / return type.

Note: `class "A B" as A` alias works (creates class `A`).

## 4. `mindmap` unavailable in this StarUML + shape labels (static)

Live: `generate_diagram` with mindmap fails:
```
{"success":false,"error":"mindmap is not available: StarUML type \"MMNode\" is missing. Enable the StarUML extension that provides it (essential/sysml) and restart StarUML."}
```
Mindmap requires the `essential/sysml` extension, absent here.

Static (`parse.js`): even when parsed, shape syntax is not stripped — `((circle))` / `[square]` become literal labels.
Severity: Low on this setup (feature unavailable); Medium where enabled.

## 5. `flowchart` dashed edge with text label breaks (static only)

Input:
```
flowchart TD
A -.- label .-> C
```
Static: spurious nodes `label` and `.-`; only edge `A->label`; the edge to `C` is lost.
Expected: one dashed labeled edge `A -.->|label| C`.
Severity: Medium — phantom nodes + lost edges.

Note: `A & B --> C` (multi-source) works (both edges A->C, B->C). `A == thick ==> D` (thick+label) works.

## 6. `requirementDiagram` quoted names / `element` unsupported (static only)

Input:
```
requirementDiagram
"r1" - "contains" -> "r2"
```
Static: `requirements: [], elements: [], relationships: []` (empty).
Cause: relationship regex does not accept quoted entity names; `element` keyword not implemented.
Severity: High — silent empty for common quoted syntax.

## 7. `check_diagram_layout` — works; found real overlaps in project (live)

Live `/check_diagram_layout` over all 43 diagrams of `Sistem OMI.mdj`:
- 36 ok
- 7 with overlaps (activity diagrams: `UMLActivityPartition` overlapping `UMLAction` — real; sequence diagrams: `Lifeline` vs `CombinedFragment` — may be intentional nesting, needs human review).

Frame exclusion: confirmed **not a bug**. `[frame only]` → `nodes=0`; frames excluded from the node list and from overlap pairs; genuine node-vs-node overlaps still detected. An earlier suspicion was a false positive (identical-coordinate node overlaps).

## 8. `execute_script` — live OK

- `1+1` → `"2"`
- `throw` → captured stack in `error`, `result: null`
- `timeoutMs` clamped (100–30000)
- `isolated` supported
- missing `code` → 400 `code is required`
- state persists across calls (non-isolated); isolated resets
- busy loop respects timeout (returns, does not hang)

## 9. Other live endpoints — OK

- `/get_server_info` → version 0.4.1, staruml 5.1.0, electron 15.3.4, node 16.5.0
- `/get_all_diagrams_info` → lists all diagrams (id/type/name)
- `/get_current_diagram_info` → current diagram
- `/get_diagram_image_by_id` → valid PNG (base64, ~24 KB)
- `/generate_diagram` → creates diagrams for class/flowchart/sequence/ER (ER: entities+rel but no columns per #1)

Note: info endpoints accept **POST** with JSON `Content-Type`; GET returns 405.

## 10. Install / doctor notes

- `doctor` reports the extension dir as `C:\Program Files\StarUML\extensions\user\...` (wrong default; correct install is `%APPDATA%\StarUML\extensions\user\...`) — pass `--extension-dir` to override.
- `Ext. missing files: 13` despite all 13 present (false alarm).
- `StarUML exe ver: unknown` headless (but `/get_server_info` correctly reports 5.1.0).

## Suggested fix priority

1. ER `{ ... }` column block (`parse.js`) — silent empty + dropped columns.
2. ER multi-card tokens (`||--|o{`, `|x|`) — silent empty; add a loud error.
3. `classDiagram` method name: split `void`/return type and the `+` visibility prefix from the name.
4. `flowchart` dashed-with-label parsing.
5. `requirementDiagram` quoted entity names + `element` keyword.
6. mindmap shapes (only when `MMNode` is available).

Mainly in `extension/lib/mermaid/parse.js`.

## Artifacts

Static suites and live probes were run from the temporary test folder; results:
- static: 24/24 and 18/18 assertions pass (script-runner, layout incl. 10k-node perf, `layoutTree` keyed by node objects, parse fuzz).
- live: all endpoints exercised against port 58321.
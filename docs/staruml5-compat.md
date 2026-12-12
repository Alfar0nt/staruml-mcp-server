# StarUML v5 compatibility report

Community test of `staruml-mcp-server` v0.4.1 against **StarUML 5.1.0.0**
(Electron 15, Node 16). The extension is built for StarUML **6.3.1**; v5 is
**best-effort, not supported**. Original report by [@Pharb-z](https://github.com/Pharb-z)
(PR #1), verified and corrected here against the actual parser and build code.

## Result

| Area | v5.1.0.0 | Notes |
| --- | --- | --- |
| `/get_server_info`, `/get_all_diagrams_info`, `/get_current_diagram_info` | OK | POST + JSON only; GET returns 405 |
| `/get_diagram_image_by_id` | OK | valid PNG |
| `/generate_diagram` (class, flowchart, sequence, ER) | OK | ER columns render via multi-line block |
| `/execute_script` | OK | timeout, `isolated`, error capture all work |
| `/check_diagram_layout` | OK | frames excluded correctly; real node overlaps detected |
| mindmap | unavailable | needs `MMNode` from the `essential/sysml` extension |

## Mermaid syntax that is **not** supported (by design)

These inputs are invalid Mermaid, so the parser now rejects them with a clear
error instead of silently returning an empty diagram:

- Inline attribute block: `A { id int name varchar }` → use a multi-line block.
- Non-Mermaid cardinality tokens such as `||--|o{` or `|x|` → use `||--|{`, `||--o{`, etc.
- Quoted relationship verbs in `requirementDiagram`: `r1 - "contains" -> r2` → quote names, not the verb.

Valid forms that the report suspected but that actually work:

- Multi-line ER attribute blocks (`string name`) — columns are mapped to `ERDColumn`.
- `flowchart` dashed edge with a label: `A -. label .-> C`.
- `requirementDiagram` quoted names and the `element` keyword.

## Fixes resulting from this report

Shipped in **v0.4.2**:

- `doctor` no longer lets `--staruml-home` change the extension install dir
  (previously produced a false "13 missing files" and a Program Files path).
- `doctor` and `install` print a compatibility warning when StarUML 5.x is
  detected, pointing at the issue tracker.
- `erDiagram` / `requirementDiagram` fail loudly when nothing parses.
- Parameters written as `void +m(int a)` are split into return type `void`,
  visibility `public`, name `m`.

## Environment notes

- StarUML v5's embedded Node 16 is unrelated to the MCP server, which runs on
  the client's Node ≥ 22.
- `doctor` still reports `exe ver: unknown` when PowerShell is unavailable
  (e.g. a bare Linux container); the live API version is authoritative.
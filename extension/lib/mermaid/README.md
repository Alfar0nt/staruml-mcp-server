# Mermaid → StarUML

Generates a StarUML diagram from a Mermaid subset. No dependencies, no network.
These files are CommonJS (`package.json` here only marks that, because the repo
root is `"type": "module"`).

```
generateDiagram(app, code, opts) -> { diagram }
```

`app` is the StarUML app context (the extension's global `app`).
`opts` is optional: `{ type, parent, maxNodes = 200, maxElements = 800, open = true }`.

The whole diagram (shell + every element and view) is built inside one
`OperationBuilder`, so a single Undo removes it. `open: false` skips opening the
diagram in the editor.

## Supported input

| Header | StarUML output |
| --- | --- |
| `erDiagram` | `ERDDiagram` in an `ERDDataModel` |
| `classDiagram` / `classDiagram-v2` | `UMLClassDiagram` in a `UMLModel` |
| `flowchart` / `graph` (`TD`, `TB`, `BT`, `RL`, `LR`) | `FCFlowchartDiagram` in a `FCFlowchart` |
| `mindmap` | `MMMindmapDiagram` in a `MMMindmap` |
| `stateDiagram` / `stateDiagram-v2` | `UMLStatechartDiagram` in a `UMLStateMachine` |
| `requirementDiagram` | `SysMLRequirementDiagram` (needs the SysML extension) |
| `sequenceDiagram` | `UMLSequenceDiagram` in a `UMLInteraction` |

Anything else throws `Unsupported Mermaid diagram type: "…"` with the list of
supported kinds.

## Parsing rules

`parse.js` is pure (no `app`): `parseMermaid(code, opts?) -> IR`.
`index.js` adds the node cap and calls `build.js`.

- Frontmatter (`--- … ---`), `%%{ … }%%` and `%%` comments are stripped, CRLF
  and a leading BOM are normalized, `;` separates statements.
- Headers are matched case-insensitively; the first statement is the header
  unless `opts.type` names the kind.
- Each parser is line/regex based and forgiving: unknown statements are
  skipped rather than failing the whole diagram.

## Deliberate simplifications

- **Wrapped layout.** One rank per column/row turns a long chain into a 30k-pixel
  line, so when a computed axis would exceed `MAX_SPAN` (4000 px) the layout folds
  ranks into a grid (roughly `sqrt(rankCount)` per band, chosen to minimise the
  largest axis) and splits oversized ranks into sub-lines. Mindmap rows wrap the
  same way. Coordinates stay deterministic and non-overlapping, and no extra undo
  step is created. Each axis ends up near ~4000-5000 px instead of tens of
  thousands; `layoutGraph`/`layoutTree` are exported for the unit tests.
- **No engine layout.** `engine.layoutDiagram` is itself an undoable operation,
  so using it would break "one Undo removes the diagram". `build.js` computes
  deterministic coordinates instead (layered grid / tree). Diagram shape is
  readable, not pretty — run StarUML's own *Layout* command afterwards if you
  want dagre-quality output.
- **Sequence diagrams** wrap the `UMLInteraction` in a host `UMLClass`, because
  `UMLLifelineView` requires its `represent` to be a feature of a classifier.
- **Nested state regions** are modelled correctly, but their views are placed at
  diagram level (not as sub-views of the parent state).
- **Notes, styling, themes, click handlers, classDef/linkStyle** are ignored.
- **Size caps:** `maxNodes` (default 200) counts nodes, and `maxElements`
  (default 800) counts everything the builder creates — nodes, relationships,
  members, messages and columns. The element cap exists because a diagram with
  two nodes and thousands of edges passes any node-only check and then freezes
  the StarUML renderer. Raise both via `opts` for genuinely large diagrams.

## Deviations from the plan

- The plan's DoD says one Undo removes the whole diagram — met (single builder).
  The plan also allowed running the engine's auto-layout, which is skipped for
  the same reason (see above).
- `requirementDiagram` relations map to SysML types (`SysMLSatisfy`,
  `SysMLDeriveReqt`, `SysMLVerify`, `SysMLRefine`, `SysMLCopy`, `SysMLTrace`);
  `contains` becomes a composite `UMLAssociation`. Unknown verbs fall back to
  `SysMLTrace`.

import type { LayoutReport } from "./mcp-server.js";

export function formatLayoutReport(r: LayoutReport): string {
  if (!r || r.nodes === 0 && r.overlapCount === 0) return "Layout check: no node views found";
  if (r.ok) {
    return `Layout OK: ${r.nodes} node views, no overlaps`;
  }
  const show = Math.min(r.overlaps.length, 100);
  let out = `Layout check: ${r.overlapCount} overlap${r.overlapCount !== 1 ? "s" : ""} among ${r.nodes} node views`;
  if (show > 0) {
    out += ` (showing ${show})`;
  }
  out += ":\n";
  for (const o of r.overlaps) {
    out += `  - ${o.a.name || o.a.id} (${o.a.type}) × ${o.b.name || o.b.id} (${o.b.type}) area=${o.area}\n`;
  }
  return out.trimEnd();
}

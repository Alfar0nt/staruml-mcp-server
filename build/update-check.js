export const DEFAULT_UPDATE_URL = "https://github.com/Alfar0nt/staruml-mcp-server/releases/latest";
// Opt-out via env STARUML_MCP_NO_UPDATE_CHECK=1|true|yes, or the --no-update-check flag.
export function isUpdateCheckEnabled(env, disabledByFlag) {
    if (disabledByFlag === true)
        return false;
    const v = env.STARUML_MCP_NO_UPDATE_CHECK;
    if (v === undefined)
        return true;
    return !/^(1|true|yes)$/i.test(String(v));
}
// Only accepts /releases/tag/v<digit>... (leading v mandatory). Anything else -> null.
export function parseLatestTag(location) {
    if (!location)
        return null;
    const m = location.match(/\/releases\/tag\/([^/?#]+)/);
    if (!m)
        return null;
    const tag = m[1];
    if (!/^v\d/.test(tag))
        return null;
    return tag;
}
// Strip a leading v, split on ".", compare index-by-index with 0 padding.
export function compareVersions(a, b) {
    const pa = stripV(a).split(".").map((n) => parseInt(n, 10) || 0);
    const pb = stripV(b).split(".").map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const x = pa[i] ?? 0;
        const y = pb[i] ?? 0;
        if (x < y)
            return -1;
        if (x > y)
            return 1;
    }
    return 0;
}
function stripV(s) {
    return s.startsWith("v") ? s.slice(1) : s;
}
// Exact frozen text for the harness tool-result notice block.
export function updateNotice(current, latest) {
    return (`[server notice] staruml-mcp-server ${latest} is available (you have v${current}).\n` +
        `Tell the user and ask whether they want to update now. If yes, run:\n` +
        `npx -y github:Alfar0nt/staruml-mcp-server#${latest} install\n` +
        `then restart StarUML manually — the running extension keeps the old version until restart.`);
}
// Exact frozen text for CLI (doctor / version) stdout.
export function cliUpdateLines(current, latest) {
    return (`Update available: ${latest} (you have ${current})\n` +
        `  npx -y github:Alfar0nt/staruml-mcp-server#${latest} install   # then restart StarUML`);
}
// Single-flight cache per process. Never throws: any failure -> null.
let pending = null;
export function _resetUpdateCache() {
    pending = null;
}
export async function checkForUpdate(opts) {
    try {
        const { current, url, fetchImpl = fetch, timeoutMs = 1500 } = opts;
        if (pending)
            return pending;
        const p = (async () => {
            try {
                const target = url ?? process.env.STARUML_MCP_UPDATE_BASE ?? DEFAULT_UPDATE_URL;
                const res = await fetchImpl(target, {
                    redirect: "manual",
                    signal: AbortSignal.timeout(timeoutMs),
                });
                // Only 3xx with a Location is a candidate; 2xx (incl. proxy 200) -> null.
                if (res.status >= 300 && res.status < 400) {
                    const tag = parseLatestTag(res.headers.get("location"));
                    // Prerelease tags (contain '-') never notify.
                    if (tag && !tag.includes("-") && compareVersions(current, tag) < 0) {
                        return tag;
                    }
                }
                return null;
            }
            catch {
                return null;
            }
        })();
        pending = p;
        return p;
    }
    catch {
        return null;
    }
}

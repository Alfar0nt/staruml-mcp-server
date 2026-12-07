import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
export function extensionDir(ctx, starumlHome) {
    if (starumlHome) {
        const p = path.resolve(starumlHome);
        return path.join(p, "extensions", "user", "staruml-api-server");
    }
    if (ctx.platform === "win32") {
        const base = ctx.env.APPDATA || path.join(ctx.home, "AppData", "Roaming");
        return path.join(base, "StarUML", "extensions", "user", "staruml-api-server");
    }
    if (ctx.platform === "darwin") {
        return path.join(ctx.home, "Library", "Application Support", "StarUML", "extensions", "user", "staruml-api-server");
    }
    return path.join(ctx.home, ".config", "StarUML", "extensions", "user", "staruml-api-server");
}
export function candidateExePaths(ctx, starumlHome) {
    const paths = [];
    if (starumlHome) {
        const p = path.resolve(starumlHome);
        paths.push(p);
        if (ctx.platform === "win32")
            paths.push(path.join(p, "StarUML.exe"));
        else if (ctx.platform === "darwin")
            paths.push(p);
        else
            paths.push(path.join(p, "StarUML"));
    }
    if (ctx.platform === "win32") {
        const pf = ctx.env.ProgramFiles;
        const pf86 = ctx.env["ProgramFiles(x86)"];
        if (pf)
            paths.push(path.join(pf, "StarUML", "StarUML.exe"));
        if (pf86)
            paths.push(path.join(pf86, "StarUML", "StarUML.exe"));
        const local = ctx.env.LOCALAPPDATA;
        if (local)
            paths.push(path.join(local, "Programs", "StarUML", "StarUML.exe"));
    }
    else if (ctx.platform === "darwin") {
        paths.push("/Applications/StarUML.app");
    }
    else {
        paths.push(path.join(ctx.home, ".config", "StarUML"));
        paths.push("/opt/staruml");
    }
    return paths;
}
export function resolveStarumlHome(ctx, override) {
    const candidates = candidateExePaths(ctx, override);
    for (const p of candidates) {
        try {
            if (fs.existsSync(p))
                return p;
        }
        catch { /* ignore */ }
    }
    return null;
}
export async function getExeVersion(exePath) {
    if (process.platform !== "win32")
        return null;
    if (!exePath)
        return null;
    try {
        const { stdout } = await execFileAsync("powershell.exe", [
            "-NoProfile", "-Command",
            `(Get-Item '${exePath.replace(/'/g, "''")}').VersionInfo.FileVersion`
        ], { timeout: 5000 });
        const v = stdout.trim();
        return v || null;
    }
    catch {
        return null;
    }
}
function walk(dir, base, out) {
    if (!fs.existsSync(dir))
        return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const rel = path.relative(base, full);
        if (entry.isDirectory()) {
            walk(full, base, out);
        }
        else {
            out.push(rel);
        }
    }
}
export function compareExtensionFiles(repoDir, installedDir) {
    const status = { installed: false, packageJson: false, missing: [], different: [] };
    const repoFiles = [];
    walk(repoDir, repoDir, repoFiles);
    if (!fs.existsSync(installedDir)) {
        status.installed = false;
        status.missing = repoFiles;
        return status;
    }
    status.installed = true;
    const pkgPath = path.join(installedDir, "package.json");
    if (fs.existsSync(pkgPath)) {
        status.packageJson = true;
    }
    else {
        status.missing.push("package.json");
    }
    for (const rel of repoFiles) {
        const inst = path.join(installedDir, rel);
        if (!fs.existsSync(inst)) {
            status.missing.push(rel);
            continue;
        }
        // shallow compare size+mtime for speed; if differs, mark different
        try {
            const rStat = fs.statSync(path.join(repoDir, rel));
            const iStat = fs.statSync(inst);
            if (rStat.size !== iStat.size || rStat.mtimeMs !== iStat.mtimeMs) {
                status.different.push(rel);
            }
        }
        catch {
            status.different.push(rel);
        }
    }
    return status;
}
export async function fetchServerInfo(port, timeoutMs = 3000) {
    const url = `http://127.0.0.1:${port}/get_server_info`;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            signal: controller.signal
        });
        clearTimeout(id);
        if (res.ok) {
            const json = await res.json().catch(() => null);
            return { reachable: true, info: json?.data ?? json };
        }
        if (res.status === 404) {
            // fallback to health endpoint
            const health = await fetch(`http://127.0.0.1:${port}/`, { signal: controller.signal });
            clearTimeout(id);
            if (health.ok)
                return { reachable: true, error: "extension is old (no /get_server_info); reinstall recommended" };
        }
        return { reachable: false, error: `HTTP ${res.status}` };
    }
    catch (e) {
        clearTimeout(id);
        return { reachable: false, error: e instanceof Error ? e.message : String(e) };
    }
}

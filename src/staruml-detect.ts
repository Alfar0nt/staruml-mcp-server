import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface PathContext {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
}

export function isWsl(ctx: Pick<PathContext, "platform" | "env">): boolean {
  return ctx.platform === "linux" && Boolean(ctx.env.WSL_DISTRO_NAME || ctx.env.WSL_INTEROP || ctx.env.WSLENV);
}

export function toUnixPath(p: string): string {
  const m = /^([A-Za-z]):\\(.*)$/.exec(p);
  return m ? `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}` : p;
}

export function toWindowsPath(p: string): string {
  const m = /^\/mnt\/([A-Za-z])\/(.*)$/.exec(p);
  return m ? `${m[1].toUpperCase()}:\\${m[2].replace(/\//g, "\\")}` : p;
}

// In WSL the StarUML app runs on Windows, so the extension must go to the
// Windows user data directory, not ~/.config. Ask Windows for %APPDATA%; the
// env seam keeps tests independent of cmd.exe.
function wslWindowsAppData(ctx: Pick<PathContext, "env">): string | null {
  const seam = ctx.env.STARUML_WINDOWS_APPDATA;
  if (seam) return seam;
  try {
    const out = execFileSync("cmd.exe", ["/c", "echo", "%APPDATA%"], { encoding: "utf8", timeout: 5000 }).trim();
    if (/^[A-Za-z]:\\/.test(out)) return toUnixPath(out);
  } catch { /* cmd.exe unavailable */ }
  return null;
}

// User extensions live in the user data dir, never inside the StarUML install
// dir. `--staruml-home` only locates the app; use `--extension-dir` to override
// the install target.
export function extensionDir(ctx: PathContext, overrideDir?: string): string {
  if (overrideDir) return path.resolve(overrideDir);
  if (ctx.platform === "win32") {
    const base = ctx.env.APPDATA || path.join(ctx.home, "AppData", "Roaming");
    return path.join(base, "StarUML", "extensions", "user", "staruml-api-server");
  }
  if (ctx.platform === "darwin") {
    return path.join(ctx.home, "Library", "Application Support", "StarUML", "extensions", "user", "staruml-api-server");
  }
  if (isWsl(ctx)) {
    const appData = wslWindowsAppData(ctx);
    if (appData) return path.join(appData, "StarUML", "extensions", "user", "staruml-api-server");
  }
  return path.join(ctx.home, ".config", "StarUML", "extensions", "user", "staruml-api-server");
}

export function candidateExePaths(ctx: PathContext, starumlHome?: string): string[] {
  const paths: string[] = [];
  if (starumlHome) {
    const p = path.resolve(starumlHome);
    paths.push(p);
    if (ctx.platform === "win32") paths.push(path.join(p, "StarUML.exe"));
    else if (ctx.platform === "darwin") paths.push(p);
    else paths.push(path.join(p, "StarUML"));
  }
  if (ctx.platform === "win32") {
    const pf = ctx.env.ProgramFiles;
    const pf86 = ctx.env["ProgramFiles(x86)"];
    if (pf) paths.push(path.join(pf, "StarUML", "StarUML.exe"));
    if (pf86) paths.push(path.join(pf86, "StarUML", "StarUML.exe"));
    const local = ctx.env.LOCALAPPDATA;
    if (local) paths.push(path.join(local, "Programs", "StarUML", "StarUML.exe"));
  } else if (ctx.platform === "darwin") {
    paths.push("/Applications/StarUML.app");
  } else {
    if (isWsl(ctx)) {
      paths.push("/mnt/c/Program Files/StarUML/StarUML.exe");
      paths.push("/mnt/c/Program Files (x86)/StarUML/StarUML.exe");
    }
    paths.push(path.join(ctx.home, ".config", "StarUML"));
    paths.push("/opt/staruml");
  }
  return paths;
}

export function resolveStarumlHome(ctx: PathContext, override?: string): string | null {
  const candidates = candidateExePaths(ctx, override);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { /* ignore */ }
  }
  return null;
}

export async function getExeVersion(exePath: string): Promise<string | null> {
  if (!exePath) return null;
  const wsl = process.platform === "linux" && isWsl({ platform: process.platform, env: process.env });
  if (process.platform !== "win32" && !wsl) return null;
  const winPath = process.platform === "win32" ? exePath : toWindowsPath(exePath);
  try {
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile", "-Command",
      `(Get-Item '${winPath.replace(/'/g, "''")}').VersionInfo.FileVersion`
    ], { timeout: 8000 });
    const v = stdout.trim();
    return v || null;
  } catch {
    return null;
  }
}

export interface ExtensionStatus {
  installed: boolean;
  packageJson: boolean;
  missing: string[];
  different: string[];
}

function walk(dir: string, base: string, out: string[]) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full);
    if (entry.isDirectory()) {
      walk(full, base, out);
    } else {
      out.push(rel);
    }
  }
}

export function compareExtensionFiles(repoDir: string, installedDir: string): ExtensionStatus {
  const status: ExtensionStatus = { installed: false, packageJson: false, missing: [], different: [] };
  const repoFiles: string[] = [];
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
  } else {
    status.missing.push("package.json");
  }
  for (const rel of repoFiles) {
    const inst = path.join(installedDir, rel);
    if (!fs.existsSync(inst)) {
      status.missing.push(rel);
      continue;
    }
    // Compare size first, then content: mtime changes on every install, so it
    // must not be used or doctor reports every file as "different".
    try {
      const rPath = path.join(repoDir, rel);
      if (fs.statSync(rPath).size !== fs.statSync(inst).size) {
        status.different.push(rel);
      } else if (!fs.readFileSync(rPath).equals(fs.readFileSync(inst))) {
        status.different.push(rel);
      }
    } catch {
      status.different.push(rel);
    }
  }
  return status;
}

export interface HealthResult {
  reachable: boolean;
  info?: any;
  error?: string;
}

export async function fetchServerInfo(port: number, timeoutMs = 3000): Promise<HealthResult> {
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
      if (health.ok) return { reachable: true, error: "extension is old (no /get_server_info); reinstall recommended" };
    }
    return { reachable: false, error: `HTTP ${res.status}` };
  } catch (e) {
    clearTimeout(id);
    return { reachable: false, error: e instanceof Error ? e.message : String(e) };
  }
}

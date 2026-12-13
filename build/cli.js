import { extensionDir, resolveStarumlHome, getExeVersion, compareExtensionFiles, fetchServerInfo } from "./staruml-detect.js";
import { configureLogger, logger } from "./logger.js";
import { startMcpServer } from "./mcp-server.js";
import { checkForUpdate, cliUpdateLines, isUpdateCheckEnabled, updateNotice } from "./update-check.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
export class CliError extends Error {
    constructor(message) { super(message); this.name = "CliError"; }
}
export const TOOLS = [
    "generate_diagram",
    "get_all_diagrams_info",
    "get_current_diagram_info",
    "get_diagram_image_by_id",
    "execute_script",
    "check_diagram_layout"
];
export function parseArgs(argv) {
    const raw = argv.slice();
    const opts = {
        apiPort: 58321,
        debug: false,
        logFile: undefined,
        starumlHome: undefined,
        extensionDir: undefined,
        noUpdateCheck: false,
        command: "serve"
    };
    let positional = null;
    for (let i = 0; i < raw.length; i++) {
        const a = raw[i];
        if (a === "--help" || a === "-h" || a === "/help") {
            opts.command = "help";
            continue;
        }
        if (a === "--version" || a === "-v") {
            opts.command = "version";
            continue;
        }
        if (a === "--debug") {
            opts.debug = true;
            continue;
        }
        if (a.startsWith("--api-port=")) {
            const v = a.split("=")[1];
            const p = parseInt(v, 10);
            if (isNaN(p) || p < 1 || p > 65535)
                throw new CliError(`Invalid port: ${v}`);
            opts.apiPort = p;
            continue;
        }
        if (a === "--api-port") {
            const v = raw[++i];
            if (!v)
                throw new CliError("--api-port requires a value");
            const p = parseInt(v, 10);
            if (isNaN(p) || p < 1 || p > 65535)
                throw new CliError(`Invalid port: ${v}`);
            opts.apiPort = p;
            continue;
        }
        if (a.startsWith("--log-file=")) {
            opts.logFile = a.split("=")[1];
            continue;
        }
        if (a === "--log-file") {
            opts.logFile = raw[++i];
            continue;
        }
        if (a.startsWith("--staruml-home=")) {
            opts.starumlHome = a.split("=")[1];
            continue;
        }
        if (a === "--staruml-home") {
            opts.starumlHome = raw[++i];
            continue;
        }
        if (a.startsWith("--extension-dir=")) {
            opts.extensionDir = a.split("=")[1];
            continue;
        }
        if (a === "--extension-dir") {
            opts.extensionDir = raw[++i];
            continue;
        }
        if (a === "--no-update-check") {
            opts.noUpdateCheck = true;
            continue;
        }
        if (!a.startsWith("-")) {
            if (positional)
                throw new CliError(`Unexpected positional argument: ${a}`);
            positional = a;
            continue;
        }
        throw new CliError(`Unknown option: ${a}`);
    }
    if (positional) {
        const cmds = ["serve", "help", "version", "doctor", "install"];
        if (!cmds.includes(positional))
            throw new CliError(`Unknown command: ${positional}`);
        if (opts.command === "serve")
            opts.command = positional;
    }
    return opts;
}
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
function packageJsonVersion() {
    const pkgPath = path.resolve(__dirname, "../package.json");
    try {
        const txt = fs.readFileSync(pkgPath, "utf8");
        return JSON.parse(txt).version;
    }
    catch {
        return "0.0.0";
    }
}
export function helpText(version) {
    return `StarUML MCP Server v${version}
Built for StarUML 6.3.1 (other versions untested, no guarantees).

Available tools (6):
  generate_diagram          Generate a diagram from Mermaid code
  get_all_diagrams_info     List all diagrams with ID, type, name
  get_current_diagram_info  Get info about the currently open diagram
  get_diagram_image_by_id   Get PNG image (base64) by diagram ID
  execute_script            Run JavaScript inside StarUML
  check_diagram_layout      Check for node-view overlaps in a diagram

Usage:
  staruml-mcp-server [command] [options]

Commands:
  serve      Start MCP server over stdio (default)
  doctor     Diagnose StarUML installation, extension, and API health
  install    Copy extension to user extensions directory
  help       Show this help
  version    Print version and exit

Options:
  --api-port=N         Port StarUML extension listens on (default 58321)
  --log-file=PATH      Log file path (default %TEMP%/staruml-mcp-server.log on Windows, /tmp/staruml-mcp-server.log on Unix)
  --debug              Enable debug logging of API requests (to stderr and log file)
  --staruml-home=DIR   Override StarUML installation dir (app lookup only; extension install dir is separate)
  --extension-dir=DIR  Override the user extension directory (auto-detects WSL -> Windows %APPDATA%)
  --no-update-check    Skip the GitHub release check (also STARUML_MCP_NO_UPDATE_CHECK=1)

Examples:
  staruml-mcp-server --help
  staruml-mcp-server --version
  staruml-mcp-server serve --api-port=58321 --debug
  staruml-mcp-server doctor --api-port=58321 --staruml-home="C:\\\\Program Files\\\\StarUML"
  staruml-mcp-server install

MCP client config (e.g., claude_desktop_config.json):
{
  "mcpServers": {
    "staruml": {
      "command": "staruml-mcp-server",
      "args": ["serve", "--api-port=58321"]
    }
  }
}

Debug:
  staruml-mcp-server serve --debug --log-file=/tmp/staruml.log
  STARUML_MCP_DEBUG=1 staruml-mcp-server serve
`;
}
export function verdictFor(exeVersion, appVersion) {
    const v = exeVersion || appVersion;
    if (!v)
        return "PERINGATAN: StarUML tidak terdeteksi";
    const parts = v.split(".").map(n => parseInt(n, 10));
    if (parts[0] === 6 && parts[1] === 3) {
        if (parts[2] === 1)
            return "OK (StarUML 6.3.1)";
        return `OK (StarUML 6.3.x) — catatan: hanya 6.3.1 yang diuji (terdeteksi ${v})`;
    }
    return `PERINGATAN: versi ${v} — hanya 6.3.1 yang diuji`;
}
const ISSUES_URL = "https://github.com/Alfar0nt/staruml-mcp-server/issues";
// The fork targets StarUML 6.3.1. v5 was community-tested once (see
// docs/staruml5-compat.md) but is best-effort, so warn and point at the tracker.
export function compatWarning(version) {
    if (!version)
        return null;
    const major = parseInt(version.split(".")[0], 10);
    if (major === 5) {
        return `StarUML ${version} detected — v5 is best-effort and not fully tested. ` +
            `If you hit a bug, open an issue or PR: ${ISSUES_URL}`;
    }
    return null;
}
export function formatDoctorReport(r) {
    const lines = [];
    lines.push("StarUML MCP Server — doctor");
    lines.push("----------------------------");
    lines.push(`OS                : ${r.os}`);
    lines.push(`StarUML install   : ${r.starumlHome || "(not found)"}`);
    lines.push(`StarUML exe ver   : ${r.exeVersion || "unknown"}`);
    lines.push(`Extension dir     : ${r.extensionDir}`);
    lines.push(`Ext. installed    : ${r.extensionStatus.installed ? "yes" : "no"}`);
    if (r.extensionStatus.packageJson)
        lines.push(`Ext. package.json   : yes`);
    if (r.extensionStatus.missing.length)
        lines.push(`Ext. missing files  : ${r.extensionStatus.missing.length}`);
    if (r.extensionStatus.different.length)
        lines.push(`Ext. diff files     : ${r.extensionStatus.different.length}`);
    lines.push(`API health        : ${r.health.reachable ? "OK" : "UNREACHABLE"}`);
    if (r.health.info)
        lines.push(`  extension ver     : ${r.health.info.version || "?"}`);
    if (r.health.info?.staruml)
        lines.push(`  StarUML ver       : ${r.health.info.staruml}`);
    if (r.health.info?.port)
        lines.push(`  port              : ${r.health.info.port}`);
    if (r.health.error)
        lines.push(`  error             : ${r.health.error}`);
    lines.push(`Verdict           : ${r.verdict}`);
    const warning = compatWarning(r.exeVersion || (r.health.info?.staruml ? String(r.health.info.staruml) : null));
    if (warning)
        lines.push(`Compatibility     : ${warning}`);
    return lines.join("\n");
}
async function gatherDoctor(opts) {
    const ctx = {
        platform: process.platform,
        env: process.env,
        home: os.homedir()
    };
    const extensionDirPath = extensionDir(ctx, opts.extensionDir);
    const home = resolveStarumlHome(ctx, opts.starumlHome);
    const exeVersion = home ? await getExeVersion(home) : null;
    const extStatus = compareExtensionFiles(extensionSourceDir(), extensionDirPath);
    const health = await fetchServerInfo(opts.apiPort);
    const appVer = health.info?.staruml || null;
    const verdict = verdictFor(exeVersion, appVer);
    return {
        os: `${process.platform} ${process.arch}`,
        starumlHome: home,
        exeVersion,
        extensionDir: extensionDirPath,
        extensionStatus: extStatus,
        health,
        verdict
    };
}
async function runDoctor(opts) {
    configureLogger({ file: opts.logFile, debug: opts.debug });
    logger.info("Running doctor");
    const report = await gatherDoctor(opts);
    console.log(formatDoctorReport(report));
    await printUpdateLine(packageJsonVersion(), opts);
}
// Best-effort release check for the short-lived CLI commands. Never fails the command.
async function printUpdateLine(version, opts) {
    if (!isUpdateCheckEnabled(process.env, opts.noUpdateCheck))
        return;
    const latest = await checkForUpdate({ current: version });
    if (latest)
        console.log(cliUpdateLines(version, latest));
}
async function runInstall(opts) {
    configureLogger({ file: opts.logFile, debug: opts.debug });
    const source = extensionSourceDir();
    if (!fs.existsSync(source)) {
        console.error(`Extension source not found: ${source}`);
        process.exit(1);
    }
    const ctx = { platform: process.platform, env: process.env, home: os.homedir() };
    const dest = extensionDir(ctx, opts.extensionDir);
    try {
        fs.mkdirSync(dest, { recursive: true });
    }
    catch { }
    copyRecursive(source, dest);
    logger.info(`Installed extension to ${dest}`);
    const extStatus = compareExtensionFiles(source, dest);
    console.log(`Extension installed to ${dest}`);
    console.log(`Files: ${extStatus.missing.length === 0 ? "all present" : extStatus.missing.length + " missing"}`);
    const home = resolveStarumlHome(ctx, opts.starumlHome);
    const warning = compatWarning(home ? await getExeVersion(home) : null);
    if (warning)
        console.log(`WARNING: ${warning}`);
    console.log(`Next: restart StarUML, open a project, then run:`);
    console.log(`  curl http://127.0.0.1:${opts.apiPort}/`);
}
function extensionSourceDir() {
    return path.resolve(__dirname, "../extension");
}
function copyRecursive(src, dest) {
    if (!fs.existsSync(src))
        return;
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            if (!fs.existsSync(d))
                fs.mkdirSync(d, { recursive: true });
            copyRecursive(s, d);
        }
        else {
            fs.copyFileSync(s, d);
        }
    }
}
export async function runCli(opts) {
    const version = packageJsonVersion();
    if (opts.command === "help") {
        console.log(helpText(version));
        return;
    }
    if (opts.command === "version") {
        console.log(`StarUML MCP Server v${version} (StarUML 6.3.1 target)`);
        await printUpdateLine(version, opts);
        return;
    }
    if (opts.command === "doctor") {
        await runDoctor(opts);
        return;
    }
    if (opts.command === "install") {
        await runInstall(opts);
        return;
    }
    // serve is default
    await startServe(opts);
}
async function startServe(opts) {
    configureLogger({ file: opts.logFile, debug: opts.debug });
    logger.info(`Starting MCP server on port ${opts.apiPort}`);
    const version = packageJsonVersion();
    // Injected as a ready-to-display notice; the check runs fire-and-forget inside the server.
    const updateCheck = isUpdateCheckEnabled(process.env, opts.noUpdateCheck)
        ? () => checkForUpdate({ current: version }).then((tag) => (tag ? updateNotice(version, tag) : null))
        : undefined;
    await startMcpServer(opts.apiPort, { debug: opts.debug, updateCheck });
}

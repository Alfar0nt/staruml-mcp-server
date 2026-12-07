import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type LogLevel = "info" | "warn" | "error" | "debug";

let logFile: string | null = null;
let debugEnabled = false;

export function defaultLogFile(): string {
  return process.platform === "win32"
    ? path.join(process.env.TEMP || os.tmpdir(), "staruml-mcp-server.log")
    : "/tmp/staruml-mcp-server.log";
}

export function configureLogger(opts: { file?: string; debug?: boolean } = {}) {
  const explicitFile = opts.file;
  logFile = explicitFile || process.env.STARUML_MCP_LOG || defaultLogFile();
  debugEnabled = Boolean(opts.debug) || /^(1|true|yes)$/i.test(process.env.STARUML_MCP_DEBUG || "");
  if (logFile) {
    try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); } catch { /* best effort */ }
  }
  // startup line
  write("info", `StarUML MCP Server logging started; debug=${debugEnabled}`);
}

function write(level: LogLevel, message: string) {
  if (level === "debug" && !debugEnabled) return;
  const line = `${new Date().toISOString()} [${level}] ${message}`;
  // stderr only (stdout reserved for MCP protocol)
  process.stderr.write(line + "\n");
  if (logFile) {
    try { fs.appendFileSync(logFile, line + "\n"); } catch { /* ignore */ }
  }
}

export const logger = {
  info: (msg: string) => write("info", msg),
  warn: (msg: string) => write("warn", msg),
  error: (msg: string) => write("error", msg),
  debug: (msg: string) => write("debug", msg),
  get enabled() { return debugEnabled; }
};

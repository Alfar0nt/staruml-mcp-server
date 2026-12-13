import fetch from "node-fetch";
import { logger } from "./logger.js";

// (StarUML listens on the IPv4 loopback address only, and `localhost` may resolve to ::1)
const URL = "http://127.0.0.1";

// name of this app shown in the dialog of StarUML asking for API access
const APP_NAME = "StarUML MCP Server";

type CommandResponse = {
  success: boolean;
  data?: any;
  error?: string;
};

/**
 * API token granted by the user in StarUML.
 * - `undefined`: not requested yet
 * - `null`: not needed (StarUML v7 has no token API)
 */
let apiToken: string | null | undefined = undefined;

// pending token request (concurrent calls share one dialog in StarUML)
let tokenRequest: Promise<string | null> | null = null;

let debugApi = false;

// Probe the server before the first request of a cold session. StarUML's
// renderer can stall (startup, modal dialog, GC); waiting 120s there only
// delays a verdict the client can already make in ~1.5s.
const PROBE_TIMEOUT_MS = 1500;

// v7/v8 ask the user for consent in a dialog, so this one may legitimately
// need a long timeout. v6.3 answers 404 instantly.
const TOKEN_TIMEOUT_MS = 30000;

// Upper bound for a single data round-trip. A hung StarUML (e.g. renderer
// stuck off-screen) must surface as a clear error instead of blocking the
// MCP client. Overridable so tests do not wait two minutes.
const DEFAULT_API_TIMEOUT_MS = 120000;

const RETRY_DELAYS_MS = [250, 1000];

function apiTimeoutMs(): number {
  const fromEnv = Number(process.env.STARUML_API_TIMEOUT_MS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_API_TIMEOUT_MS;
}

export function setApiDebug(enabled: boolean) {
  debugApi = enabled;
}

// Test-only: drop the cached token so a test can point at a fresh mock server.
export function _resetApiToken() {
  apiToken = undefined;
  tokenRequest = null;
}

function isTimeout(error: unknown): boolean {
  const name = (error as any)?.name;
  return name === "AbortError" || name === "TimeoutError";
}

function isConnectionError(error: unknown): boolean {
  const code = (error as any)?.code;
  return code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EHOSTUNREACH" || code === "ENETUNREACH";
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Retry only connection-level failures (nothing reached the extension, so no
// side effects). Timeouts are never retried: on v7/v8 they mean "user is
// looking at the token dialog", and on data calls they may have executed.
async function withConnectionRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!isConnectionError(error)) throw error;
      lastError = error;
      if (attempt === RETRY_DELAYS_MS.length) break;
      await sleep(RETRY_DELAYS_MS[attempt] + Math.floor(Math.random() * 100));
    }
  }
  throw lastError;
}

async function probe(port: number): Promise<void> {
  try {
    await withConnectionRetry(async () => {
      const res = await fetch(`${URL}:${port}/`, {
        method: "GET",
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      // Only reachability matters here: v7/v8 may answer "/" differently than
      // the v6.3 extension, so an HTTP status never fails the probe.
      await res.text().catch(() => "");
    });
  } catch (error) {
    if (isTimeout(error)) {
      throw new Error(
        `StarUML is not responding within ${PROBE_TIMEOUT_MS}ms on port ${port} (the window may be busy, showing a modal dialog, or another StarUML instance is still holding the port). Retry when StarUML is responsive.`
      );
    }
    if (isConnectionError(error)) {
      throw new Error(
        `StarUML API server not reachable on port ${port}. Start StarUML with the API server extension installed, or run \`staruml-mcp-server doctor\`.`
      );
    }
    throw error;
  }
}

async function readJson(res: any, slug: string, timeoutMs: number): Promise<CommandResponse | null> {
  try {
    return (await res.json()) as CommandResponse;
  } catch (error) {
    if (isTimeout(error)) throw timeoutOr(error, slug, timeoutMs);
    return null;
  }
}

async function requestApiToken(port: number): Promise<string | null> {
  await probe(port);
  const res = await withConnectionRetry(() =>
    fetch(`${URL}:${port}/request_api_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appName: APP_NAME }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    }).catch((e) => {
      throw timeoutOr(e, "/request_api_token", TOKEN_TIMEOUT_MS);
    })
  );
  if (res.status === 404) return null;
  const json = await readJson(res, "/request_api_token", TOKEN_TIMEOUT_MS);
  if (!res.ok || !json?.success || typeof json.data !== "string") {
    throw new Error(`Failed to get API access to StarUML: ${json?.error ?? res.statusText}`);
  }
  return json.data;
}

/**
 * Get the API token. StarUML asks the user to allow the access when a new token is requested.
 * @param expired the token rejected by StarUML (e.g. StarUML was restarted)
 */
async function getApiToken(port: number, expired?: string | null): Promise<string | null> {
  if (expired !== undefined && apiToken === expired) apiToken = undefined;
  if (apiToken !== undefined) return apiToken;
  if (!tokenRequest) {
    tokenRequest = requestApiToken(port)
      .then((token) => { apiToken = token; return token; })
      .finally(() => { tokenRequest = null; });
  }
  return tokenRequest;
}

function timeoutOr(error: unknown, slug: string, timeoutMs: number) {
  if (isTimeout(error)) {
    return new Error(`StarUML did not respond within ${timeoutMs}ms (${slug})`);
  }
  return error;
}

function post(port: number, slug: string, args: any, token: string | null) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const timeoutMs = apiTimeoutMs();
  return fetch(`${URL}:${port}${slug}`, {
    method: "POST",
    headers,
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((e) => { throw timeoutOr(e, slug, timeoutMs); });
}

export async function api(port: number, slug: string, args: any = {}) {
  let token = await getApiToken(port);
  let res = await post(port, slug, args, token);
  if (res.status === 401) {
    // The call was rejected before executing, so one retry is safe.
    token = await getApiToken(port, token);
    res = await post(port, slug, args, token);
  }
  if (!res.ok) {
    const json = await readJson(res, slug, apiTimeoutMs());
    throw new Error(`Failed to execute command(${slug}) with args: ${JSON.stringify(args)}${json?.error ? ` (${json.error})` : ""}`);
  }
  const json = (await res.json()) as CommandResponse;
  if (!json.success) {
    throw new Error(`Failed to call API (${slug}): ${json.error}`);
  }
  return json.data;
}

// Debug logging wrapper
export async function apiWithDebug(port: number, slug: string, args: any = {}) {
  if (!debugApi) return api(port, slug, args);
  const start = process.hrtime.bigint();
  try {
    const data = await api(port, slug, args);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    logger.debug(`API ${slug} port=${port} status=200 ${Math.round(ms)}ms`);
    return data;
  } catch (error) {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    logger.debug(`API ${slug} port=${port} error=${error instanceof Error ? error.message : String(error)} ${Math.round(ms)}ms`);
    throw error;
  }
}

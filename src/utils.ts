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

// Upper bound for a single HTTP round-trip. A hung StarUML (e.g. renderer stuck
// off-screen) must surface as a clear error instead of blocking the MCP client.
const API_TIMEOUT_MS = 120000;

export function setApiDebug(enabled: boolean) {
  debugApi = enabled;
}

async function requestApiToken(port: number): Promise<string | null> {
  let res;
  try {
    res = await fetch(`${URL}:${port}/request_api_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appName: APP_NAME }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (e) {
    throw timeoutOr(e, "/request_api_token");
  }
  if (res.status === 404) return null;
  const json = (await res.json().catch(() => null)) as CommandResponse | null;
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

function timeoutOr(error: unknown, slug: string) {
  const name = (error as any)?.name;
  if (name === "AbortError" || name === "TimeoutError") {
    return new Error(`StarUML did not respond within ${API_TIMEOUT_MS / 1000}s (${slug})`);
  }
  return error;
}

function post(port: number, slug: string, args: any, token: string | null) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetch(`${URL}:${port}${slug}`, {
    method: "POST",
    headers,
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  }).catch((e) => { throw timeoutOr(e, slug); });
}

export async function api(port: number, slug: string, args: any = {}) {
  let token = await getApiToken(port);
  let res = await post(port, slug, args, token);
  if (res.status === 401) {
    token = await getApiToken(port, token);
    res = await post(port, slug, args, token);
  }
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as CommandResponse | null;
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

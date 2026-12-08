// Unit tests for the MCP client transport (src/utils.ts) and the
// execute_script schema. Everything runs against local mock servers on an
// ephemeral port: no StarUML instance needed, and port 58321 is never touched.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createServer } from "node:http";
import { z } from "zod";
import { api, _resetApiToken } from "../../src/utils.ts";
import { executeScriptSchema } from "../../src/mcp-server.ts";

const cleanups = [];

function mock(handler) {
  const sockets = new Set();
  const requests = [];
  const hits = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString();
      const hit = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: raw ? JSON.parse(raw) : null,
      };
      hits.push(hit);
      handler(req, res, hit, hits);
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  cleanups.push({ server, sockets });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, sockets, requests, hits, port: server.address().port }));
  });
}

function json(res, status, data) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

function health(res) {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end("Hello from StarUML API Server!");
}

afterEach(async () => {
  _resetApiToken();
  delete process.env.STARUML_API_TIMEOUT_MS;
  while (cleanups.length > 0) {
    const { server, sockets } = cleanups.pop();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("T1 token 404 (v6.3): no auth header, data returned", async () => {
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") return json(res, 404, { success: false, error: "Not found" });
    json(res, 200, { success: true, data: 1 });
  });
  assert.equal(await api(m.port, "/echo", {}), 1);
  const echo = m.hits.find((h) => h.url === "/echo");
  assert.equal(echo.headers.authorization, undefined);
});

test("T2 token 200 (v7/v8): Bearer header is sent", async () => {
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") return json(res, 200, { success: true, data: "tok" });
    json(res, 200, { success: true, data: req.headers.authorization ?? null });
  });
  assert.equal(await api(m.port, "/echo", {}), "Bearer tok");
});

test("T3 concurrent cold calls share one token request", async () => {
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") {
      setTimeout(() => json(res, 200, { success: true, data: "tok" }), 200);
      return;
    }
    json(res, 200, { success: true, data: "ok" });
  });
  const [a, b] = await Promise.all([api(m.port, "/echo", {}), api(m.port, "/echo", {})]);
  assert.equal(a, "ok");
  assert.equal(b, "ok");
  assert.equal(m.requests.filter((u) => u === "/request_api_token").length, 1);
});

test("T4 stalled server (S-14): fails in ~1.5s with actionable message", async () => {
  const m = await mock(() => {});
  const start = performance.now();
  await assert.rejects(() => api(m.port, "/echo", {}), /not responding within 1500ms/i);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 3000, `elapsed ${Math.round(elapsed)}ms`);
});

test("T5 nothing listening: fast unreachable error pointing at doctor", async () => {
  const tmp = createServer(() => {});
  await new Promise((resolve) => tmp.listen(0, "127.0.0.1", resolve));
  const port = tmp.address().port;
  await new Promise((resolve) => tmp.close(resolve));
  const start = performance.now();
  await assert.rejects(() => api(port, "/echo", {}), /not reachable[\s\S]*doctor/i);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 5000, `elapsed ${Math.round(elapsed)}ms`);
});

test("T6 401 refreshes the token exactly once", async () => {
  let tokenCalls = 0;
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") {
      tokenCalls += 1;
      return json(res, 200, { success: true, data: `tok${tokenCalls}` });
    }
    if (req.url === "/echo") {
      if (req.headers.authorization === "Bearer tok2") return json(res, 200, { success: true, data: "ok" });
      return json(res, 401, { success: false, error: "expired" });
    }
    json(res, 200, { success: true, data: null });
  });
  assert.equal(await api(m.port, "/echo", {}), "ok");
  assert.equal(tokenCalls, 2);
});

test("T7 failed envelope surfaces the server error and slug", async () => {
  const m = await mock((req, res) => {
    if (req.url === "/") return health(res);
    if (req.url === "/request_api_token") return json(res, 404, { success: false, error: "Not found" });
    json(res, 500, { success: false, error: "boom" });
  });
  await assert.rejects(() => api(m.port, "/boom", {}), /\/boom[\s\S]*boom/);
});

test("T8 unset options stay out of the body and out of the parsed args", async () => {
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") return json(res, 404, { success: false, error: "Not found" });
    json(res, 200, { success: true, data: "ok" });
  });
  await api(m.port, "/execute_script", { code: "1+1" });
  const hit = m.hits.find((h) => h.url === "/execute_script");
  assert.deepEqual(hit.body, { code: "1+1" });

  const parsed = z.object(executeScriptSchema).parse({ code: "1+1" });
  assert.deepEqual(parsed, { code: "1+1" });
});

test("T9 options are forwarded verbatim", async () => {
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") return json(res, 404, { success: false, error: "Not found" });
    json(res, 200, { success: true, data: "ok" });
  });
  const args = { code: "1+1", isolated: true, timeoutMs: 30000 };
  await api(m.port, "/execute_script", args);
  const hit = m.hits.find((h) => h.url === "/execute_script");
  assert.deepEqual(hit.body, args);

  const parsed = z.object(executeScriptSchema).parse(args);
  assert.equal(parsed.isolated, true);
  assert.equal(parsed.timeoutMs, 30000);
});

test("T10 schema rejects out-of-range and non-integer timeoutMs", () => {
  const shape = z.object(executeScriptSchema);
  assert.throws(() => shape.parse({ code: "1", timeoutMs: 50 }));
  assert.throws(() => shape.parse({ code: "1", timeoutMs: 40000 }));
  assert.throws(() => shape.parse({ code: "1", timeoutMs: 1.5 }));
  assert.throws(() => shape.parse({ code: "1", isolated: "yes" }));
  assert.doesNotThrow(() => shape.parse({ code: "1", timeoutMs: 100 }));
  assert.doesNotThrow(() => shape.parse({ code: "1", timeoutMs: 30000 }));
});

test("T11 timeout message reports the configured timeout", async () => {
  process.env.STARUML_API_TIMEOUT_MS = "150";
  const m = await mock((req, res) => {
    if (req.url === "/request_api_token") return json(res, 404, { success: false, error: "Not found" });
    setTimeout(() => json(res, 200, { success: true, data: 1 }), 500);
  });
  await assert.rejects(() => api(m.port, "/echo", {}), /did not respond within 150ms \(\/echo\)/);
});

test("T12 connection reset on the health probe is retried once", async () => {
  let probeAttempts = 0;
  const m = await mock((req, res) => {
    if (req.url === "/") {
      probeAttempts += 1;
      if (probeAttempts === 1) return req.socket.destroy();
      return health(res);
    }
    if (req.url === "/request_api_token") return json(res, 404, { success: false, error: "Not found" });
    json(res, 200, { success: true, data: 42 });
  });
  assert.equal(await api(m.port, "/echo", {}), 42);
  assert.equal(probeAttempts, 2);
});

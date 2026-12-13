import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, appendNotice } from "../../src/mcp-server.ts";

// The injected checker returns the ready-to-display notice text (the engine
// stays out of this file: Task 3 wraps checkForUpdate with updateNotice()).
const NOTICE = "[server notice] staruml-mcp-server v9.9.9 is available (you have v0.4.2).";

// Fake StarUML API on an ephemeral port. `state` lets a test force a 500 so the
// error path can be exercised through the real transport.
function fakeStarUml() {
  const state = { failGenerate: false };
  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer((req, res) => {
    req.resume();
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
      return;
    }
    if (req.url === "/request_api_token") return json(res, 404, { success: false });
    if (req.url === "/generate_diagram") {
      if (state.failGenerate) return json(res, 500, { success: false, error: "boom" });
      return json(res, 200, {
        success: true,
        data: { id: "d1", type: "UMLClassDiagram", name: "Main" },
      });
    }
    if (req.url === "/get_all_diagrams_info") {
      return json(res, 200, {
        success: true,
        data: [{ id: "d1", type: "UMLClassDiagram", name: "Main" }],
      });
    }
    if (req.url === "/execute_script") {
      return json(res, 200, { success: true, data: { result: "42", error: null, output: [] } });
    }
    return json(res, 404, { success: false, error: "unknown endpoint" });
  });
  return { server, state };
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}

async function stop(server) {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

// Real MCP client <-> server over linked in-memory transports: no child process.
async function pair(apiPort, opts) {
  const server = createMcpServer(apiPort, opts);
  const [t1, t2] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "mcp-update-test", version: "0.0.0" });
  await server.connect(t2);
  await client.connect(t1);
  const close = async () => {
    await client.close();
    await server.close();
  };
  return { client, close };
}

test("prose tool emits one [server notice] block per process", async () => {
  const api = fakeStarUml();
  const port = await listen(api.server);
  let release;
  const { client, close } = await pair(port, {
    updateCheck: () => new Promise((resolve) => (release = resolve)),
  });
  try {
    // Deterministic timing: the checker settles exactly when the test says so.
    assert.equal(typeof release, "function", "updateCheck must run at construction");
    release(NOTICE);
    await new Promise((resolve) => setImmediate(resolve));

    const gen = await client.callTool({
      name: "generate_diagram",
      arguments: { code: "classDiagram\nclass A" },
    });
    assert.equal(gen.isError, undefined);
    assert.equal(gen.content.length, 2);
    assert.match(gen.content[0].text, /^Diagram is successfully generated/);
    assert.match(gen.content[1].text, /^\[server notice\] staruml-mcp-server v9\.9\.9/);

    // Announced once: the second prose call is clean.
    const gen2 = await client.callTool({
      name: "generate_diagram",
      arguments: { code: "classDiagram\nclass A" },
    });
    assert.equal(gen2.content.length, 1);

    // JSON tool stays byte-clean and parseable.
    const all = await client.callTool({ name: "get_all_diagrams_info", arguments: {} });
    assert.equal(all.content.length, 1);
    assert.ok(all.content[0].text.startsWith("All diagrams: "));
    JSON.parse(all.content[0].text.slice("All diagrams: ".length));

    // execute_script (user output) is untouched too.
    const script = await client.callTool({ name: "execute_script", arguments: { code: "6 * 7" } });
    assert.equal(script.content.length, 1);
    assert.match(script.content[0].text, /Result: 42$/);

    // The instructions tell the agent that the notice comes from the server.
    assert.match(client.getInstructions() ?? "", /server notice/);
  } finally {
    await close();
    await stop(api.server);
  }
});

test("no updateCheck => no notice", async () => {
  const api = fakeStarUml();
  const port = await listen(api.server);
  const { client, close } = await pair(port, undefined);
  try {
    const gen = await client.callTool({
      name: "generate_diagram",
      arguments: { code: "classDiagram\nclass A" },
    });
    assert.equal(gen.content.length, 1);
  } finally {
    await close();
    await stop(api.server);
  }
});

test("rejecting updateCheck stays silent without unhandled rejection", async () => {
  const api = fakeStarUml();
  const port = await listen(api.server);
  const rejections = [];
  const onRejection = (reason) => rejections.push(reason);
  process.on("unhandledRejection", onRejection);
  const { client, close } = await pair(port, {
    updateCheck: () => Promise.reject(new Error("offline")),
  });
  try {
    await new Promise((resolve) => setImmediate(resolve));
    const gen = await client.callTool({
      name: "generate_diagram",
      arguments: { code: "classDiagram\nclass A" },
    });
    assert.equal(gen.content.length, 1);
    assert.equal(rejections.length, 0);
  } finally {
    await close();
    await stop(api.server);
    process.off("unhandledRejection", onRejection);
  }
});

test("error path keeps one block and does not consume the notice", async () => {
  const api = fakeStarUml();
  const port = await listen(api.server);
  const { client, close } = await pair(port, { updateCheck: async () => NOTICE });
  try {
    await new Promise((resolve) => setImmediate(resolve));

    api.state.failGenerate = true;
    const failed = await client.callTool({
      name: "generate_diagram",
      arguments: { code: "classDiagram\nclass A" },
    });
    assert.equal(failed.isError, true);
    assert.equal(failed.content.length, 1);

    // The notice was never spent on a failure: the next success carries it.
    api.state.failGenerate = false;
    const ok = await client.callTool({
      name: "generate_diagram",
      arguments: { code: "classDiagram\nclass A" },
    });
    assert.equal(ok.content.length, 2);
    assert.match(ok.content[1].text, /^\[server notice\]/);
  } finally {
    await close();
    await stop(api.server);
  }
});

test("appendNotice appends a block without mutating the result", () => {
  const original = { content: [{ type: "text", text: "x" }] };
  const out = appendNotice(original, NOTICE);
  assert.equal(out.content.length, 2);
  assert.deepEqual(out.content[0], { type: "text", text: "x" });
  assert.equal(out.content[1].text, NOTICE);
  assert.equal(original.content.length, 1);
});

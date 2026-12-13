import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  checkForUpdate,
  compareVersions,
  cliUpdateLines,
  DEFAULT_UPDATE_URL,
  isUpdateCheckEnabled,
  parseLatestTag,
  updateNotice,
  _resetUpdateCache,
} from "../../src/update-check.ts";

const LATEST = "https://github.com/Alfar0nt/staruml-mcp-server/releases/tag/v0.4.3";

describe("update-check engine", () => {
  beforeEach(() => _resetUpdateCache());

  describe("parseLatestTag", () => {
    it("extracts v-prefixed tag", () => {
      assert.equal(parseLatestTag(LATEST), "v0.4.3");
      assert.equal(parseLatestTag(LATEST + "/"), "v0.4.3");
    });
    it("returns null when absent or not v-prefixed", () => {
      assert.equal(parseLatestTag(null), null);
      assert.equal(parseLatestTag(undefined), null);
      assert.equal(parseLatestTag("https://github.com/o/r"), null);
      assert.equal(parseLatestTag("https://github.com/o/r/releases/tag/0.4.3"), null);
      assert.equal(parseLatestTag("https://github.com/o/r/releases/tag/v"), null);
    });
  });

  describe("compareVersions", () => {
    it("compares semver with v-normalization and zero padding", () => {
      assert.equal(compareVersions("0.4.3", "0.4.2"), 1);
      assert.equal(compareVersions("v0.4.2", "0.4.2"), 0);
      assert.equal(compareVersions("0.4.2", "0.10.0"), -1);
      assert.equal(compareVersions("0.4", "0.4.0"), 0);
      assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
    });
  });

  describe("isUpdateCheckEnabled", () => {
    it("defaults on, honors env and flag", () => {
      assert.equal(isUpdateCheckEnabled({}), true);
      assert.equal(isUpdateCheckEnabled({ STARUML_MCP_NO_UPDATE_CHECK: "1" }), false);
      assert.equal(isUpdateCheckEnabled({ STARUML_MCP_NO_UPDATE_CHECK: "yes" }), false);
      assert.equal(isUpdateCheckEnabled({ STARUML_MCP_NO_UPDATE_CHECK: "true" }), false);
      assert.equal(isUpdateCheckEnabled({}, true), false);
      assert.equal(isUpdateCheckEnabled({ STARUML_MCP_NO_UPDATE_CHECK: "0" }), true);
    });
  });

  function responding(status, location) {
    return async (_url, opts) => {
      return new Response(null, {
        status,
        headers: location ? { location } : {},
      });
    };
  }

  describe("checkForUpdate", () => {
    it("302 + newer Location returns the tag", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(302, LATEST),
      });
      assert.equal(tag, "v0.4.3");
    });

    it("302 + equal Location returns null", async () => {
      const tag = await checkForUpdate({
        current: "v0.4.3",
        fetchImpl: responding(302, LATEST),
      });
      assert.equal(tag, null);
    });

    it("302 + older Location returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.4",
        fetchImpl: responding(302, LATEST),
      });
      assert.equal(tag, null);
    });

    it("302 + prerelease Location returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(302, "https://github.com/o/r/releases/tag/v0.5.0-rc1"),
      });
      assert.equal(tag, null);
    });

    it("200 without Location returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(200, null),
      });
      assert.equal(tag, null);
    });

    it("200 with Location (proxy) returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(200, LATEST),
      });
      assert.equal(tag, null);
    });

    it("404 returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(404, LATEST),
      });
      assert.equal(tag, null);
    });

    it("500 returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(500, LATEST),
      });
      assert.equal(tag, null);
    });

    it("fetch rejection returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: async () => {
          throw new Error("ENOTFOUND");
        },
      });
      assert.equal(tag, null);
    });

    it("passes redirect: manual and signal to fetchImpl", async () => {
      let received;
      await checkForUpdate({
        current: "0.4.2",
        fetchImpl: async (_url, opts) => {
          received = opts;
          return new Response(null, { status: 302, headers: { location: LATEST } });
        },
      });
      assert.equal(received.redirect, "manual");
      assert.ok(received.signal);
      assert.equal(received.signal.constructor.name, "AbortSignal");
    });

    it("timeout-hang returns null quickly (< 500 ms)", async () => {
      const start = Date.now();
      const tag = await checkForUpdate({
        current: "0.1.0",
        timeoutMs: 50,
        fetchImpl: async (_url, opts) => {
          return new Promise((_resolve, reject) => {
            opts.signal.addEventListener(
              "abort",
              () => reject(new Error("AbortError")),
              { once: true }
            );
          });
        },
      });
      assert.equal(tag, null);
      assert.ok(Date.now() - start < 500);
    });

    it("single-flight: two parallel calls -> one fetch, same result", async () => {
      let calls = 0;
      const fetchImpl = async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(null, {
          status: 302,
          headers: { location: LATEST },
        });
      };
      const [a, b] = await Promise.all([
        checkForUpdate({ current: "0.1.0", fetchImpl }),
        checkForUpdate({ current: "0.1.0", fetchImpl }),
      ]);
      assert.equal(calls, 1);
      assert.equal(a, "v0.4.3");
      assert.equal(b, "v0.4.3");
    });

    it("cache reused after settle: no refetch", async () => {
      let calls = 0;
      const fetchImpl = async () => {
        calls++;
        return new Response(null, {
          status: 302,
          headers: { location: LATEST },
        });
      };
      await checkForUpdate({ current: "0.1.0", fetchImpl });
      await checkForUpdate({ current: "0.1.0", fetchImpl });
      assert.equal(calls, 1);
    });

    it("tag without v prefix returns null", async () => {
      const tag = await checkForUpdate({
        current: "0.4.2",
        fetchImpl: responding(302, "https://github.com/o/r/releases/tag/0.4.3"),
      });
      assert.equal(tag, null);
    });

    it("uses DEFAULT_UPDATE_URL by default", () => {
      assert.equal(DEFAULT_UPDATE_URL, "https://github.com/Alfar0nt/staruml-mcp-server/releases/latest");
    });
  });

  describe("notice text", () => {
    it("cliUpdateLines is exact", () => {
      const cur = "0.4.2";
      const lat = "v0.4.3";
      assert.equal(
        cliUpdateLines(cur, lat),
        `Update available: v0.4.3 (you have 0.4.2)\n` +
          `  npx -y github:Alfar0nt/staruml-mcp-server#v0.4.3 install   # then restart StarUML`
      );
    });

    it("updateNotice is exact", () => {
      const cur = "0.4.2";
      const lat = "v0.4.3";
      assert.equal(
        updateNotice(cur, lat),
        `[server notice] staruml-mcp-server v0.4.3 is available (you have v0.4.2).\n` +
          `Tell the user and ask whether they want to update now. If yes, run:\n` +
          `npx -y github:Alfar0nt/staruml-mcp-server#v0.4.3 install\n` +
          `then restart StarUML manually — the running extension keeps the old version until restart.`
      );
    });
  });
});

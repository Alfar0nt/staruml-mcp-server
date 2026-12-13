import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import {
  parseArgs,
  CliError,
  helpText,
  verdictFor,
  formatDoctorReport,
  compatWarning,
} from "../../src/cli.ts";
import { extensionDir, isWsl, toUnixPath, toWindowsPath } from "../../src/staruml-detect.ts";

test("defaults to serve on port 58321", () => {
  const o = parseArgs([]);
  assert.equal(o.command, "serve");
  assert.equal(o.apiPort, 58321);
  assert.equal(o.debug, false);
});

test("positional commands", () => {
  for (const c of ["serve", "help", "version", "doctor", "install"]) {
    assert.equal(parseArgs([c]).command, c);
  }
});

test("--help and --version flags win", () => {
  assert.equal(parseArgs(["--help"]).command, "help");
  assert.equal(parseArgs(["-v"]).command, "version");
  assert.equal(parseArgs(["doctor", "--help"]).command, "help");
});

test("port forms", () => {
  assert.equal(parseArgs(["--api-port=1234"]).apiPort, 1234);
  assert.equal(parseArgs(["--api-port", "1234"]).apiPort, 1234);
  assert.throws(() => parseArgs(["--api-port=0"]), CliError);
  assert.throws(() => parseArgs(["--api-port=65536"]), CliError);
  assert.throws(() => parseArgs(["--api-port=abc"]), CliError);
  assert.throws(() => parseArgs(["--api-port"]), CliError);
});

test("extension-dir option", () => {
  assert.equal(parseArgs(["--extension-dir=/x/y"]).extensionDir, "/x/y");
  assert.equal(parseArgs(["install", "--extension-dir", "/a/b"]).extensionDir, "/a/b");
});

test("WSL installs to the Windows AppData extension dir", () => {
  const ctx = {
    platform: "linux",
    env: { WSL_DISTRO_NAME: "Debian", STARUML_WINDOWS_APPDATA: "/mnt/c/Users/u/AppData/Roaming" },
    home: "/home/u",
  };
  assert.equal(isWsl(ctx), true);
  assert.equal(
    extensionDir(ctx),
    path.join("/mnt/c/Users/u/AppData/Roaming", "StarUML", "extensions", "user", "staruml-api-server")
  );
  assert.match(extensionDir({ platform: "linux", env: {}, home: "/home/u" }), /\.config\/StarUML/);
  assert.equal(extensionDir(ctx, "/custom/dir"), "/custom/dir");
});

test("--staruml-home never changes the extension install dir", () => {
  const ctx = { platform: "win32", env: { APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, home: "C:\\Users\\u" };
  const o = parseArgs(["--staruml-home=C:\\Program Files\\StarUML"]);
  assert.equal(
    extensionDir(ctx, o.extensionDir),
    path.join("C:\\Users\\u\\AppData\\Roaming", "StarUML", "extensions", "user", "staruml-api-server")
  );
});

test("windows <-> wsl path helpers", () => {
  assert.equal(toUnixPath("C:\\Users\\u\\AppData\\Roaming"), "/mnt/c/Users/u/AppData/Roaming");
  assert.equal(toWindowsPath("/mnt/c/Program Files/StarUML/StarUML.exe"), "C:\\Program Files\\StarUML\\StarUML.exe");
  assert.equal(toUnixPath("/already/unix"), "/already/unix");
});

test("log/staruml/debug options", () => {
  const o = parseArgs(["--debug", "--log-file=/tmp/x.log", "--staruml-home=/opt/s"]);
  assert.equal(o.debug, true);
  assert.equal(o.logFile, "/tmp/x.log");
  assert.equal(o.starumlHome, "/opt/s");
});

test("unknown option/command rejected", () => {
  assert.throws(() => parseArgs(["--nope"]), CliError);
  assert.throws(() => parseArgs(["bogus"]), CliError);
  assert.throws(() => parseArgs(["serve", "doctor"]), CliError);
});

test("help text mentions 6 tools and 6.3.1 target", () => {
  const h = helpText("1.2.3");
  for (const t of [
    "generate_diagram",
    "get_all_diagrams_info",
    "get_current_diagram_info",
    "get_diagram_image_by_id",
    "execute_script",
    "check_diagram_layout",
  ]) assert.ok(h.includes(t), t);
  assert.ok(h.includes("6.3.1"));
});

test("verdictFor warns on untested versions", () => {
  assert.match(verdictFor("6.3.1.0", null), /^OK \(StarUML 6\.3\.1\)/);
  assert.match(verdictFor("6.3.4.0", null), /terdeteksi 6\.3\.4/);
  assert.match(verdictFor("7.0.0", null), /PERINGATAN/);
  assert.match(verdictFor(null, null), /tidak terdeteksi/);
});

test("--no-update-check is parsed and documented", () => {
  assert.equal(parseArgs([]).noUpdateCheck, false);
  assert.equal(parseArgs(["--no-update-check"]).noUpdateCheck, true);
  assert.match(helpText("0.4.3"), /--no-update-check/);
});

test("compatWarning flags StarUML v5 and points at the tracker", () => {
  assert.match(compatWarning("5.1.0.0"), /best-effort/);
  assert.match(compatWarning("5.1.0.0"), /issues/);
  assert.equal(compatWarning("6.3.1"), null);
  assert.equal(compatWarning("8.0.0"), null);
  assert.equal(compatWarning(null), null);
});

test("formatDoctorReport renders the v5 compatibility warning", () => {
  const out = formatDoctorReport({
    os: "win32 x64",
    starumlHome: "C:\\StarUML",
    exeVersion: "5.1.0.0",
    extensionDir: "C:\\ext",
    extensionStatus: { installed: true, packageJson: true, missing: [], different: [] },
    health: { reachable: true, info: { version: "0.4.1", staruml: "5.1.0", port: 58321 } },
    verdict: "PERINGATAN: versi 5.1.0.0 — hanya 6.3.1 yang diuji",
  });
  assert.match(out, /Compatibility\s+: StarUML 5\.1\.0\.0 detected/);
});

test("formatDoctorReport renders verdict and health", () => {
  const out = formatDoctorReport({
    os: "win32 x64",
    starumlHome: "C:\\StarUML",
    exeVersion: "6.3.1.0",
    extensionDir: "C:\\ext",
    extensionStatus: { installed: true, packageJson: true, missing: [], different: [] },
    health: { reachable: true, info: { version: "1.0.0", staruml: "6.3.1", port: 58321 } },
    verdict: "OK (StarUML 6.3.1)",
  });
  assert.match(out, /StarUML install\s+: C:\\StarUML/);
  assert.match(out, /API health\s+: OK/);
  assert.match(out, /Verdict\s+: OK/);
});

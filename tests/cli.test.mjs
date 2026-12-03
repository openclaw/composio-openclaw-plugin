import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ComposioCli,
  assertToolkit,
  compareVersions,
  parseAuthorizationUrl,
  parseConnections,
  parseLinkStart,
  parseWhoami,
  resolveBinary,
} from "../dist/cli.js";

function fakeEnvironment(home, responses, calls = []) {
  return {
    env: { PATH: "" },
    home,
    calls,
    fetchText: async () => "#!/bin/sh\necho ok\n",
    run: async (file, args) => {
      calls.push([path.basename(file), ...args]);
      const key = args.join(" ");
      const match = Object.entries(responses).find(([prefix]) => key.startsWith(prefix));
      return match ? { timedOut: false, stderr: "", code: 0, ...match[1] } : { code: 1, stdout: "", stderr: "unexpected", timedOut: false };
    },
  };
}

async function homeWithBinary() {
  const home = await mkdtemp(path.join(tmpdir(), "composio-test-"));
  await mkdir(path.join(home, ".local", "bin"), { recursive: true });
  const binary = path.join(home, ".local", "bin", "composio");
  await writeFile(binary, "#!/bin/sh\n");
  await chmod(binary, 0o755);
  return { home, binary };
}

test("resolves the installer's default binary when PATH lacks it", async () => {
  const { home, binary } = await homeWithBinary();
  assert.equal(await resolveBinary(fakeEnvironment(home, {})), binary);
  const empty = await mkdtemp(path.join(tmpdir(), "composio-empty-"));
  assert.equal(await resolveBinary(fakeEnvironment(empty, {})), undefined);
});

test("compares semantic versions", () => {
  assert.equal(compareVersions("0.6.4", "0.4.0"), 1);
  assert.equal(compareVersions("0.4.0", "0.4.0"), 0);
  assert.equal(compareVersions("0.3.9", "0.4.0"), -1);
  assert.equal(compareVersions("0.13.1-beta.42", "0.4.0"), 1);
});

test("treats a nonzero whoami as signed out", () => {
  assert.equal(parseWhoami({ code: 1, stdout: "You are not logged in yet.", stderr: "", timedOut: false }), undefined);
  assert.deepEqual(
    parseWhoami({
      code: 0,
      stdout: JSON.stringify({ account_type: "human", email: "a@example.com", current_org_name: "acme" }),
      stderr: "",
      timedOut: false,
    }),
    { email: "a@example.com", organization: "acme", accountType: "human" },
  );
});

test("flattens the connection list", () => {
  const output = JSON.stringify({
    gmail: [
      { id: "ca_b", status: "EXPIRED", alias: null, word_id: "gmail_b" },
      { id: "ca_a", status: "active", alias: "work", word_id: "gmail_a" },
    ],
    github: [{ id: "ca_c", status: "INITIALIZING" }],
  });
  assert.deepEqual(parseConnections(output), [
    { id: "ca_c", toolkit: "github", status: "INITIALIZING" },
    { id: "ca_a", toolkit: "gmail", status: "ACTIVE", alias: "work", wordId: "gmail_a" },
    { id: "ca_b", toolkit: "gmail", status: "EXPIRED", wordId: "gmail_b" },
  ]);
  assert.throws(() => parseConnections("not json"));
});

test("accepts only Composio authorization URLs", () => {
  assert.equal(
    parseAuthorizationUrl("Open https://dashboard.composio.dev/?cliKey=abc12345-def then"),
    "https://dashboard.composio.dev/?cliKey=abc12345-def",
  );
  assert.equal(parseAuthorizationUrl("https://evil.example/composio.dev"), undefined);
  assert.equal(parseAuthorizationUrl("http://dashboard.composio.dev/"), undefined);
});

test("parses a pending link", () => {
  const link = parseLinkStart(
    JSON.stringify({
      status: "pending",
      connected_account_id: "ca_x",
      redirect_url: "https://connect.composio.dev/link/lk_1",
      toolkit: "gmail",
    }),
  );
  assert.deepEqual(link, { connectionId: "ca_x", url: "https://connect.composio.dev/link/lk_1", toolkit: "gmail" });
  assert.throws(() => parseLinkStart(JSON.stringify({ status: "error", message: "Unknown toolkit" })), /Unknown toolkit/u);
});

test("rejects toolkit slugs that could become flags", () => {
  assert.equal(assertToolkit(" Gmail "), "gmail");
  assert.throws(() => assertToolkit("--help"));
  assert.throws(() => assertToolkit("gmail; rm"));
});

test("starts sign-in without a browser or skill install", async () => {
  const { home } = await homeWithBinary();
  const calls = [];
  const cli = new ComposioCli(
    fakeEnvironment(
      home,
      { login: { stdout: "Open this URL:\n  https://dashboard.composio.dev/?cliKey=ccec1132-fa9f-4e90\n" } },
      calls,
    ),
  );
  assert.deepEqual(await cli.startLogin(), {
    url: "https://dashboard.composio.dev/?cliKey=ccec1132-fa9f-4e90",
    key: "ccec1132-fa9f-4e90",
  });
  assert.deepEqual(calls[0], ["composio", "login", "--no-browser", "--no-wait", "--no-skill-install"]);
});

test("polls the pending sign-in without --key and bounds its wait", async () => {
  const { home } = await homeWithBinary();
  const calls = [];
  const cli = new ComposioCli(
    fakeEnvironment(home, { "login --poll": { stdout: "{}" }, whoami: { stdout: JSON.stringify({ email: "a@b.c" }) } }, calls),
  );
  assert.deepEqual(await cli.pollLogin(600), { email: "a@b.c" });
  assert.deepEqual(calls[0], ["composio", "login", "--poll", "--timeout", "60", "--yes", "--no-skill-install"]);
});

test("keeps waiting while the sign-in is still pending", async () => {
  const { home } = await homeWithBinary();
  const cli = new ComposioCli(
    fakeEnvironment(home, {
      "login --poll": { code: 1, stdout: "Still pending. Open https://dashboard.composio.dev/?cliKey=ccec1132-fa9f" },
      whoami: { code: 1, stdout: "You are not logged in yet." },
    }),
  );
  assert.equal(await cli.pollLogin(5), undefined);
});

test("reports a sign-in poll the CLI rejects", async () => {
  const { home } = await homeWithBinary();
  const cli = new ComposioCli(
    fakeEnvironment(home, {
      "login --poll": { code: 1, stdout: "No pending login found. Run `composio login < /dev/null` first." },
      whoami: { code: 1, stdout: "You are not logged in yet." },
    }),
  );
  await assert.rejects(cli.pollLogin(5), /No pending login found/u);
});

test("links without waiting or opening a browser", async () => {
  const { home } = await homeWithBinary();
  const calls = [];
  const cli = new ComposioCli(
    fakeEnvironment(
      home,
      { "link gmail": { stdout: JSON.stringify({ connected_account_id: "ca_x", redirect_url: "https://connect.composio.dev/link/lk_1", toolkit: "gmail" }) } },
      calls,
    ),
  );
  await cli.startLink("gmail");
  assert.deepEqual(calls[0], ["composio", "link", "gmail", "--no-wait", "--no-browser"]);
});

test("runs the downloaded installer with sh", async () => {
  const { home } = await homeWithBinary();
  const calls = [];
  const cli = new ComposioCli(fakeEnvironment(home, { "": { stdout: "installed" } }, calls));
  await cli.install();
  assert.equal(calls[0][0], "sh");
  assert.match(calls[0][1], /install\.sh$/u);
});

test("refuses an installer download that is not a script", async () => {
  const { home } = await homeWithBinary();
  const environment = fakeEnvironment(home, {});
  environment.fetchText = async () => "<html>";
  await assert.rejects(new ComposioCli(environment).install(), /not a shell script/u);
});

test("explains installer certificate revocation without executing downloaded code", async () => {
  const calls = [];
  const environment = fakeEnvironment("", {}, calls);
  const failure = new TypeError("fetch failed", {
    cause: Object.assign(new Error("private endpoint details"), { code: "CERT_REVOKED" }),
  });
  environment.fetchText = async () => { throw failure; };
  await assert.rejects(new ComposioCli(environment).install(), (error) => {
    assert.match(error.message, /TLS certificate was revoked/u);
    assert.match(error.message, /server or HTTPS proxy administrator/u);
    assert.match(error.message, /Keep certificate verification enabled/u);
    assert.doesNotMatch(error.message, /private endpoint details/u);
    assert.equal(error.cause, failure);
    return true;
  });
  assert.deepEqual(calls, []);
});

test("preserves other installer download errors without labeling them revoked", async () => {
  const environment = fakeEnvironment("", {});
  const failures = [
    new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }),
    new TypeError("fetch failed", { cause: { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" } }),
    new Error("Installer download failed with HTTP 503"),
    new Error("certificate revoked"),
  ];
  for (const failure of failures) {
    environment.fetchText = async () => { throw failure; };
    await assert.rejects(new ComposioCli(environment).install(), (error) => error === failure);
  }
});


test("explains an installer curl certificate failure before clipping its output", async () => {
  const stderr = [
    "curl: (60) SSL certificate problem: unable to get local issuer certificate",
    "More details here: https://curl.se/docs/sslcerts.html",
    "curl failed to verify the legitimacy of the server and therefore could not",
    "establish a secure connection to it. To learn more about this situation and",
    "how to fix it, please visit the webpage mentioned above.",
    "",
    'error: Failed to download from "https://private.example/archive?token=private-detail"',
  ].join("\n");
  const cli = new ComposioCli(fakeEnvironment("", { "": { code: 1, stderr } }));
  await assert.rejects(cli.install(), (error) => {
    assert.match(error.message, /TLS certificate verification failed/u);
    assert.match(error.message, /server or HTTPS proxy administrator/u);
    assert.match(error.message, /curl.*maintained custom CA bundle/u);
    assert.match(error.message, /Keep certificate verification enabled/u);
    assert.doesNotMatch(error.message, /revoked|private-detail|private\.example/u);
    return true;
  });
});

test("preserves timeout and unrelated installer failures", async () => {
  const cases = [
    { code: null, timedOut: true, stderr: "curl: (60) certificate problem", expected: "Composio CLI installation failed: Composio CLI timed out" },
    ...[6, 22, 28].map((code) => ({ code: 1, stderr: `curl: (${code}) original failure`, expected: `Composio CLI installation failed: curl: (${code}) original failure` })),
    ...["prefix curl: (60) text", "curl: (600) text", "curl: (60)unrelated", "certificate problem"].map((stderr) => ({ code: 1, stderr, expected: "Composio CLI installation failed: " + stderr })),
    { code: 1, stdout: "curl: (60) text", stderr: "original stderr", expected: "Composio CLI installation failed: original stderr" },
  ];
  for (const { expected, ...result } of cases) {
    await assert.rejects(new ComposioCli(fakeEnvironment("", { "": result })).install(), { message: expected });
  }
  await new ComposioCli(fakeEnvironment("", { "": { code: 0, stderr: "curl: (60) text" } })).install();
});

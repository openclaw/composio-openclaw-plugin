import assert from "node:assert/strict";
import test from "node:test";
import { createHandlers } from "../dist/index.js";

const admin = { source: "session-action", action: { client: { scopes: ["operator.read", "operator.write", "operator.admin"] } } };
const writer = { source: "session-action", action: { client: { scopes: ["operator.read", "operator.write"] } } };

function fakeCli(overrides = {}) {
  const calls = [];
  const cli = {
    calls,
    binary: async () => "/bin/composio",
    version: async () => "0.6.4",
    whoami: async () => ({ email: "a@example.com", organization: "acme", accountType: "human" }),
    install: async () => calls.push("install"),
    startLogin: async () => ({ url: "https://dashboard.composio.dev/?cliKey=abcdefgh", key: "abcdefgh" }),
    pollLogin: async () => undefined,
    logout: async () => calls.push("logout"),
    connections: async () => [{ id: "ca_a", toolkit: "gmail", status: "ACTIVE" }],
    startLink: async (toolkit) => ({ connectionId: "ca_b", url: "https://connect.composio.dev/link/lk_1", toolkit }),
    removeConnection: async (id) => calls.push("remove:" + id),
    ...overrides,
  };
  return cli;
}

test("status shows the account only to administrators", async () => {
  const handlers = createHandlers(fakeCli());
  assert.deepEqual(await handlers.status({}, admin), {
    installed: true,
    version: "0.6.4",
    minimumVersion: "0.6.4",
    supported: true,
    signedIn: true,
    account: { email: "a@example.com", organization: "acme" },
    canManage: true,
  });
  assert.deepEqual(await handlers.status({}, writer), {
    installed: true,
    version: "0.6.4",
    minimumVersion: "0.6.4",
    supported: true,
    canManage: false,
  });
});

test("status reports a missing or outdated CLI", async () => {
  const missing = createHandlers(fakeCli({ binary: async () => undefined, version: async () => undefined }));
  assert.deepEqual(await missing.status({}, admin), {
    installed: false,
    minimumVersion: "0.6.4",
    supported: false,
    canManage: true,
  });
  const old = createHandlers(fakeCli({ version: async () => "0.4.0" }));
  const status = await old.status({}, admin);
  assert.equal(status.supported, false);
  assert.equal(status.signedIn, undefined);
});

test("every mutating or account-revealing operation requires admin", async () => {
  const cli = fakeCli();
  const handlers = createHandlers(cli);
  const cases = [
    ["cli.install", {}],
    ["login.start", {}],
    ["login.poll", { timeoutSeconds: 5 }],
    ["logout", {}],
    ["connections.list", {}],
    ["link.start", { toolkit: "gmail" }],
    ["connection.remove", { connectionId: "ca_a" }],
    ["catalog.list", { offset: 0, limit: 10 }],
    ["app.details", { slug: "gmail" }],
  ];
  for (const [name, input] of cases) {
    await assert.rejects(handlers[name](input, writer), /administrator/u, name);
    await assert.rejects(handlers[name](input, { source: "tool" }), /administrator/u, name);
  }
  assert.deepEqual(cli.calls, []);
});

test("admin operations reach the CLI", async () => {
  const cli = fakeCli();
  const handlers = createHandlers(cli);
  assert.deepEqual(await handlers["link.start"]({ toolkit: "gmail" }, admin), {
    connectionId: "ca_b",
    url: "https://connect.composio.dev/link/lk_1",
    toolkit: "gmail",
  });
  assert.deepEqual(await handlers["connection.remove"]({ connectionId: "ca_a" }, admin), { ok: true });
  assert.deepEqual(await handlers["login.poll"]({ timeoutSeconds: 5 }, admin), { signedIn: false });
  assert.deepEqual(await handlers["login.start"]({}, admin), { url: "https://dashboard.composio.dev/?cliKey=abcdefgh" });
  assert.deepEqual(cli.calls, ["remove:ca_a"]);
});

test("concurrent installs share one installer run", async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let runs = 0;
  const handlers = createHandlers(fakeCli({ install: async () => { runs += 1; await gate; } }));
  const first = handlers["cli.install"]({}, admin);
  const second = handlers["cli.install"]({}, admin);
  release();
  assert.deepEqual(await first, { version: "0.6.4" });
  assert.deepEqual(await second, { version: "0.6.4" });
  assert.equal(runs, 1);
});

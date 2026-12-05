import assert from "node:assert/strict";
import test from "node:test";
import { connectionClient } from "../src/ui/app-connection-client.ts";

const link = "https://connect.composio.dev/link/ln_example";
function fixture({ result, host: override = {} } = {}) {
  const calls = [];
  const host = {
    pluginId: "composio", signal: new AbortController().signal, connection: { canAdmin: true, connected: true },
    async request(method, params) { calls.push({ method, params }); return { ok: true, result }; },
    ...override,
  };
  return { client: connectionClient(host, "session:original", "gmail"), calls };
}

test("an app status read is scoped to its session and toolkit; a link result is not a status", async () => {
  const { client, calls } = fixture({ result: { url: link } });
  assert.equal(await client.status(), "unavailable");
  assert.deepEqual(calls, [{ method: "composio.link.status", params: {
    sessionKey: "session:original", toolkit: "gmail",
  } }]);
  assert.equal(await fixture({ result: { state: "connected" } }).client.status(), "connected");
  assert.equal(await fixture({ result: { state: "ACTIVE" } }).client.status(), "unavailable");
});

test("only a pending card retries a failed status read, up to three consecutive failures", async () => {
  let failing = true;
  const { client } = fixture({ host: { request: async () => {
    if (failing) throw Error("The plugin's MCP server is unavailable.");
    return { ok: true, result: { state: "pending" } };
  } } });
  await assert.rejects(client.status()); // An initial read doesn't claim authorization is pending.
  assert.equal(await client.status(true), "pending");
  assert.equal(await client.status(true), "pending");
  failing = false;
  assert.equal(await client.status(true), "pending");
  failing = true;
  assert.equal(await client.status(true), "pending");
  assert.equal(await client.status(true), "pending");
  await assert.rejects(client.status(true));
});

test("accept only the documented HTTPS Connect Link origin and route", async () => {
  assert.equal(await fixture({ result: { url: link } }).client.start(), link);
  for (const url of ["http://connect.composio.dev/link/ln_x", "https://connect.composio.dev.invalid/link/ln_x",
    "https://other.composio.dev/link/ln_x", "https://evil@connect.composio.dev/link/ln_x", "https://connect.composio.dev:443/link/ln_x",
    "https://connect.composio.dev/redirect", link + "#x", link + "?next=evil", link + "%2f..", link + "\n", "javascript:alert(1)", null]) {
    await assert.rejects(fixture({ result: { url } }).client.start(), /Invalid Composio Connect link/);
  }
});

test("ownership, presentation access and gateway errors fail closed", async () => {
  for (const override of [{ pluginId: "other" }, { connection: { canAdmin: false, connected: true } },
    { connection: { canAdmin: true, connected: false } }, { signal: AbortSignal.abort() }]) {
    const { client, calls } = fixture({ result: { url: link }, host: override });
    await assert.rejects(client.start(), /Permission required/);
    await assert.rejects(client.status(), /Permission required/);
    assert.deepEqual(calls, []);
  }
  const { client } = fixture({ host: { request: async () => ({ ok: false, result: { state: "connected", url: link } }) } });
  await assert.rejects(client.status());
  await assert.rejects(client.start());
});

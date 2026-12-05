import assert from "node:assert/strict";
import test from "node:test";
import { registerLinkActions } from "../dist/link-actions.js";

// Hosted Gmail list (active and initiated) and add shapes, with invented fixture values only.
const list = (active = false, accounts = []) => ({ successful: true, error: null, log_id: "log_1", data: {
  message: active ? "All connections are active" : "status", summary: { total_toolkits: 1, active_connections: active ? 1 : 0, initiated_connections: active ? 0 : 1, failed_connections: 0 }, results: { gmail: { toolkit: "gmail", status: active ? "active" : "initiated", accounts } } } });
const result = (status, extras = {}) => ({ successful: true, data: { results: { gmail: { toolkit: "gmail", status, ...extras } } } });
const url = "https://connect.composio.dev/link/ln_example";
const id = "ca_example";
const add = result("initiated", { connected_account_id: id, redirect_url: url });
function harness() {
  const actions = new Map(), calls = [], replies = [];
  const api = { runtime: { mcp: {
    listTools: async () => ["COMPOSIO_SEARCH_TOOLS", "COMPOSIO_MANAGE_CONNECTIONS"],
    callTool: async (server, name, args, { signal }) => {
      assert.equal(server, "composio"); assert.ok(signal instanceof AbortSignal); calls.push({ name, args });
      const value = replies.shift(); assert.ok(value, "unexpected provider call");
      return { content: [{ type: "text", text: JSON.stringify(value) }] };
    },
  } }, registerGatewayMethod: (id, handler, options) => actions.set(id, { handler, options }) };
  registerLinkActions(api);
  const send = (name, client = { connect: { scopes: ["operator.admin"] }, connId: "c1" }, sessionKey = "agent:main:chat-1", assertHandlerCurrent = () => {}) =>
    actions.get("composio." + name).handler({ params: { sessionKey, toolkit: "gmail" }, client, assertHandlerCurrent });
  return { actions, send, calls, replies };
}
test("remount checks only the requested toolkit; only explicit start can initiate once", async () => {
  const { send, actions, calls, replies } = harness();
  assert.deepEqual([...actions.values()].map(a => a.options), Array(2).fill({ scope: "operator.admin", profileAccess: "required" }));
  replies.push(list());
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "connect" } });
  replies.push(list(), add);
  assert.deepEqual(await send("link.start"), { ok: true, result: { url } });
  assert.deepEqual(calls.map(c => c.args.toolkits[0].action), ["list", "list", "add"]);
  assert.ok(calls.every(c => c.name === "COMPOSIO_MANAGE_CONNECTIONS"));
  assert.deepEqual(calls.at(-1).args, { toolkits: [{ name: "gmail", action: "add" }] });
  assert.equal((await send("link.start")).ok, false);
});


test("an unbound consent attempt cannot be confirmed by toolkit activity", async () => {
  const { send, calls, replies } = harness();
  replies.push(list(), result("initiated", { redirect_url: url }));
  assert.equal((await send("link.start")).ok, true);
  replies.push(list(false), list(true, [{ id, status: "ACTIVE" }]), list(true));
  assert.equal((await send("link.status")).result.state, "pending");
  assert.equal((await send("link.status")).result.state, "unavailable");
  assert.equal((await send("link.status")).result.state, "unavailable");
  assert.equal((await send("link.start")).ok, false);
  assert.deepEqual(calls.map(call => call.args.toolkits[0].action), ["list", "add", "list", "list", "list"]);
});

test("an active toolkit does not verify a different account or expose account metadata", async () => {
  const { send, calls, replies } = harness();
  replies.push(list(), add);
  await send("link.start");
  assert.deepEqual(await send("link.status", undefined, "agent:main:other"), { ok: true, result: { state: "unavailable" } });
  assert.deepEqual(await send("link.status", { connect: { scopes: ["operator.admin"] }, connId: "other" }), { ok: true, result: { state: "unavailable" } });
  assert.equal(calls.length, 2);
  replies.push(list(false));
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "pending" } });
  replies.push(list(true, [{ id: "ca_other", status: "ACTIVE" }]));
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "unavailable" } });
  replies.push(list(true, [{ id: "ca_other", status: "ACTIVE" }, { id, status: "ACTIVE", current_user_info: { email: "secret@example.invalid" } }]));
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "connected" } });
  assert.deepEqual(calls.at(-1).args, { toolkits: [{ name: "gmail", action: "list" }] });
  assert.deepEqual(calls.filter(c => c.args.toolkits?.[0]?.action === "add").length, 1);
});

test("the hosted add account binds authorization to that row without exposing it", async () => {
  const { send, replies } = harness();
  replies.push(list(), { successful: true, error: null, log_id: "log_2", data: { results: { gmail: {
    toolkit: "gmail", status: "initiated", redirect_url: url, instruction: "Open the link",
    accounts: [{ id, status: "INITIATED", is_default: true, account_type: "fixture" }],
  } } } });
  assert.deepEqual(await send("link.start"), { ok: true, result: { url } });
  replies.push(list(true, [{ id: "ca_other", status: "ACTIVE" }]));
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "unavailable" } });
  replies.push(list(true), list(true, [{ id, status: "active", is_default: true, user_info: {}, account_type: "fixture" }]));
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "pending" } });
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "connected" } });
});

test("refuse active-before-click and unrecognized hosted responses without a duplicate add", async () => {
  const { send, calls, replies } = harness();
  replies.push(list(true));
  assert.equal((await send("link.start")).ok, false);
  assert.equal(calls.length, 1);
  replies.push(list(), { successful: true, data: { authorization: url, status: "ACTIVE" }, raw: "do not repeat" });
  assert.deepEqual(await send("link.start"), { ok: false, error: "Could not verify this app connection." });
  assert.equal((await send("link.start")).ok, false);
  assert.equal(calls.length, 3);
});

for (const [label, hosted] of [
  ["partial failure", { ...add, error: "sensitive error" }],
  ["other toolkit", { successful: true, data: { results: { gmail: { toolkit: "other", status: "initiated", redirect_url: url } } } }],
  ["untrusted URL", result("initiated", { redirect_url: "https://composio.dev.evil.invalid/link/x" })],
  ["duplicate toolkit result", { successful: true, data: { results: { gmail: add.data.results.gmail, github: add.data.results.gmail } } }],
]) {
  test(label + " never leaks a link or other provider output", async () => {
    const { send, replies } = harness();
    replies.push(list(), hosted);
    assert.deepEqual(await send("link.start"), { ok: false, error: "Could not verify this app connection." });
  });
}

test("non-admin or expired calls cannot dispatch any connection operation", async () => {
  const { send, calls } = harness();
  for (const name of ["link.status", "link.start"]) {
    assert.equal((await send(name, { connId: "viewer", connect: { scopes: ["operator.read"] } })).ok, false);
    assert.equal((await send(name, undefined, undefined, () => { throw Error("expired"); })).ok, false);
  }
  assert.deepEqual(calls, []);
});

test("status reads the exact toolkit and never depends on search relevance", async () => {
  const { send, calls, replies } = harness();
  replies.push(list());
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "connect" } });
  replies.push(list(true, [{ id: "ca_existing", status: "ACTIVE" }]));
  assert.deepEqual(await send("link.status"), { ok: true, result: { state: "connected" } });
  assert.deepEqual(calls.map(c => [c.name, c.args]), Array(2).fill(["COMPOSIO_MANAGE_CONNECTIONS", { toolkits: [{ name: "gmail", action: "list" }] }]));
  replies.push({ successful: true, data: { results: { agent_mail: { toolkit: "agent_mail", status: "active", accounts: [] } } } });
  assert.equal((await send("link.status")).ok, false);
});

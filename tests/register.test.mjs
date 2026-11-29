import assert from "node:assert/strict";
import test from "node:test";
import plugin from "../dist/index.js";
import { COMPOSIO_CONTEXT } from "../dist/context.js";

function fakeApi() {
  const hooks = [];
  const actions = [];
  const tools = [];
  return {
    hooks,
    actions,
    tools,
    api: {
      id: "composio",
      on: (name, handler, options) => hooks.push({ name, handler, options }),
      registerService: () => {},
      registerTool: (tool) => tools.push(tool),
      registerCommand: () => {},
      session: { controls: { registerSessionAction: (action) => actions.push(action) } },
    },
  };
}

test("registers the prompt hook and session actions without agent tools", () => {
  const { api, hooks, actions, tools } = fakeApi();
  plugin.register(api);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].name, "before_prompt_build");
  assert.deepEqual(hooks[0].options, { requiresToolAuthority: true });
  assert.deepEqual(tools, []);
  assert.deepEqual(actions.map((action) => action.id).sort(), [
    "app.details",
    "catalog.list",
    "cli.install",
    "connection.remove",
    "connections.list",
    "link.start",
    "login.poll",
    "login.start",
    "logout",
    "status",
  ]);
});

test("adds routing context only when exec is allowed", () => {
  const { api, hooks } = fakeApi();
  plugin.register(api);
  const hook = hooks[0].handler;
  let asserted = 0;
  const allowed = { toolAuthority: { allows: (tool) => tool === "exec", assertActive: () => (asserted += 1) } };
  assert.deepEqual(hook({}, allowed), { prependContext: COMPOSIO_CONTEXT });
  assert.equal(asserted, 1);
  assert.equal(hook({}, { toolAuthority: { allows: () => false, assertActive: () => {} } }), undefined);
  assert.equal(hook({}, {}), undefined);
});

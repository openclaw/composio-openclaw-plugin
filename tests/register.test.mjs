import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import plugin from "../dist/index.js";
import { getToolPluginMetadata } from "openclaw/plugin-sdk/tool-plugin";

const read = async (file) => JSON.parse(await readFile(new URL("../" + file, import.meta.url)));

function register() {
  const calls = { hooks: [], tools: [], other: [] };
  const record = (name) => (...args) => { calls.other.push(name); return args; };
  plugin.register({
    id: "composio",
    pluginConfig: {},
    on: (name) => calls.hooks.push(name),
    registerTool: (tool, options) => calls.tools.push({ tool, options }),
    registerService: record("service"),
    registerGatewayMethod: record("gateway method"),
    registerCommand: record("command"),
    session: { controls: { registerSessionAction: record("session action"), registerControlUiDescriptor: record("inline view") } },
  });
  return calls;
}

test("registers one display tool, its inline descriptor, and no hooks or services", async () => {
  const { hooks, tools, other } = register();
  assert.deepEqual(hooks, []);
  assert.deepEqual(other, ["inline view", "gateway method", "gateway method"]);
  assert.equal(tools.length, 1);
  assert.notEqual(tools[0].options?.optional, true);
  const manifest = await read("openclaw.plugin.json");
  assert.deepEqual(manifest.contracts.tools, ["composio_app_connection"]);
  assert.deepEqual(getToolPluginMetadata(plugin).tools.map((tool) => tool.name), manifest.contracts.tools);
});

test("the published tool describes its own action without directing catalog discovery", () => {
  const [{ description }] = getToolPluginMetadata(plugin).tools;
  assert.doesNotMatch(description, /ClawHub|official plugin|message tool/i);
  assert.match(description, /right after the Composio plugin is installed/i);
  assert.match(description, /never starts authentication/i);
  assert.match(description, /do not announce/i);
});

test("the manifest declares Composio's MCP server with OAuth and nothing that carries a credential", async () => {
  const manifest = await read("openclaw.plugin.json");
  assert.deepEqual(manifest.mcpServers, {
    composio: { url: "https://connect.composio.dev/mcp", transport: "streamable-http", auth: "oauth" },
  });
});

test("package, manifest and bundled skill carry the same version", async () => {
  const { version } = await read("package.json");
  assert.equal((await read("openclaw.plugin.json")).version, version);
  const skill = await readFile(new URL("../skills/composio/SKILL.md", import.meta.url), "utf8");
  assert.match(skill, new RegExp('^  version: "' + version.replaceAll(".", "\\.") + '"$', "mu"));
});

test("nothing shipped mentions or drives the Composio CLI", async () => {
  const manifest = await read("openclaw.plugin.json");
  const shipped = [
    "README.md", "package.json", "openclaw.plugin.json", "skills/composio/SKILL.md",
    "skills/composio/references/safety.md", "dist/index.js", manifest.controlUi.entry,
  ];
  for (const file of shipped) {
    const text = await readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.doesNotMatch(text, /\bCLI\b|composio\.dev\/install|composio (login|whoami|upgrade|link|execute)\b|child_process/u, file);
  }
});

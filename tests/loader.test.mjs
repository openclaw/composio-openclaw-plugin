import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);

test("the pinned OpenClaw loader accepts the real built entry without conversation access", async (t) => {
  // Avoid the developer's running Gateway, config, credentials, CLI and state database.
  const scratch = path.join(root, ".openclaw/tmp");
  await mkdir(scratch, { recursive: true });
  const home = await mkdtemp(path.join(scratch, "composio-loader-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  // Inspect an isolated distribution, never mount the source checkout.
  const bundle = path.join(home, "extensions/composio");
  await mkdir(bundle, { recursive: true });
  for (const file of ["package.json", "openclaw.plugin.json", "dist", "assets", "skills"]) {
    await cp(path.join(root, file), path.join(bundle, file), { recursive: true });
  }
  const config = path.join(home, "openclaw.json");
  const tmp = path.join(home, "tmp");
  await mkdir(tmp);
  await writeFile(config, JSON.stringify({
    plugins: { allow: ["composio"], entries: { composio: { enabled: true } } },
  }));
  const { stdout } = await run(process.execPath, [
    path.join(root, "node_modules/openclaw/openclaw.mjs"),
    "plugins", "inspect", "composio", "--runtime", "--json",
  ], {
    cwd: home,
    env: { HOME: home, PATH: path.dirname(process.execPath), TMPDIR: tmp,
      OPENCLAW_STATE_DIR: home, OPENCLAW_CONFIG_PATH: config, OPENCLAW_DISABLE_COMPILE_CACHE: "1" },
    timeout: 90_000,
  });
  const result = JSON.parse(stdout);
  assert.equal(result.plugin.imported, true);
  assert.equal(result.plugin.status, "loaded");
  assert.deepEqual(result.plugin.toolNames, ["composio_app_connection"]);
  assert.deepEqual(result.typedHooks, []);
  assert.deepEqual(result.customHooks, []);
  assert.deepEqual(result.diagnostics.filter(({ level }) => level === "error"), []);
  // This copied artifact intentionally has no registry provenance. Require the
  // real loader to say so, rather than granting trust or hiding other warnings.
  const warnings = result.diagnostics.filter(({ level }) => level === "warn");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].pluginId, "composio");
  assert.match(warnings[0].message, /reason=record-missing/u);
});

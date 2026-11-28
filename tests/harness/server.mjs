// Visual QA harness: serves the built page with a fake Control UI host.
// Read-only operations use the real Composio CLI; account-changing operations are simulated.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ComposioCli } from "../../dist/cli.js";
import { createHandlers } from "../../dist/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.env.PORT ?? 4317);
const admin = { source: "session-action", action: { client: { scopes: ["operator.read", "operator.write", "operator.admin"] } } };
const cli = new ComposioCli();
const real = createHandlers(cli);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FIXTURE_CONNECTIONS = [
  { id: "ca_gmail1", toolkit: "gmail", status: "ACTIVE", wordId: "gmail_almida-filar" },
  { id: "ca_gcal1", toolkit: "googlecalendar", status: "ACTIVE", wordId: "googlecalendar_bright-oak" },
  { id: "ca_gh1", toolkit: "github", status: "ACTIVE", alias: "work", wordId: "github_quiet-river" },
  { id: "ca_slack1", toolkit: "slack", status: "EXPIRED", wordId: "slack_toxic-paik" },
  { id: "ca_notion1", toolkit: "notion", status: "INITIALIZING", wordId: "notion_soft-hill" },
];

function scenarioStatus(scenario) {
  const base = { installed: true, version: "0.6.4", minimumVersion: "0.6.4", supported: true, canManage: true, signedIn: true, account: { email: "josh@example.com", organization: "acme_workspace" } };
  switch (scenario) {
    case "missing": return { installed: false, minimumVersion: "0.6.4", supported: false, canManage: true };
    case "outdated": return { installed: true, version: "0.4.0", minimumVersion: "0.6.4", supported: false, canManage: true };
    case "signedout": return { ...base, signedIn: false, account: undefined };
    case "viewer": return { installed: true, version: "0.6.4", minimumVersion: "0.6.4", supported: true, canManage: false };
    default: return base;
  }
}

async function handle(scenario, actionId, payload) {
  await sleep(scenario === "slow" ? 1500 : 250);
  const connections = scenario === "empty" ? [] : FIXTURE_CONNECTIONS;
  switch (actionId) {
    case "status": return JSON.parse(JSON.stringify(scenarioStatus(scenario)));
    case "connections.list": return { connections };
    case "catalog.list": return await real["catalog.list"](payload, admin);
    case "app.details": return await real["app.details"](payload, admin);
    case "login.start": return { url: "https://dashboard.composio.dev/?cliKey=harness" };
    case "login.poll": await sleep(4000); return { signedIn: false };
    case "link.start": return { connectionId: "ca_new", url: "https://connect.composio.dev/link/lk_harness", toolkit: payload.toolkit };
    case "cli.install": await sleep(3000); return { version: "0.6.4" };
    case "logout": case "connection.remove": return { ok: true };
    default: throw new Error("Unknown action " + actionId);
  }
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  try {
    if (request.method === "POST" && url.pathname === "/rpc") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const { actionId, payload, scenario } = JSON.parse(body);
      try {
        const result = await handle(scenario, actionId, payload);
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result }));
      } catch (error) {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
      }
      return;
    }
    const file = url.pathname === "/" ? "tests/harness/index.html" : url.pathname.slice(1);
    const resolved = path.resolve(root, file);
    if (!resolved.startsWith(root)) throw new Error("outside root");
    const type = resolved.endsWith(".js") || resolved.endsWith(".mjs") ? "text/javascript" : resolved.endsWith(".css") ? "text/css" : "text/html";
    const data = await readFile(resolved);
    response.writeHead(200, { "content-type": type }).end(data);
  } catch {
    response.writeHead(404).end("not found");
  }
}).listen(port, "127.0.0.1", () => console.log("harness on http://127.0.0.1:" + port));

// Offline harness: only fixture data and the local plugin's built bundle are served.
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const files = /^\/(?:openclaw\.plugin\.json|(?:dist\/control-ui|assets|tests\/harness)\/[\w./-]+)$/;
const types = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

export async function createHarnessServer(
  styles = process.env.OPENCLAW_CONTROL_UI_STYLES,
  assets = process.env.OPENCLAW_CONTROL_UI_ASSETS,
) {
  // Serve only the actual host rules used by this fixture (including components.css imports).
  // The older prebuilt chunk still hard-codes a 15px card radius; current source uses --composer-radius.
  const references = new Map();
  if (styles)
    for (const file of [
      "styles/base.css",
      "styles/layout.mobile.css",
      "styles/components.css",
      "components/solid/connect-command.css",
      "components/solid/icon-button.css",
    ]) {
      references.set("/reference/" + file, path.resolve(styles, "..", file));
    }
  if (!styles && assets) {
    const names = await readdir(assets);
    for (const stem of ["control-ui-connection"]) {
      const file = names.find((n) => n.startsWith(stem + "-") && n.endsWith(".css"));
      if (!file) throw Error("Missing built host stylesheet: " + stem);
      references.set("/reference/" + stem + ".css", path.join(assets, file));
    }
  }
  // A run proves one bundle. Rebuilding the plugin concurrently must not mix a new manifest
  // with an old page or make a mid-test reload miss a just-cleaned dist file.
  // An extracted npm pack artifact can be exercised directly, without installing it.
  const pluginRoot = process.env.PLUGIN_PACKAGE_ROOT ?? root;
  const manifest = await readFile(path.join(pluginRoot, "openclaw.plugin.json"));
  const { controlUi } = JSON.parse(manifest);
  const snapshot = new Map([["/openclaw.plugin.json", manifest]]);
  for (const name of [controlUi.entry, ...controlUi.styles]) {
    if (!name.startsWith("dist/control-ui/") || name.includes("..")) throw Error("Unexpected built asset path");
    snapshot.set("/" + name, await readFile(path.join(pluginRoot, name)));
  }
  console.log("Harness bundle: " + JSON.parse(manifest).version + " " + controlUi.entry);
  return createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      const name = pathname === "/" ? "/tests/harness/index.html" : pathname;
      const file = references.get(name) ?? (files.test(name) ? path.resolve(root, "." + name) : undefined);
      if (!file) return response.writeHead(404).end();
      const data = snapshot.get(name) ?? (await readFile(file));
      response
        .writeHead(200, {
          "content-type": types[path.extname(file)] ?? "application/octet-stream",
          // Previews must never contact a real app or Composio service, even for images.
          "content-security-policy":
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'",
        })
        .end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createHarnessServer();
  server.listen(Number(process.env.PORT ?? 4317), "127.0.0.1", () =>
    console.log("harness on http://127.0.0.1:" + server.address().port),
  );
}

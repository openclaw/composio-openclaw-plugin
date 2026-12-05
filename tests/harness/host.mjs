import { fixtures } from "./fixtures.mjs";
const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "light" ? "light" : "dark";
Object.assign(document.documentElement.dataset, { theme, themeMode: theme });
async function style(href) {
  const node = document.createElement("link");
  node.rel = "stylesheet";
  node.href = href;
  const loaded = new Promise((resolve, reject) => {
    node.onload = resolve;
    node.onerror = () => reject(Error("Missing stylesheet " + href));
  });
  document.head.append(node);
  await loaded;
}
if (params.has("reference")) {
  document.documentElement.dataset.reference = "true";
  const sheets =
    params.get("reference") === "source"
      ? ["styles/base", "styles/layout.mobile", "styles/components"]
      : ["control-ui-connection"];
  for (const sheet of sheets) await style("/reference/" + sheet + ".css");
}
const manifest = await (await fetch("/openclaw.plugin.json")).json();
for (const sheet of manifest.controlUi.styles) await style("/" + sheet);
const plugin = (await import("/" + manifest.controlUi.entry)).default;
const gateway = fixtures(params.get("scenario") ?? "signedout");
const pages = new Map();
const lifetime = new AbortController();
const subscriptions = new Set();
const notify = () => { for (const callback of subscriptions) callback(); };
const host = {
  apiVersion: 1,
  pluginId: "composio",
  basePath: "",
  locale: "en",
  signal: lifetime.signal,
  get connection() {
    return {
      connected: gateway.state.connected,
      canRead: true,
      canWrite: true,
      canGrant: true,
      canAdmin: gateway.state.admin,
      assistantAgentId: null,
    };
  },
  request: gateway.request,
  onEvent: () => () => {},
  subscribe(callback) { subscriptions.add(callback); return () => subscriptions.delete(callback); },
  navigation: { openPage() {}, pageHref: () => "#" },
  ui: {
    registerPage(view) {
      pages.set(view.id, view);
      return () => pages.delete(view.id);
    },
    registerNavigation: () => () => {},
    invalidate() {},
  },
};
plugin.activate(host);
const page = pages.get("composio").mount(document.getElementById("app"), {
  host, signal: lifetime.signal, props: {}, presented: true,
});
window.__harness = {
  host,
  gateway,
  page,
  setSignedIn(value) { gateway.state.signedIn = value; },
  setConnected(value) { gateway.state.connected = value; notify(); },
  setAdmin(value) { gateway.state.admin = value; notify(); },
};

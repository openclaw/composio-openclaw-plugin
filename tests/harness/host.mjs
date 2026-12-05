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
const pages = new Map(), views = new Map();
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
  navigation: {
    openPage({ id }) {
      if (!pages.has(id)) throw Error("Unregistered plugin page");
      inline?.dispose();
      page = pages.get(id).mount(container, { ...context, props: {} });
    },
    pageHref: ({ id }) => "/plugin?plugin=composio&id=" + encodeURIComponent(id),
  },
  ui: {
    registerInlineView(view) {
      views.set(view.id, view);
      return () => views.delete(view.id);
    },
    registerPage(view) {
      pages.set(view.id, view);
      return () => pages.delete(view.id);
    },
    registerNavigation: () => () => {},
    invalidate() {},
  },
};
plugin.activate(host);
const container = document.getElementById("app");
let page, inline;
const props = { sessionKey: "agent:main:fixture", toolCallId: "tool_call:fixture:1", toolName: "composio_app_connection", payload: { slug: "gmail", name: "Gmail" } };
const context = { host, signal: lifetime.signal, presented: true, props };
function mountCard(override = {}) {
  inline?.dispose();
  inline = views.get("app-connection").mount(container, { ...context, props: { ...props, ...override } });
}
if (params.has("card")) mountCard();
else page = pages.get("composio").mount(container, { ...context, props: {} });
window.__harness = {
  mountCard,
  disposeCard() { inline.dispose(); },
  host,
  gateway,
  page,
  setSignedIn(value) { gateway.state.signedIn = value; },
  setConnected(value) { gateway.state.connected = value; notify(); },
  setAdmin(value) { gateway.state.admin = value; notify(); },
};

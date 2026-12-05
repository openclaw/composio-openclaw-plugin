import type { ControlUiHost } from "openclaw/plugin-sdk/control-ui";
import { isToolkitSlug } from "../directory.js";
import { connectionClient, type LinkState } from "./app-connection-client.js";
import { connectionRow } from "./connection-row.js";
import { presentation, type Authorization } from "./connection-presentation.js";
import { el } from "./dom.js";
import "./app-connection.css";

type Mount = Parameters<ControlUiHost["ui"]["registerInlineView"]>[0]["mount"];
type Context = Parameters<Mount>[1];
type App = { slug: string; name: string };
type State = LinkState | "checking" | "denied";
const POLL_MS = 4_000, MAX_WAIT_MS = 10 * 60_000;
function identity(context: Context): App | undefined {
  const { payload, toolCallId, toolName, sessionKey } = context.props;
  if (context.host.pluginId !== "composio" || toolName !== "composio_app_connection" ||
      typeof toolCallId !== "string" || !toolCallId.trim() || typeof sessionKey !== "string" || !sessionKey.trim() ||
      !payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length !== 2) return;
  const { slug, name } = payload;
  if (isToolkitSlug(slug) && typeof name === "string" && name.trim() === name && name.length > 0 && name.length <= 80 && !/[\p{C}<>@]|:\/\//u.test(name)) return { slug, name };
}
function reject(context: Context) {
  const error = Error("Invalid Composio app connection view.");
  if (!context.reportError) throw error;
  context.reportError(error);
}

// A noreferrer/noopener open can return null even when it succeeded. If the browser
// won't confirm the automatic launch, retain the validated URL for an explicit click.
function openAuthorization(url: string): boolean {
  try { return window.open(url, "_blank", "noopener,noreferrer") !== null; }
  catch { return false; }
}

export const mountAppConnection: Mount = (container, context) => {
  const app = identity(context);
  if (!app) return reject(context);
  const { host, props } = context;
  const client = connectionClient(host, props.sessionKey, app.slug);
  const life = new AbortController();
  const { signal } = life;
  const frame = el("div", undefined, "cmp-connection-frame");
  // A skeleton in the card's own shape: the settled row replaces it without moving the chat.
  const checking = el("div", undefined, "card cmp-connection cmp-connection--checking");
  checking.setAttribute("role", "status");
  checking.setAttribute("aria-busy", "true");
  checking.setAttribute("aria-label", "Checking connection status");
  const lines = el("span", undefined, "cmp-skeleton__lines");
  lines.append(el("span", undefined, "cmp-skeleton cmp-skeleton--title"), el("span", undefined, "cmp-skeleton cmp-skeleton--status"));
  checking.append(el("span", undefined, "cmp-skeleton cmp-skeleton--chip"), lines, el("span", undefined, "cmp-skeleton cmp-skeleton--action"));
  const preamble = el("p", undefined, "cmp-connection__preamble");
  let problem = "";
  let row: ReturnType<typeof connectionRow> | undefined;
  let presented = context.presented, generation = 0;
  let state: State = "checking";
  let flow: Authorization | undefined;
  let deadline: number | undefined, timer: number | undefined, expired = false;
  let reading = false, queued = false;
  let admin = host.connection.canAdmin, connected = host.connection.connected;
  const authorized = () => !signal.aborted && !host.signal.aborted && presented && host.connection.canAdmin && host.connection.connected;
  const visible = () => authorized() && !document.hidden;

  function stopWait() {
    window.clearTimeout(timer);
    window.clearTimeout(deadline);
    deadline = undefined;
    flow = undefined;
  }
  function render() {
    if (signal.aborted) return;
    if (state === "signed-out" || (state === "checking" && !authorized())) {
      frame.remove();
      return;
    }
    const view = state === "checking" ? undefined : presentation(app!.name, state, flow);
    const sentence = view ? (state === "unavailable" && problem ? problem : view.preamble) : "";
    if (preamble.textContent !== sentence) preamble.textContent = sentence;
    if (!view) {
      frame.replaceChildren(preamble, checking);
    } else {
      row ??= connectionRow(app!, act);
      row.update(view, authorized());
      if (frame.lastChild !== row.element) frame.replaceChildren(preamble, row.element);
    }
    if (frame.parentNode !== container) container.replaceChildren(frame);
  }
  function act() {
    if (!visible() || state === "signed-out" || state === "checking" || state === "denied") return;
    const view = presentation(app!.name, state, flow);
    if (view.disabled) return;
    switch (view.action) {
      case "start": void start(); break;
      case "refresh": refresh(); break;
      case "manage": host.navigation.openPage({ id: "composio" }); break;
      case "open":
        if (flow?.url) {
          // A direct gesture can retry the same link; never request another one.
          openAuthorization(flow.url);
          flow.opened = true;
          render();
        }
        break;
    }
  }
  function armDeadline() {
    if (deadline !== undefined || expired) return;
    deadline = window.setTimeout(() => {
      ++generation;
      stopWait();
      expired = true;
      state = "unavailable";
      problem = "Authorization timed out before the connection could be verified.";
      render();
    }, MAX_WAIT_MS);
  }
  async function start() {
    if (!visible() || flow || (state !== "connect" && state !== "reconnect")) return;
    const current: Authorization = { opened: false };
    const until = Date.now() + MAX_WAIT_MS;
    ++generation;
    flow = current;
    expired = false;
    armDeadline();
    problem = "";
    render();
    try {
      const url = await client.start();
      if (flow !== current || !authorized()) return;
      if (Date.now() >= until) throw Error("Authorization timed out");
      current.url = url; // connectionClient has already validated the exact HTTPS origin and route.
      if (visible() && navigator.userActivation?.isActive !== false) current.opened = openAuthorization(url);
    } catch {
      if (flow !== current || !authorized()) return;
      stopWait();
      state = "unavailable";
      problem = "OpenClaw couldn't verify the authorization request.";
      render();
      return;
    }
    render();
    refresh(); // Only a status read can change this card to Connected.
  }
  function refresh() {
    window.clearTimeout(timer);
    if (!visible() || (flow && !flow.url)) return;
    if (reading) { queued = true; return; }
    reading = true;
    const ticket = generation;
    const current = () => ticket === generation && visible();
    void client.status(state === "pending" || Boolean(flow?.url)).then((next) => {
      if (!current()) return;
      state = next;
      if (next === "connected" || next === "signed-out" || next === "unavailable" || next === "reconnect") {
        stopWait();
        problem = "";
      } else if (next === "pending" || flow) armDeadline();
      else stopWait();
    }).catch(() => {
      if (current()) { stopWait(); state = "unavailable"; }
    }).finally(() => {
      reading = false;
      if (signal.aborted) return;
      render();
      if (queued) { queued = false; refresh(); }
      else if (visible() && !expired && (state === "pending" || flow?.url)) timer = window.setTimeout(refresh, POLL_MS);
    });
  }
  function reset() {
    ++generation;
    stopWait();
    expired = false;
    problem = "";
    state = !admin ? "denied" : !connected ? "unavailable" : "checking";
    render();
    refresh();
  }
  const unsubscribe = host.subscribe(() => {
    if (admin !== host.connection.canAdmin || connected !== host.connection.connected) {
      ({ canAdmin: admin, connected } = host.connection);
      reset();
    }
  });
  function dispose() {
    if (signal.aborted) return;
    life.abort();
    unsubscribe();
    stopWait();
    frame.remove();
  }
  context.signal.addEventListener("abort", dispose, { signal, once: true });
  host.signal.addEventListener("abort", dispose, { signal, once: true });
  document.addEventListener("visibilitychange", refresh, { signal });
  window.addEventListener("focus", refresh, { signal });
  if (host.signal.aborted || context.signal.aborted) { dispose(); return; }
  reset();
  return {
    update(next: Context) {
      const nextApp = identity(next);
      if (next.host !== host || next.props.toolCallId !== props.toolCallId || next.props.sessionKey !== props.sessionKey ||
          nextApp?.slug !== app.slug || nextApp?.name !== app.name) { dispose(); return reject(next); }
      if (presented !== next.presented) { presented = next.presented; reset(); }
    },
    dispose,
  };
};

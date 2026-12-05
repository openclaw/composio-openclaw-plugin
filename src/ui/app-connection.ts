import type { ControlUiHost } from "openclaw/plugin-sdk/control-ui";
import { isToolkitSlug } from "../directory.js";
import { connectionClient, type LinkState } from "./app-connection-client.js";
import { connectionButton, connectionRow } from "./connection-row.js";
import { el } from "./dom.js";
import "./app-connection.css";

type Mount = Parameters<ControlUiHost["ui"]["registerInlineView"]>[0]["mount"];
type Context = Parameters<Mount>[1];
type App = { slug: string; name: string };
type State = LinkState | "checking" | "denied";
const POLL_MS = 4_000, MAX_WAIT_MS = 10 * 60_000;
const LABEL = { connect: "Not connected", reconnect: "Needs reconnecting", connected: "Connected", pending: "Waiting for authorization" };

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

/** Reserve the tab inside the activation gesture, then navigate it only after validating the reply. */
function reserveTab(): Window | null {
  let tab: Window | null = null;
  try {
    tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    return tab;
  } catch {
    tab?.close();
    return null; // The explicit Reopen button still works in popup-restricting browsers.
  }
}

export const mountAppConnection: Mount = (container, context) => {
  const app = identity(context);
  if (!app) return reject(context);
  const { host, props } = context;
  const client = connectionClient(host, props.sessionKey, app.slug);
  const life = new AbortController();
  const { signal } = life;
  const frame = el("div", undefined, "cmp-connection-frame");
  const notice = el("span", undefined, "cmp-connection__status");
  notice.setAttribute("role", "status");
  const alert = el("span", undefined, "cmp-connection__error");
  alert.setAttribute("role", "alert");
  let row: ReturnType<typeof connectionRow> | undefined;
  let presented = context.presented, generation = 0;
  let state: State = "checking";
  let flow: { tab: Window | null; url?: string } | undefined;
  let deadline: number | undefined, timer: number | undefined, expired = false;
  let reading = false, queued = false;
  let admin = host.connection.canAdmin, connected = host.connection.connected;
  const authorized = () => !signal.aborted && !host.signal.aborted && presented && host.connection.canAdmin && host.connection.connected;
  const visible = () => authorized() && !document.hidden;

  function stopWait() {
    window.clearTimeout(timer);
    window.clearTimeout(deadline);
    deadline = undefined;
    if (flow?.tab && !flow.url && !flow.tab.closed) flow.tab.close();
    flow = undefined;
  }
  function render() {
    if (signal.aborted) return;
    if (state === "checking" || state === "signed-out") {
      frame.remove(); // No app artwork or hidden Connect action before an authorized read.
      return;
    }
    if (state === "denied" || state === "unavailable") {
      notice.textContent = state === "denied" ? "Permission required" : "Connection status unavailable";
      frame.replaceChildren(notice, ...(state === "unavailable" && authorized()
        ? [connectionButton("Check status", refresh, "secondary")] : []), alert);
    } else {
      row ??= connectionRow(app!);
      const mode = flow ? "pending" : state;
      const buttons = [];
      if (mode === "connect" || mode === "reconnect") buttons.push(connectionButton(mode === "connect" ? "Connect" : "Reconnect", (event) => {
        if (event.isTrusted) void start();
      }));
      if (flow?.url) buttons.push(connectionButton("Reopen authorization", (event) => {
        if (event.isTrusted && visible() && flow?.url) window.open(flow.url, "_blank", "noopener,noreferrer");
      }, "secondary"));
      if (mode === "pending" && expired) buttons.push(connectionButton("Check status", refresh, "secondary"));
      row.setStatus(LABEL[mode], mode === "connected" ? "success" : mode === "pending" && !expired ? "busy" : "normal", mode === "connect");
      row.setActions(buttons);
      if (frame.firstChild !== row.element) frame.replaceChildren(row.element, alert);
    }
    if (frame.parentNode !== container) container.replaceChildren(frame);
  }
  function armDeadline() {
    if (deadline !== undefined || expired) return;
    deadline = window.setTimeout(() => {
      ++generation;
      stopWait();
      expired = true;
      state = "unavailable";
      alert.textContent = "Authorization timed out. Check status before trying again.";
      render();
    }, MAX_WAIT_MS);
  }
  async function start() {
    if (!visible() || flow || (state !== "connect" && state !== "reconnect")) return;
    const current = { tab: reserveTab(), url: undefined as string | undefined };
    const until = Date.now() + MAX_WAIT_MS;
    ++generation;
    flow = current;
    expired = false;
    armDeadline();
    alert.textContent = "";
    render();
    try {
      const url = await client.start();
      // Opening a new tab can hide this document. It must not invalidate its own launch.
      if (flow !== current || !authorized()) return;
      if (Date.now() >= until) throw Error("Authorization timed out");
      if (current.tab && !current.tab.closed) current.tab.location.replace(url);
      current.url = url;
    } catch {
      if (flow !== current || !authorized()) return;
      stopWait();
      state = "unavailable";
      alert.textContent = "Could not verify authorization. Check status before trying again.";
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
    void client.status().then((next) => {
      if (!current()) return;
      state = next;
      if (next === "connected" || next === "signed-out" || next === "unavailable" || next === "reconnect") {
        stopWait();
        alert.textContent = "";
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
    alert.textContent = "";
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

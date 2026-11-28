import { defineControlUiPlugin, type ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import { createFeatureClient, type FeatureClientContract, type FeatureOutput } from "openclaw/plugin-sdk/feature-contract";
import type { contract } from "./contract.js";
import "./control-ui.css";

const browserContract = {
  pluginId: "composio",
  operations: {
    status: { kind: "query" },
    "cli.install": { kind: "action" },
    "login.start": { kind: "action" },
    "login.poll": { kind: "action" },
    logout: { kind: "action" },
    "connections.list": { kind: "query" },
    "link.start": { kind: "action" },
    "connection.remove": { kind: "action" },
  },
} satisfies FeatureClientContract<typeof contract>;

type Status = FeatureOutput<typeof contract, "status">;
type Connection = FeatureOutput<typeof contract, "connections.list">["connections"][number];
type Tab = "settings" | "connections";

const PAGE_ID = "composio";
const AUTH_WAIT_MS = 10 * 60_000;
const LINK_POLL_MS = 3_000;
const SUGGESTED_TOOLKITS = ["gmail", "googlecalendar", "googledrive", "github", "slack", "notion", "linear", "outlook"];

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: { className?: string; text?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  node.append(...children);
  return node;
}

function button(label: string, onClick: () => void, variant: "primary" | "secondary" | "danger" = "secondary") {
  const node = element("button", { className: "composio-button composio-button--" + variant, text: label });
  node.type = "button";
  node.onclick = onClick;
  return node;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A two-step button: the first press arms it, the second performs the action. */
function confirmButton(label: string, confirmLabel: string, onConfirm: () => void) {
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const node = button(label, () => {
    if (!armed) {
      armed = true;
      node.textContent = confirmLabel;
      timer = setTimeout(() => {
        armed = false;
        node.textContent = label;
      }, 4000);
      return;
    }
    clearTimeout(timer);
    onConfirm();
  }, "danger");
  return node;
}

function authorizationLink(url: string, label: string, waitingText: string, onCancel: () => void) {
  const anchor = element("a", { className: "composio-link", text: label });
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  const copy = button("Copy link", () => {
    void navigator.clipboard?.writeText(url).then(() => {
      copy.textContent = "Copied";
    });
  });
  return element(
    "div",
    { className: "composio-auth" },
    element("div", { className: "composio-actions" }, anchor, copy, button("Cancel", onCancel)),
    element("p", { className: "composio-muted", text: waitingText }),
  );
}

function mountPage(container: HTMLElement, context: ControlUiViewContext) {
  const feature = createFeatureClient<typeof contract>(browserContract, context.host);
  const lifetime = new AbortController();
  context.signal.addEventListener("abort", () => lifetime.abort(), { once: true });

  let tab: Tab = context.props.tab === "connections" ? "connections" : "settings";
  let status: Status | undefined;
  let statusError: string | undefined;
  let connections: Connection[] | undefined;
  let connectionsError: string | undefined;
  let notice: { kind: "error" | "info"; text: string } | undefined;
  let busy: string | undefined;
  let pending: { kind: "login" | "link"; url: string; label: string; abort: AbortController } | undefined;

  const root = element("section", { className: "composio-page" });
  container.append(root);

  const setNotice = (kind: "error" | "info", text: string) => {
    notice = { kind, text };
  };

  async function loadStatus() {
    try {
      status = await feature.invoke("status", {});
      statusError = undefined;
    } catch (error) {
      statusError = message(error);
    }
  }

  async function loadConnections() {
    if (!status?.canManage || !status.signedIn) {
      connections = undefined;
      return;
    }
    try {
      connections = (await feature.invoke("connections.list", {})).connections;
      connectionsError = undefined;
    } catch (error) {
      connectionsError = message(error);
    }
  }

  async function refresh() {
    await loadStatus();
    await loadConnections();
    if (!lifetime.signal.aborted) render();
  }

  async function perform(label: string, work: () => Promise<void>) {
    if (busy) return;
    busy = label;
    notice = undefined;
    render();
    try {
      await work();
    } catch (error) {
      if (!lifetime.signal.aborted) setNotice("error", message(error));
    } finally {
      busy = undefined;
      if (!lifetime.signal.aborted) await refresh();
    }
  }

  function cancelPending() {
    pending?.abort.abort();
    pending = undefined;
    render();
  }

  async function signIn() {
    const { url } = await feature.invoke("login.start", {});
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, lifetime.signal]);
    pending = { kind: "login", url, label: "Open Composio sign-in", abort };
    render();
    const deadline = Date.now() + AUTH_WAIT_MS;
    try {
      while (!signal.aborted && Date.now() < deadline) {
        const result = await feature.invoke("login.poll", { timeoutSeconds: 20 });
        if (signal.aborted) return;
        if (result.signedIn) {
          setNotice("info", "Signed in" + (result.account?.email ? " as " + result.account.email : "") + ".");
          return;
        }
      }
      if (!signal.aborted) setNotice("error", "Sign-in timed out. Start it again when you're ready.");
    } finally {
      if (pending?.abort === abort) pending = undefined;
    }
  }

  async function link(toolkit: string) {
    const started = await feature.invoke("link.start", { toolkit });
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, lifetime.signal]);
    pending = { kind: "link", url: started.url, label: "Authorize " + started.toolkit, abort };
    render();
    const deadline = Date.now() + AUTH_WAIT_MS;
    try {
      while (!signal.aborted && Date.now() < deadline) {
        await delay(LINK_POLL_MS, signal).catch(() => undefined);
        if (signal.aborted) return;
        const list = (await feature.invoke("connections.list", {})).connections;
        const current = list.find((item) => item.id === started.connectionId);
        if (current?.status === "ACTIVE") {
          setNotice("info", started.toolkit + " is connected.");
          return;
        }
        if (current && current.status !== "INITIALIZING" && current.status !== "INITIATED") {
          setNotice("error", started.toolkit + " connection ended as " + current.status.toLowerCase() + ".");
          return;
        }
      }
      if (!signal.aborted) setNotice("error", "Authorization timed out. Start the connection again when you're ready.");
    } finally {
      if (pending?.abort === abort) pending = undefined;
    }
  }

  function selectTab(next: Tab) {
    tab = next;
    context.host.navigation.openPage({ id: PAGE_ID, params: { tab: next } }, { replace: true });
    render();
  }

  function renderTabs() {
    const list = element("div", { className: "composio-tabs" });
    list.setAttribute("role", "tablist");
    for (const [id, label] of [["settings", "Settings"], ["connections", "Connections"]] as const) {
      const node = element("button", { className: "composio-tab", text: label });
      node.type = "button";
      node.setAttribute("role", "tab");
      node.setAttribute("aria-selected", String(tab === id));
      node.onclick = () => selectTab(id);
      list.append(node);
    }
    return list;
  }

  function row(label: string, value: Node | string) {
    return element("div", { className: "composio-row" }, element("dt", { text: label }), element("dd", {}, value));
  }

  function renderPending() {
    if (!pending) return undefined;
    const waiting =
      pending.kind === "login"
        ? "Approve the sign-in in the page that opens. This updates once Composio confirms it."
        : "Finish authorizing in the page that opens. This updates once the connection is active.";
    return authorizationLink(pending.url, pending.label, waiting, cancelPending);
  }

  function renderSettings() {
    const panel = element("div", { className: "composio-panel" });
    if (statusError) {
      panel.append(element("p", { className: "composio-error", text: statusError }));
      return panel;
    }
    if (!status) {
      panel.append(element("p", { className: "composio-muted", text: "Checking Composio…" }));
      return panel;
    }
    const cli = !status.installed
      ? "Not installed"
      : status.supported
        ? "Installed · " + status.version
        : "Version " + (status.version ?? "unknown") + " · needs " + status.minimumVersion + " or newer";
    const details = element("dl", { className: "composio-details" }, row("Composio CLI", cli));
    if (status.canManage && status.supported) {
      const account = status.signedIn
        ? [status.account?.email, status.account?.organization].filter(Boolean).join(" · ") || "Signed in"
        : "Not signed in";
      details.append(row("Account", account));
    }
    panel.append(details);

    if (!status.canManage) {
      panel.append(
        element("p", { className: "composio-muted", text: "Only Gateway administrators can install, sign in to, or connect apps through Composio." }),
      );
      return panel;
    }
    const actions = element("div", { className: "composio-actions" });
    if (!status.installed) {
      panel.append(
        element("p", {
          className: "composio-muted",
          text: "Installing downloads the official Composio release into ~/.composio, adds a composio command in ~/.local/bin, and may add a Composio block to your shell startup files.",
        }),
      );
      actions.append(button(busy === "install" ? "Installing…" : "Install Composio CLI", () => void perform("install", async () => {
        const result = await feature.invoke("cli.install", {});
        setNotice("info", "Installed Composio CLI" + (result.version ? " " + result.version : "") + ".");
      }), "primary"));
    } else if (!status.supported) {
      panel.append(element("p", { className: "composio-muted", text: "This page needs Composio CLI " + status.minimumVersion + " or newer. Upgrade it on the Gateway host with composio upgrade, then refresh." }));
    } else if (!status.signedIn) {
      if (!pending) actions.append(button(busy === "login" ? "Starting…" : "Sign in to Composio", () => void perform("login", signIn), "primary"));
    } else {
      actions.append(confirmButton("Sign out", "Confirm sign out", () => void perform("logout", async () => {
        await feature.invoke("logout", {});
      })));
    }
    actions.append(button("Refresh", () => void perform("refresh", async () => {})));
    const auth = pending?.kind === "login" ? renderPending() : undefined;
    if (auth) panel.append(auth);
    panel.append(actions);
    return panel;
  }

  function renderConnections() {
    const panel = element("div", { className: "composio-panel" });
    if (!status) {
      panel.append(element("p", { className: "composio-muted", text: "Checking Composio…" }));
      return panel;
    }
    if (!status.canManage) {
      panel.append(element("p", { className: "composio-muted", text: "Only Gateway administrators can view or connect Composio apps." }));
      return panel;
    }
    if (!status.supported || !status.signedIn) {
      panel.append(
        element("p", { className: "composio-muted", text: "Install the Composio CLI and sign in first." }),
        element("div", { className: "composio-actions" }, button("Open Settings", () => selectTab("settings"), "primary")),
      );
      return panel;
    }

    const form = element("form", { className: "composio-connect" });
    const input = element("input", { className: "composio-input" });
    input.name = "toolkit";
    input.placeholder = "App, for example gmail";
    input.setAttribute("aria-label", "App to connect");
    input.autocomplete = "off";
    input.setAttribute("autocapitalize", "none");
    input.setAttribute("list", "composio-toolkits");
    const suggestions = element("datalist");
    suggestions.id = "composio-toolkits";
    for (const toolkit of SUGGESTED_TOOLKITS) {
      const option = element("option");
      option.value = toolkit;
      suggestions.append(option);
    }
    const submit = element("button", { className: "composio-button composio-button--primary", text: busy === "link" ? "Starting…" : "Connect" });
    submit.type = "submit";
    submit.disabled = Boolean(pending);
    form.onsubmit = (event) => {
      event.preventDefault();
      const toolkit = input.value.trim().toLowerCase();
      if (!toolkit) return;
      void perform("link", () => link(toolkit));
    };
    form.append(input, suggestions, submit);
    panel.append(element("h2", { className: "composio-heading", text: "Connect an app" }), form);
    const auth = pending?.kind === "link" ? renderPending() : undefined;
    if (auth) panel.append(auth);

    panel.append(element("h2", { className: "composio-heading", text: "Connected apps" }));
    if (connectionsError) {
      panel.append(element("p", { className: "composio-error", text: connectionsError }));
    } else if (!connections) {
      panel.append(element("p", { className: "composio-muted", text: "Loading connections…" }));
    } else if (connections.length === 0) {
      panel.append(element("p", { className: "composio-muted", text: "No apps connected yet." }));
    } else {
      const list = element("ul", { className: "composio-connections" });
      for (const connection of connections) {
        const name = connection.alias ?? connection.wordId ?? connection.id;
        const badge = element("span", {
          className: "composio-badge composio-badge--" + connection.status.toLowerCase(),
          text: connection.status.toLowerCase(),
        });
        const actions = element("div", { className: "composio-actions" });
        if (connection.status === "EXPIRED" || connection.status === "FAILED") {
          const reconnect = button("Reconnect", () => void perform("link", () => link(connection.toolkit)));
          reconnect.disabled = Boolean(pending);
          actions.append(reconnect);
        }
        actions.append(confirmButton("Remove", "Confirm remove", () => void perform("remove", async () => {
          await feature.invoke("connection.remove", { connectionId: connection.id });
        })));
        list.append(
          element(
            "li",
            { className: "composio-connection" },
            element("div", { className: "composio-connection-name" }, element("strong", { text: connection.toolkit }), element("span", { className: "composio-muted", text: name }), badge),
            actions,
          ),
        );
      }
      panel.append(list);
    }
    panel.append(element("div", { className: "composio-actions" }, button("Refresh", () => void perform("refresh", async () => {}))));
    return panel;
  }

  function render() {
    if (lifetime.signal.aborted) return;
    const header = element(
      "header",
      { className: "composio-header" },
      element("h1", { text: "Composio" }),
      element("p", { className: "composio-muted", text: "Connect OpenClaw to external apps through the Composio CLI on this Gateway." }),
    );
    const children: Node[] = [header, renderTabs()];
    if (notice) {
      children.push(element("p", { className: notice.kind === "error" ? "composio-error" : "composio-notice", text: notice.text }));
    }
    children.push(tab === "settings" ? renderSettings() : renderConnections());
    root.replaceChildren(...children);
  }

  render();
  void refresh();

  return {
    update(next: ControlUiViewContext) {
      const requested: Tab = next.props.tab === "connections" ? "connections" : "settings";
      if (requested !== tab) {
        tab = requested;
        render();
      }
    },
    dispose() {
      lifetime.abort();
      root.remove();
    },
  };
}

export default defineControlUiPlugin({
  id: "composio",
  activate(host) {
    const disposePage = host.ui.registerPage({ id: PAGE_ID, label: "Composio", mount: mountPage });
    const disposeNavigation = host.ui.registerNavigation({ id: PAGE_ID, label: "Composio", page: { id: PAGE_ID }, icon: "plug" });
    return () => {
      disposeNavigation();
      disposePage();
    };
  },
});

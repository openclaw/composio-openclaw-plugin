import { defineControlUiPlugin, type ControlUiHost, type ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import { append, button, card, el, emptyState, externalLink, icon, logo, pill, skeleton, spinner, type Tone } from "./ui/dom.js";
import "./control-ui.css";
import { mountAppConnection } from "./ui/app-connection.js";

const PAGE_ID = "composio";
/** The MCP server this plugin declares in openclaw.plugin.json. OpenClaw owns its sign-in. */
const MCP_SERVER = "composio";

type Account = "checking" | "signed-in" | "signed-out" | "restricted" | "unavailable";

/**
 * OpenClaw keeps the Composio sign-in and reports only whether it exists. The page reads that
 * with the viewer's own Gateway authority; it never sees a token or an account identity.
 */
async function readAccount(host: ControlUiHost): Promise<Account> {
  if (!host.connection.canAdmin) return "restricted";
  if (!host.connection.connected) return "unavailable";
  try {
    const inspection = await host.request<{ mcpAuth?: ReadonlyArray<{ serverName?: unknown; state?: unknown }> }>(
      "plugins.inspect", { pluginId: host.pluginId },
    );
    const server = inspection?.mcpAuth?.find((entry) => entry.serverName === MCP_SERVER);
    if (!server) return "unavailable";
    return server.state === "authorized" ? "signed-in" : "signed-out";
  } catch {
    return "unavailable";
  }
}

const HEALTH: Record<Account, readonly [string, Tone]> = {
  checking: ["Checking…", "muted"],
  "signed-in": ["Signed in", "ok"],
  "signed-out": ["Signed out", "warn"],
  restricted: ["Admins only", "muted"],
  unavailable: ["Unavailable", "danger"],
};

function hero(account: Account, refreshing: boolean, refresh: () => void): HTMLElement {
  const title = append(
    el("div", undefined, "cmp-hero__title"),
    el("h1", "Composio", "cmp-hero__name"),
    el("p", "Give OpenClaw secure access to 1,000+ apps — mail, calendars, code, docs, and more.", "cmp-hero__subtitle"),
  );
  const reload = button("", refresh, "ghost", { icon: "refresh", label: "Refresh" });
  reload.classList.add("cmp-button--icon");
  if (refreshing) {
    reload.disabled = true;
    reload.replaceChildren(spinner("sm"));
  }
  const [text, tone] = HEALTH[account];
  return append(
    el("header", undefined, "cmp-hero"),
    append(el("div", undefined, "cmp-hero__identity"), logo("composio", "Composio", 48), title),
    append(el("div", undefined, "cmp-hero__actions"), pill(text, tone), reload),
  );
}

function signInStep(): HTMLElement {
  const marker = append(el("span", undefined, "cmp-step__marker"), "1");
  const content = append(
    el("div", undefined, "cmp-step__content"),
    el("strong", "Sign in to Composio", "cmp-step__title"),
    el("p", "Use your Composio account. New accounts are free to create.", "cmp-step__description"),
    el("p", "Select Sign in on the Composio card in your chat, or open Composio under Plugins and select Sign in under Accounts. Composio's sign-in page opens in a new tab; this page updates when you come back.", "cmp-step__detail"),
    append(el("div", undefined, "cmp-row"), externalLink("Create an account", "https://platform.composio.dev")),
  );
  return append(el("li", undefined, "cmp-step cmp-step--current"), marker, content);
}

const EXAMPLES: ReadonlyArray<readonly [readonly string[], string, string]> = [
  [["gmail", "googlecalendar"], "Gmail + Google Calendar", "“Find a time with Sam next week and draft the invite.”"],
  [["github", "linear"], "GitHub + Linear", "“List my open pull requests and the Linear issues they close.”"],
  [["slack", "notion"], "Slack + Notion", "“Summarize today's #launch thread into the release notes page.”"],
  [["hubspot", "gmail"], "HubSpot + Gmail", "“Log my last email with Acme on their deal and set a follow-up.”"],
];

const CLOUD = ["gmail", "slack", "github", "notion", "googlecalendar", "linear", "jira", "hubspot", "salesforce", "googledrive", "figma", "asana", "stripe", "shopify", "zendesk", "airtable", "outlook", "zoom", "trello", "dropbox"];

/** A preview of what connecting apps unlocks. */
function showcase(signedIn: boolean): HTMLElement {
  const examples = el("div", undefined, "cmp-examples");
  for (const [slugs, title, prompt] of EXAMPLES) {
    const marks = el("div", undefined, "cmp-example__logos");
    for (const slug of slugs) marks.append(logo(slug, slug, 30));
    examples.append(append(el("article", undefined, "cmp-example"), marks, el("strong", title, "cmp-example__title"), el("p", prompt, "cmp-example__prompt")));
  }
  const cloud = el("div", undefined, "cmp-cloud");
  for (const slug of CLOUD) cloud.append(logo(slug, slug, 34));
  return append(
    card(signedIn ? "What you can ask" : "What you can ask once you're signed in"),
    examples,
    append(el("div", undefined, "cmp-cloud__wrap"), cloud, el("p", "Plus 1,000+ more apps across email, chat, code, docs, CRM, finance, and support.", "cmp-cloud__caption")),
  );
}

/** The app catalog and the connection list need Composio account data this version does not read. */
function appsNotice(): HTMLElement {
  return card(
    "Apps and connections",
    el("p", "This page does not list Composio's apps or your connected accounts in this version. Ask OpenClaw in chat to connect or use an app.", "cmp-card__lede"),
    append(el("div", undefined, "cmp-row"), externalLink("Browse all toolkits", "https://composio.dev/toolkits")),
  );
}

function body(account: Account, refresh: () => void): HTMLElement {
  const root = el("div", undefined, "cmp-section");
  switch (account) {
    case "checking":
      root.append(skeleton("cmp-skeleton--card"), skeleton("cmp-skeleton--card"));
      break;
    case "restricted":
      root.append(card(undefined, emptyState("shield", "Administrators manage Composio", "Composio connects one account for this whole Gateway, so only Gateway administrators can sign in. Ask an administrator to set it up.")));
      break;
    case "unavailable":
      root.append(card(undefined, emptyState("alert", "Couldn't check the Composio sign-in", "OpenClaw did not report whether this Gateway is signed in to Composio.", button("Try again", refresh, "primary", { icon: "refresh" }))));
      break;
    case "signed-out":
      root.append(
        append(
          card(undefined),
          append(el("div", undefined, "cmp-setup__intro"), el("h2", "Set up Composio", "cmp-card__title"), el("p", "Sign in once and OpenClaw can read your inbox, triage issues, update docs, and more across 1,000+ apps.", "cmp-card__lede")),
          append(el("ol", undefined, "cmp-steps"), signInStep()),
        ),
        showcase(false),
        appsNotice(),
      );
      break;
    case "signed-in":
      root.append(showcase(true), appsNotice());
      break;
  }
  return root;
}

export function mountPage(container: HTMLElement, context: ControlUiViewContext) {
  const { host } = context;
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  const root = el("section", undefined, "cmp-page");
  container.replaceChildren(root);
  let account: Account = "checking";
  let refreshing = false;
  let presented = context.presented;
  let generation = 0;

  const render = () => {
    if (!signal.aborted) root.replaceChildren(hero(account, refreshing, refresh), body(account, refresh));
  };
  // Sign-in happens on OpenClaw's own surfaces, so reread whenever the viewer comes back.
  function refresh() {
    if (signal.aborted || !presented || document.hidden) return;
    const ticket = ++generation;
    refreshing = true;
    render();
    void readAccount(host).then((next) => {
      if (signal.aborted || ticket !== generation) return;
      account = next;
      refreshing = false;
      render();
    });
  }
  const stopHost = host.subscribe(refresh);
  const dispose = () => {
    if (signal.aborted) return;
    lifetime.abort();
    stopHost();
    container.replaceChildren();
  };
  context.signal.addEventListener("abort", dispose, { once: true, signal });
  window.addEventListener("focus", refresh, { signal });
  document.addEventListener("visibilitychange", refresh, { signal });
  render();
  refresh();

  return {
    update(next: ControlUiViewContext) {
      const resumed = !presented && next.presented;
      presented = next.presented;
      if (resumed) refresh();
    },
    dispose,
  };
}

export default defineControlUiPlugin({
  id: "composio",
  activate(host) {
    const removeCard = host.ui.registerInlineView({ id: "app-connection", version: 1, mount: mountAppConnection });
    const removePage = host.ui.registerPage({ id: PAGE_ID, label: "Composio", mount: mountPage });
    const removeNavigation = host.ui.registerNavigation({ id: PAGE_ID, label: "Composio", page: { id: PAGE_ID } });
    return () => {
      removeNavigation();
      removePage();
      removeCard();
    };
  },
});

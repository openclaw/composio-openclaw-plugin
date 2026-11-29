import { append, button, el, icon, logo, pill, skeleton, spinner, type Tone } from "./dom.js";
import type { PageState } from "./state.js";

function health(state: PageState): { text: string; tone: Tone } {
  const status = state.status;
  if (state.loadingStatus) return { text: "Checking…", tone: "muted" };
  if (state.statusError || !status) return { text: "Unavailable", tone: "danger" };
  if (!status.canManage) return { text: "Admins only", tone: "muted" };
  if (!status.installed) return { text: "Not installed", tone: "warn" };
  if (!status.supported) return { text: "Update needed", tone: "warn" };
  if (!status.signedIn) return { text: "Signed out", tone: "warn" };
  const attention = state.attentionCount;
  if (attention) return { text: attention + " need" + (attention === 1 ? "s" : "") + " attention", tone: "danger" };
  return { text: "Ready", tone: "ok" };
}

export function renderHero(state: PageState): HTMLElement {
  const hero = el("header", undefined, "cmp-hero");
  const identity = el("div", undefined, "cmp-hero__identity");
  const title = el("div", undefined, "cmp-hero__title");
  title.append(el("h1", "Composio", "cmp-hero__name"));
  const account = state.status?.account;
  if (state.loadingStatus) {
    title.append(skeleton("cmp-skeleton--line cmp-skeleton--w60"));
  } else {
    title.append(
      el(
        "p",
        account?.email
          ? ["Signed in as " + account.email, account.organization].filter(Boolean).join(" · ")
          : "Give OpenClaw secure access to 1,000+ apps — mail, calendars, code, docs, and more.",
        "cmp-hero__subtitle",
      ),
    );
  }
  identity.append(logo("composio", "Composio", 48), title);
  const status = health(state);
  const refresh = button("", () => void state.refresh(), "ghost", { icon: "refresh", label: "Refresh" });
  refresh.classList.add("cmp-button--icon");
  if (state.refreshing) {
    refresh.disabled = true;
    refresh.replaceChildren(spinner("sm"));
  }
  const actions = append(el("div", undefined, "cmp-hero__actions"), pill(status.text, status.tone), refresh);
  hero.append(identity, actions);
  return hero;
}

export function renderTabs(state: PageState): HTMLElement {
  const nav = el("nav", undefined, "cmp-tabs");
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", "Composio sections");
  const icons = { overview: "sparkle", apps: "grid", connections: "link", settings: "terminal" } as const;
  for (const [id, label] of [["overview", "Overview"], ["apps", "Apps"], ["connections", "Connections"], ["settings", "Settings"]] as const) {
    const tab = el("button", undefined, "cmp-tab" + (state.tab === id ? " cmp-tab--active" : ""));
    tab.type = "button";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(state.tab === id));
    tab.append(icon(icons[id], 15), el("span", label));
    if (id === "connections" && state.attentionCount) {
      tab.append(el("span", String(state.attentionCount), "cmp-tab__badge"));
    }
    tab.addEventListener("click", () => state.show(id));
    nav.append(tab);
  }
  return nav;
}

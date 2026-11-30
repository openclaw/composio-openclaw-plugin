import { defineControlUiPlugin, type ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import { AppsView, openAppDetails } from "./ui/apps.js";
import { renderAuthPanel } from "./ui/auth.js";
import { ConnectionsView } from "./ui/connections.js";
import { append, el, icon, skeleton, type Tone } from "./ui/dom.js";
import { renderHero, renderTabs } from "./ui/hero.js";
import { OverviewView } from "./ui/overview.js";
import { renderSettings } from "./ui/settings.js";
import { renderSetup } from "./ui/setup.js";
import { PageState, TABS, type Tab } from "./ui/state.js";
import "./control-ui.css";

const PAGE_ID = "composio";

function tabFrom(props: Readonly<Record<string, string>>): Tab {
  const requested = props.tab;
  return TABS.some(([id]) => id === requested) ? (requested as Tab) : "overview";
}

function loadingBody(): HTMLElement {
  const node = el("div", undefined, "cmp-section");
  const stats = el("div", undefined, "cmp-stats");
  for (let index = 0; index < 4; index += 1) stats.append(skeleton("cmp-skeleton--stat"));
  node.append(stats, skeleton("cmp-skeleton--card"), skeleton("cmp-skeleton--card"));
  return node;
}

export function mountPage(container: HTMLElement, context: ControlUiViewContext) {
  const lifetime = new AbortController();
  context.signal.addEventListener("abort", () => lifetime.abort(), { once: true });
  const root = el("section", undefined, "cmp-page");
  const hero = el("div");
  const authSlot = el("div", undefined, "cmp-auth-slot");
  const body = el("div", undefined, "cmp-body");
  const toasts = el("div", undefined, "cmp-toasts");
  toasts.setAttribute("role", "status");
  toasts.setAttribute("aria-live", "polite");
  const dialogs = el("div");
  root.append(hero, authSlot, body, toasts, dialogs);
  container.replaceChildren(root);

  const state = new PageState(context.host, lifetime.signal, tabFrom(context.props), (tab, params) => {
    context.host.navigation.openPage({ id: PAGE_ID, params: { tab, ...params } }, { replace: true });
  });
  const openDetails = (slug: string) => openAppDetails(state, slug, dialogs);
  let overview: OverviewView | undefined;
  let apps: AppsView | undefined;
  let connections: ConnectionsView | undefined;
  let renderedTab: Tab | undefined;
  let authKey: string | undefined;
  let renderedReady: boolean | undefined;

  state.onToast((text: string, tone: Tone) => {
    const toast = el("div", undefined, "cmp-toast cmp-toast--" + tone);
    toast.append(icon(tone === "ok" ? "check" : tone === "danger" || tone === "warn" ? "alert" : "sparkle", 16), el("span", text));
    toasts.append(toast);
    setTimeout(() => {
      toast.classList.add("cmp-toast--leaving");
      setTimeout(() => toast.remove(), 250);
    }, 4200);
  });

  const render = () => {
    if (lifetime.signal.aborted) return;
    hero.replaceChildren(renderHero(state));
    // Rebuild the waiting panel only when the flow or its link changes, so it doesn't replay its entrance.
    const nextAuthKey = state.auth ? state.auth.startedAt + ":" + (state.auth.url ?? "") + ":" + Boolean(state.auth.slug && state.appName(state.auth.slug)) : undefined;
    if (nextAuthKey !== authKey) {
      authKey = nextAuthKey;
      const auth = renderAuthPanel(state);
      authSlot.replaceChildren(...(auth ? [auth] : []));
    }
    if (state.loadingStatus) {
      body.replaceChildren(loadingBody());
      return;
    }
    if (!state.ready) {
      renderedTab = undefined;
      renderedReady = false;
      body.replaceChildren(renderSetup(state));
      return;
    }
    const switched = renderedTab !== state.tab || renderedReady !== true;
    renderedTab = state.tab;
    renderedReady = true;
    let view: HTMLElement;
    switch (state.tab) {
      case "overview":
        overview ??= new OverviewView(state, openDetails);
        overview.render();
        view = overview.element;
        break;
      case "apps":
        apps ??= new AppsView(state, openDetails);
        apps.render();
        view = apps.element;
        break;
      case "connections":
        connections ??= new ConnectionsView(state, openDetails);
        connections.render();
        view = connections.element;
        break;
      default:
        view = renderSettings(state);
    }
    if (switched || body.lastElementChild !== view) {
      body.replaceChildren(renderTabs(state), view);
    } else {
      body.firstElementChild?.replaceWith(renderTabs(state));
    }
  };

  state.subscribe(render);
  render();
  void state.refresh({ quiet: true }).then(() => {
    if (context.props.app && /^[a-z0-9][a-z0-9_-]*$/u.test(context.props.app) && state.ready) openDetails(context.props.app);
  });

  return {
    update(next: ControlUiViewContext) {
      const requested = tabFrom(next.props);
      if (requested !== state.tab) {
        state.tab = requested;
        render();
      }
    },
    dispose() {
      lifetime.abort();
      apps?.dispose();
      container.replaceChildren();
    },
  };
}

export default defineControlUiPlugin({
  id: "composio",
  activate(host) {
    const removePage = host.ui.registerPage({ id: PAGE_ID, label: "Composio", mount: mountPage });
    const removeNavigation = host.ui.registerNavigation({ id: PAGE_ID, label: "Composio", page: { id: PAGE_ID }, icon: "composio" });
    return () => {
      removeNavigation();
      removePage();
    };
  },
});

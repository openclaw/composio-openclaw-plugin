import { append, button, card, el, emptyState, icon, logo, panel, plural, skeleton, stat, type Tone } from "./dom.js";
import { starterGrid } from "./setup.js";
import { isAttention, type CatalogItem, type PageState } from "./state.js";

type Check = { title: string; detail: string; tone: Tone; fix?: [string, () => void] };

function healthRow(check: Check): HTMLElement {
  const row = el("li", undefined, "cmp-health__row cmp-health__row--" + check.tone);
  const mark = el("span", undefined, "cmp-health__icon");
  mark.append(icon(check.tone === "ok" ? "check" : check.tone === "muted" ? "sparkle" : "alert", 14));
  row.append(mark, append(el("div", undefined, "cmp-health__text"), el("span", check.title, "cmp-health__title"), el("span", check.detail, "cmp-health__detail")));
  if (check.fix) row.append(button(check.fix[0], check.fix[1], "secondary", { size: "sm" }));
  return row;
}

/** Overview: at-a-glance stats, health, your apps, and suggestions. */
export class OverviewView {
  readonly element = el("div", undefined, "cmp-section");
  private suggestions?: CatalogItem[];
  private catalogSize?: number;
  private loadingSuggestions = true;

  constructor(private readonly state: PageState, private readonly open: (slug: string) => void) {
    void this.loadSuggestions();
  }

  private async loadSuggestions(): Promise<void> {
    try {
      const page = await this.state.feature.invoke("catalog.list", { category: "featured", offset: 0, limit: 60 });
      this.suggestions = page.items;
      this.catalogSize = page.catalogSize;
      this.state.remember(page.items);
    } catch {
      this.suggestions = [];
    }
    this.loadingSuggestions = false;
    this.render();
  }

  render(): void {
    const state = this.state;
    const status = state.status!;
    const connections = state.connections;
    const active = new Set((connections ?? []).filter((connection) => connection.status === "ACTIVE").map((connection) => connection.toolkit));
    const attention = state.attentionCount;

    const stats = el("div", undefined, "cmp-stats");
    stats.append(
      stat("Connected apps", connections ? String(active.size) : skeleton("cmp-skeleton--line cmp-skeleton--w30"), { onClick: () => state.show("connections"), tone: active.size ? "ok" : undefined }),
      stat("Need attention", connections ? String(attention) : skeleton("cmp-skeleton--line cmp-skeleton--w30"), { tone: attention ? "danger" : undefined, onClick: () => state.show("connections") }),
      stat("Apps available", this.catalogSize ? this.catalogSize.toLocaleString() + "+" : skeleton("cmp-skeleton--line cmp-skeleton--w50"), { onClick: () => state.show("apps") }),
      stat("Composio CLI", status.version ?? "—", { hint: "Minimum " + status.minimumVersion, onClick: () => state.show("settings") }),
    );

    const checks: Check[] = [
      { title: "Composio CLI", detail: "Version " + status.version + " is installed on this Gateway host", tone: "ok" },
      { title: "Account", detail: "Signed in as " + (status.account?.email ?? "your Composio account") + (status.account?.organization ? " in " + status.account.organization : ""), tone: "ok" },
      state.connectionsError
        ? { title: "Connections", detail: state.connectionsError, tone: "danger", fix: ["Retry", () => void state.refresh()] }
        : attention
          ? { title: "Connections", detail: plural(attention, "app") + " need" + (attention === 1 ? "s" : "") + " to be reconnected before OpenClaw can use " + (attention === 1 ? "it" : "them"), tone: "danger", fix: ["Review", () => state.show("connections")] }
          : active.size
            ? { title: "Connections", detail: plural(active.size, "app") + " ready for OpenClaw to use", tone: "ok" }
            : { title: "Connections", detail: "No apps connected yet", tone: "warn", fix: ["Browse apps", () => state.show("apps")] },
    ];
    const health = el("ul", undefined, "cmp-health");
    health.append(...checks.map(healthRow));

    const sections: Node[] = [stats];
    if (connections && !active.size && !(connections.some(isAttention))) {
      sections.push(panel("Connect your first app", "Pick an app to get started. A secure authorization page opens in a new tab, and this page updates by itself once you approve.", starterGrid(state)));
    }
    if (active.size || (connections ?? []).some(isAttention)) {
      const slugs = [...new Set((connections ?? []).map((connection) => connection.toolkit))];
      const tiles = el("div", undefined, "cmp-tiles");
      for (const slug of slugs) {
        const appState = state.appState(slug);
        const tile = el("button", undefined, "cmp-tile cmp-tile--" + appState);
        tile.type = "button";
        tile.append(logo(slug, state.appName(slug), 36), el("span", state.appName(slug), "cmp-tile__name"), el("span", appState === "connected" ? "Connected" : appState === "pending" ? "Waiting" : "Reconnect", "cmp-tile__status"));
        tile.addEventListener("click", () => this.open(slug));
        tiles.append(tile);
      }
      const add = el("button", undefined, "cmp-tile cmp-tile--add");
      add.type = "button";
      add.append(append(el("span", undefined, "cmp-tile__plus"), icon("plus", 18)), el("span", "Add an app", "cmp-tile__name"));
      add.addEventListener("click", () => state.show("apps"));
      tiles.append(add);
      sections.push(card("Your apps", tiles));
    }
    sections.push(card("Health", health));

    const suggestionCard = card("Popular with OpenClaw");
    const row = el("div", undefined, "cmp-suggestions");
    if (this.loadingSuggestions) {
      for (let index = 0; index < 6; index += 1) row.append(skeleton("cmp-skeleton--tile"));
    } else {
      const picks = (this.suggestions ?? []).filter((item) => state.appState(item.slug) === "none").slice(0, 6);
      if (!picks.length) {
        row.append(emptyState("sparkle", "You've connected the popular apps", "Browse the full catalog for more.", button("Browse apps", () => state.show("apps"), "secondary")));
      }
      for (const item of picks) {
        const tile = el("button", undefined, "cmp-suggestion");
        tile.type = "button";
        tile.append(logo(item.slug, item.name, 36), append(el("span", undefined, "cmp-suggestion__text"), el("span", item.name, "cmp-suggestion__name"), el("span", item.tagline ?? item.description, "cmp-suggestion__tagline")), icon("arrow", 16));
        tile.addEventListener("click", () => this.open(item.slug));
        row.append(tile);
      }
    }
    suggestionCard.append(row, append(el("div", undefined, "cmp-row cmp-row--end"), button("See all apps", () => state.show("apps"), "ghost", { icon: "arrow" })));
    sections.push(suggestionCard);
    this.element.replaceChildren(...sections);
  }
}

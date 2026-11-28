import { append, busy, button, card, confirmButton, el, emptyState, errorMessage, logo, pill, plural, skeleton, spinner } from "./dom.js";
import { connectionLabel, connectionTone, isAttention, type Connection, type PageState } from "./state.js";

/** Connections grouped by app with status, reconnect, and remove. */
export class ConnectionsView {
  readonly element = el("div", undefined, "cmp-section");
  private filter: "all" | "attention" = "all";

  constructor(private readonly state: PageState, private readonly open: (slug: string) => void) {}

  render(): void {
    const state = this.state;
    const connections = state.connections;
    const header = el("div", undefined, "cmp-toolbar");
    const filters = el("div", undefined, "cmp-segmented");
    const attentionCount = (connections ?? []).filter(isAttention).length;
    for (const [id, label] of [["all", "All"], ["attention", "Needs attention"]] as const) {
      const option = el("button", undefined, "cmp-segmented__option" + (this.filter === id ? " cmp-segmented__option--active" : ""));
      option.type = "button";
      option.setAttribute("aria-pressed", String(this.filter === id));
      option.append(el("span", label));
      if (id === "attention" && attentionCount) option.append(el("span", String(attentionCount), "cmp-tab__badge"));
      option.addEventListener("click", () => {
        this.filter = id;
        this.render();
      });
      filters.append(option);
    }
    header.append(filters, button("Connect an app", () => state.show("apps"), "primary", { icon: "plus" }));

    if (state.connectionsError) {
      this.element.replaceChildren(header, card(undefined, emptyState("alert", "Couldn't load connections", state.connectionsError, button("Try again", () => void state.refresh(), "primary", { icon: "refresh" }))));
      return;
    }
    if (!connections) {
      this.element.replaceChildren(header, ...Array.from({ length: 3 }, () => skeleton("cmp-skeleton--group")));
      return;
    }
    const visible = this.filter === "attention" ? connections.filter(isAttention) : connections;
    if (!visible.length) {
      this.element.replaceChildren(
        header,
        card(undefined, this.filter === "attention"
          ? emptyState("check", "Everything is healthy", "No connections need attention right now.")
          : emptyState("plug", "No apps connected yet", "Connect Gmail, GitHub, Slack, and 1,000+ more so OpenClaw can work with them.", button("Browse apps", () => state.show("apps"), "primary", { icon: "grid" }))),
      );
      return;
    }
    const groups = new Map<string, Connection[]>();
    for (const connection of visible) {
      groups.set(connection.toolkit, [...(groups.get(connection.toolkit) ?? []), connection]);
    }
    const order = (slug: string) => ({ attention: 0, pending: 1, connected: 2, none: 3 })[state.appState(slug)];
    const cards = [...groups.entries()]
      .sort(([left], [right]) => order(left) - order(right) || state.appName(left).localeCompare(state.appName(right)))
      .map(([slug, accounts]) => this.group(slug, accounts));
    this.element.replaceChildren(header, el("p", plural(new Set(connections.map((item) => item.toolkit)).size, "app") + " · " + plural(connections.length, "account"), "cmp-apps__summary"), ...cards);
  }

  private group(slug: string, accounts: Connection[]): HTMLElement {
    const state = this.state;
    const name = state.appName(slug);
    const node = el("section", undefined, "cmp-group");
    const head = el("button", undefined, "cmp-group__head");
    head.type = "button";
    head.append(logo(slug, name, 40), append(el("div", undefined, "cmp-group__title"), el("strong", name), el("span", state.apps.get(slug)?.tagline ?? plural(accounts.length, "account"), "cmp-group__subtitle")));
    head.addEventListener("click", () => this.open(slug));
    const list = el("ul", undefined, "cmp-accounts");
    for (const account of accounts) {
      const row = el("li", undefined, "cmp-account");
      const actions = el("div", undefined, "cmp-account__actions");
      if (isAttention(account)) {
        if (state.auth?.slug === slug) {
          actions.append(append(el("span", undefined, "cmp-chip cmp-chip--pending"), spinner("sm"), el("span", "Waiting…")));
        } else {
          const reconnect = button("Reconnect", () => void state.connect(slug), "primary", { size: "sm", icon: "refresh" });
          reconnect.disabled = Boolean(state.auth);
          actions.append(reconnect);
        }
      }
      actions.append(confirmButton("Remove", "Confirm remove", (target) => void busy(target, "Removing…", () => state.remove(account)).catch((error) => state.toast(errorMessage(error), "danger"))));
      row.append(
        append(el("div", undefined, "cmp-account__text"), el("span", account.alias ?? account.wordId ?? account.id, "cmp-account__name"), el("span", account.id, "cmp-account__id")),
        pill(connectionLabel(account.status), connectionTone(account.status)),
        actions,
      );
      list.append(row);
    }
    node.append(head, list);
    return node;
  }
}

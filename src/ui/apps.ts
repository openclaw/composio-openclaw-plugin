import { CATEGORY_LABELS } from "./categories.js";
import {
  append,
  busy,
  button,
  confirmButton,
  el,
  emptyState,
  errorMessage,
  externalLink,
  icon,
  logo,
  pill,
  plural,
  skeleton,
  spinner,
} from "./dom.js";
import { connectionLabel, connectionTone, type AppDetails, type CatalogItem, type CatalogPage, type PageState } from "./state.js";

const PAGE_SIZE = 48;

function connectButton(state: PageState, slug: string, size: "sm" | "md" = "sm"): HTMLElement {
  const appState = state.appState(slug);
  if (state.auth?.slug === slug) {
    const waiting = el("span", undefined, "cmp-chip cmp-chip--pending");
    waiting.append(spinner("sm"), el("span", "Waiting…"));
    return waiting;
  }
  if (appState === "connected") {
    const done = el("span", undefined, "cmp-chip cmp-chip--ok");
    done.append(icon("check", 14), el("span", "Connected"));
    return done;
  }
  const label = appState === "attention" ? "Reconnect" : "Connect";
  const node = button(label, () => void state.connect(slug), appState === "attention" ? "danger" : "primary", { size, icon: appState === "attention" ? "refresh" : "plus" });
  node.disabled = Boolean(state.auth);
  return node;
}

function appCard(state: PageState, item: CatalogItem, open: (slug: string) => void): HTMLElement {
  const node = el("article", undefined, "cmp-app");
  node.tabIndex = 0;
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", item.name + " details");
  const appState = state.appState(item.slug);
  if (appState !== "none") node.classList.add("cmp-app--" + appState);
  const head = el("div", undefined, "cmp-app__head");
  const title = append(el("div", undefined, "cmp-app__title"), el("h3", item.name, "cmp-app__name"));
  const category = item.category ? CATEGORY_LABELS.get(item.category) : undefined;
  if (category) title.append(el("span", category, "cmp-app__category"));
  head.append(logo(item.slug, item.name, 40), title);
  if (item.featured) head.append(el("span", "Popular", "cmp-app__flag"));
  const meta = el("div", undefined, "cmp-app__meta");
  if (item.noAuth) {
    meta.append(append(el("span", undefined, "cmp-app__fact"), icon("bolt", 13), el("span", "No sign-in needed")));
  } else if (item.toolsCount) {
    meta.append(append(el("span", undefined, "cmp-app__fact"), icon("sparkle", 13), el("span", plural(item.toolsCount, "action"))));
  }
  if (item.triggersCount) {
    meta.append(append(el("span", undefined, "cmp-app__fact"), icon("bolt", 13), el("span", plural(item.triggersCount, "trigger"))));
  }
  const foot = append(el("div", undefined, "cmp-app__foot"), meta, item.noAuth ? pill("Ready", "ok") : connectButton(state, item.slug));
  node.append(head, el("p", item.tagline ?? item.description, "cmp-app__description"), foot);
  node.addEventListener("click", () => open(item.slug));
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(item.slug);
    }
  });
  return node;
}

function cardSkeletons(count: number): HTMLElement[] {
  return Array.from({ length: count }, () => {
    const node = el("div", undefined, "cmp-app cmp-app--skeleton");
    node.append(
      append(el("div", undefined, "cmp-app__head"), skeleton("cmp-skeleton--logo"), append(el("div", undefined, "cmp-app__title"), skeleton("cmp-skeleton--line cmp-skeleton--w50"), skeleton("cmp-skeleton--line cmp-skeleton--w30"))),
      skeleton("cmp-skeleton--line"),
      skeleton("cmp-skeleton--line cmp-skeleton--w70"),
    );
    return node;
  });
}

/** App catalog: search, category chips, rich cards, and incremental loading. */
export class AppsView {
  readonly element = el("div", undefined, "cmp-section cmp-apps");
  private readonly search = el("input", undefined, "cmp-search__input");
  private readonly clear = button("", () => this.setQuery(""), "ghost", { icon: "x", label: "Clear search" });
  private readonly chips = el("div", undefined, "cmp-chips");
  private readonly summary = el("p", undefined, "cmp-apps__summary");
  private readonly grid = el("div", undefined, "cmp-app-grid");
  private readonly more = el("div", undefined, "cmp-apps__more");
  private query = "";
  private category = "featured";
  private page?: CatalogPage;
  private items: CatalogItem[] = [];
  private loading = false;
  private error?: string;
  private request = 0;
  private debounce?: ReturnType<typeof setTimeout>;
  private readonly observer?: IntersectionObserver;

  constructor(private readonly state: PageState, private readonly open: (slug: string) => void) {
    const searchBox = el("label", undefined, "cmp-search");
    this.search.type = "search";
    this.search.placeholder = "Search 1,000+ apps";
    this.search.setAttribute("aria-label", "Search apps");
    this.search.autocomplete = "off";
    this.search.spellcheck = false;
    this.search.addEventListener("input", () => {
      clearTimeout(this.debounce);
      this.debounce = setTimeout(() => this.setQuery(this.search.value, false), 250);
    });
    this.clear.classList.add("cmp-search__clear");
    this.clear.hidden = true;
    searchBox.append(icon("search", 18), this.search, this.clear);
    if (typeof IntersectionObserver !== "undefined") {
      this.observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void this.loadMore();
      }, { rootMargin: "400px" });
      this.observer.observe(this.more);
    }
    this.element.append(searchBox, this.chips, this.summary, this.grid, this.more);
    void this.load();
  }

  focus(): void {
    this.search.focus();
  }

  private setQuery(value: string, syncInput = true): void {
    if (syncInput) this.search.value = value;
    this.clear.hidden = !value;
    if (value.trim() === this.query) return;
    this.query = value.trim();
    if (this.query && this.category === "featured") this.category = "all";
    void this.load();
  }

  private setCategory(category: string): void {
    if (this.category === category) return;
    this.category = category;
    void this.load();
  }

  private async load(): Promise<void> {
    const request = ++this.request;
    this.loading = true;
    this.error = undefined;
    this.items = [];
    this.render();
    try {
      const input: { query?: string; category?: string; offset: number; limit: number } = { offset: 0, limit: PAGE_SIZE };
      if (this.query) input.query = this.query;
      if (this.category !== "all") input.category = this.category;
      const page = await this.state.feature.invoke("catalog.list", input);
      if (request !== this.request || this.state.signal.aborted) return;
      this.page = page;
      this.items = page.items;
      this.state.remember(page.items);
    } catch (error) {
      if (request !== this.request) return;
      this.error = errorMessage(error);
    }
    this.loading = false;
    this.render();
  }

  private async loadMore(): Promise<void> {
    if (this.loading || !this.page || this.items.length >= this.page.total) return;
    const request = this.request;
    this.loading = true;
    this.renderMore();
    try {
      const input: { query?: string; category?: string; offset: number; limit: number } = { offset: this.items.length, limit: PAGE_SIZE };
      if (this.query) input.query = this.query;
      if (this.category !== "all") input.category = this.category;
      const page = await this.state.feature.invoke("catalog.list", input);
      if (request !== this.request || this.state.signal.aborted) return;
      this.items = [...this.items, ...page.items];
      this.state.remember(page.items);
    } catch (error) {
      // A newer search owns the loading state; a stale page failure must not release it.
      if (request !== this.request || this.state.signal.aborted) return;
      this.state.toast(errorMessage(error), "danger");
    }
    this.loading = false;
    this.render();
  }

  private renderChips(): void {
    const categories = this.page?.categories ?? [];
    const entries: Array<[string, string, number | undefined]> = [
      ["featured", "Popular", undefined],
      ["all", "All apps", this.page?.catalogSize],
      ...categories.map((category) => [category.id, category.label, category.count] as [string, string, number]),
    ];
    this.chips.replaceChildren(
      ...entries.map(([id, label, count]) => {
        const chip = el("button", undefined, "cmp-filter" + (this.category === id ? " cmp-filter--active" : ""));
        chip.type = "button";
        chip.setAttribute("aria-pressed", String(this.category === id));
        chip.append(el("span", label));
        if (count !== undefined) chip.append(el("span", count.toLocaleString(), "cmp-filter__count"));
        chip.addEventListener("click", () => this.setCategory(id));
        return chip;
      }),
    );
  }

  private renderMore(): void {
    if (!this.page || this.items.length >= this.page.total || this.error) {
      this.more.replaceChildren();
      return;
    }
    if (this.loading) {
      this.more.replaceChildren(append(el("span", undefined, "cmp-apps__loading"), spinner("sm"), el("span", "Loading more apps…")));
      return;
    }
    this.more.replaceChildren(button("Show more apps", () => void this.loadMore(), "secondary"));
  }

  render(): void {
    this.renderChips();
    if (this.loading && !this.items.length) {
      this.summary.replaceChildren(append(el("span", undefined, "cmp-apps__loading"), spinner("sm"), el("span", this.query ? "Searching…" : "Loading apps…")));
      this.grid.replaceChildren(...cardSkeletons(9));
      this.more.replaceChildren();
      return;
    }
    if (this.error) {
      this.summary.replaceChildren();
      this.grid.replaceChildren(emptyState("alert", "Couldn't load the app catalog", this.error, button("Try again", () => void this.load(), "primary", { icon: "refresh" })));
      this.more.replaceChildren();
      return;
    }
    const total = this.page?.total ?? 0;
    this.summary.textContent = this.query
      ? plural(total, "app") + " match “" + this.query + "”"
      : this.category === "featured"
        ? "Popular apps people connect first"
        : plural(total, "app");
    if (!this.items.length) {
      this.grid.replaceChildren(emptyState("search", "No apps match “" + this.query + "”", "Try a different name, or search by what you want to do, like “invoices” or “tickets”.", button("Clear search", () => this.setQuery(""), "secondary")));
    } else {
      this.grid.replaceChildren(...this.items.map((item) => appCard(this.state, item, this.open)));
    }
    this.renderMore();
  }

  dispose(): void {
    clearTimeout(this.debounce);
    this.observer?.disconnect();
  }
}

/** Opens the app detail dialog, loading capabilities and auth details on demand. */
export function openAppDetails(state: PageState, slug: string, host: HTMLElement): void {
  const content = el("div", undefined, "cmp-detail");
  const container = el("div");
  host.append(container);
  let disposed = false;
  let details: AppDetails | undefined;
  const onPageEnd = () => close();
  state.signal.addEventListener("abort", onPageEnd, { once: true });
  let error: string | undefined;
  const unsubscribe = state.subscribe(() => render());
  const handle = state.host.components.mountDialog(container, {
    label: state.appName(slug),
    content,
    className: "cmp-dialog",
    style: "--openclaw-modal-width: 640px",
    onCancel: () => {
      close();
      return true;
    },
  });
  function close() {
    if (disposed) return;
    disposed = true;
    state.signal.removeEventListener("abort", onPageEnd);
    unsubscribe();
    handle.dispose();
    container.remove();
  }

  function render() {
    if (disposed) return;
    const name = details?.name ?? state.appName(slug);
    const accounts = state.connections?.filter((connection) => connection.toolkit === slug) ?? [];
    const head = el("header", undefined, "cmp-detail__head");
    const title = append(el("div", undefined, "cmp-detail__title"), el("h2", name, "cmp-detail__name"));
    const category = details?.category ? CATEGORY_LABELS.get(details.category) : undefined;
    const sub = [category, details ? plural(details.toolsCount, "action") : undefined, details?.triggersCount ? plural(details.triggersCount, "trigger") : undefined].filter(Boolean).join(" · ");
    if (sub) title.append(el("span", sub, "cmp-detail__meta"));
    const closeButton = button("", close, "ghost", { icon: "x", label: "Close" });
    closeButton.classList.add("cmp-button--icon");
    head.append(logo(slug, name, 56), title, closeButton);
    const body = el("div", undefined, "cmp-detail__body");
    const tagline = details?.tagline ?? state.apps.get(slug)?.tagline;
    if (tagline) body.append(el("p", tagline, "cmp-detail__tagline"));
    if (!details && !error) {
      body.append(skeleton("cmp-skeleton--line"), skeleton("cmp-skeleton--line cmp-skeleton--w70"), skeleton("cmp-skeleton--block"));
    } else if (error) {
      body.append(emptyState("alert", "Couldn't load details", error));
    } else if (details) {
      if (details.description) body.append(el("p", details.description, "cmp-detail__description"));
      const auth = details.noAuth
        ? ["No sign-in needed", "OpenClaw can use this app right away.", "ok"] as const
        : details.managedAuth.length
          ? ["One-click sign-in", "Composio handles " + details.managedAuth.map((mode) => mode.replace(/_/gu, " ").replace("OAUTH2", "OAuth")).join(", ") + " for you.", "ok"] as const
          : ["Bring your own credentials", "Composio has no managed sign-in for this app. Add an auth config in the Composio dashboard first.", "warn"] as const;
      const authRow = append(el("div", undefined, "cmp-detail__auth cmp-detail__auth--" + auth[2]), icon(auth[2] === "ok" ? "shield" : "key", 18), append(el("div"), el("strong", auth[0]), el("p", auth[1])));
      if (auth[2] === "warn") authRow.append(externalLink("Dashboard", "https://platform.composio.dev"));
      body.append(authRow);
      if (details.highlights.length) {
        const list = el("ul", undefined, "cmp-detail__tools");
        for (const tool of details.highlights) {
          const item = el("li", undefined, "cmp-tool");
          const text = append(el("div", undefined, "cmp-tool__text"), el("span", tool.name, "cmp-tool__name"));
          if (tool.description) text.append(el("span", tool.description, "cmp-tool__description"));
          item.append(icon(tool.destructive ? "alert" : "sparkle", 15), text);
          if (tool.destructive) item.append(pill("Changes data", "warn"));
          list.append(item);
        }
        body.append(el("h3", "What OpenClaw can do", "cmp-detail__section"), list);
        body.append(el("p", "Actions marked “Changes data” run only when you ask for them, under OpenClaw's approval policies.", "cmp-detail__hint"));
      }
    }
    if (accounts.length) {
      const list = el("ul", undefined, "cmp-accounts");
      for (const account of accounts) {
        const row = el("li", undefined, "cmp-account");
        row.append(
          append(el("div", undefined, "cmp-account__text"), el("span", account.alias ?? account.wordId ?? account.id, "cmp-account__name"), el("span", account.id, "cmp-account__id")),
          pill(connectionLabel(account.status), connectionTone(account.status)),
          confirmButton("Remove", "Confirm", (node) => void busy(node, "Removing…", () => state.remove(account)).catch((cause) => state.toast(errorMessage(cause), "danger"))),
        );
        list.append(row);
      }
      body.append(el("h3", "Your accounts", "cmp-detail__section"), list);
    }
    const foot = el("footer", undefined, "cmp-detail__foot");
    if (!details?.noAuth) {
      const appState = state.appState(slug);
      if (state.auth?.slug === slug) {
        foot.append(append(el("span", undefined, "cmp-chip cmp-chip--pending"), spinner("sm"), el("span", "Waiting for approval…")));
      } else {
        const connect = button(appState === "connected" ? "Connect another account" : appState === "attention" ? "Reconnect " + name : "Connect " + name, () => void state.connect(slug), appState === "connected" ? "secondary" : "primary", { icon: appState === "attention" ? "refresh" : "plus", size: "md" });
        connect.disabled = Boolean(state.auth);
        foot.append(connect);
      }
    }
    foot.append(button("Close", close, "ghost"));
    content.replaceChildren(head, body, foot);
  }

  render();
  state.feature.invoke("app.details", { slug }).then(
    (result) => {
      details = result;
      render();
    },
    (cause) => {
      error = errorMessage(cause);
      render();
    },
  );
}

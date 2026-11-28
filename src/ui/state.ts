import type { ControlUiHost } from "openclaw/plugin-sdk/control-ui";
import { createFeatureClient, type FeatureClientContract, type FeatureOutput } from "openclaw/plugin-sdk/feature-contract";
import type { contract } from "../contract.js";
import { errorMessage, titleCase, type Tone } from "./dom.js";

export const browserContract = {
  pluginId: "composio",
  operations: {
    status: { kind: "query" },
    "cli.install": { kind: "action" },
    "login.start": { kind: "action" },
    "login.poll": { kind: "action" },
    logout: { kind: "action" },
    "connections.list": { kind: "query" },
    "link.start": { kind: "action" },
    "catalog.list": { kind: "query" },
    "app.details": { kind: "query" },
    "connection.remove": { kind: "action" },
  },
} satisfies FeatureClientContract<typeof contract>;

export type Feature = ReturnType<typeof createFeatureClient<typeof contract>>;
export type Status = FeatureOutput<typeof contract, "status">;
export type Connection = FeatureOutput<typeof contract, "connections.list">["connections"][number];
export type CatalogPage = FeatureOutput<typeof contract, "catalog.list">;
export type CatalogItem = CatalogPage["items"][number];
export type AppDetails = FeatureOutput<typeof contract, "app.details">;
export type Tab = "overview" | "apps" | "connections" | "settings";

export const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ["overview", "Overview"],
  ["apps", "Apps"],
  ["connections", "Connections"],
  ["settings", "Settings"],
];

export type AuthFlow = {
  kind: "login" | "link";
  title: string;
  slug?: string;
  url?: string;
  startedAt: number;
  abort: AbortController;
  /** The tab opened during the click; navigated once the authorization link exists. */
  tab: Window | null;
};

const AUTH_WAIT_MS = 10 * 60_000;
const LINK_POLL_MS = 3_000;
const PENDING = new Set(["INITIALIZING", "INITIATED", "PENDING"]);

export function isAttention(connection: Connection): boolean {
  return connection.status === "EXPIRED" || connection.status === "FAILED" || connection.status === "INACTIVE";
}

export function connectionTone(status: string): Tone {
  if (status === "ACTIVE") return "ok";
  if (PENDING.has(status)) return "warn";
  if (status === "EXPIRED" || status === "FAILED" || status === "INACTIVE") return "danger";
  return "muted";
}

export function connectionLabel(status: string): string {
  if (status === "ACTIVE") return "Connected";
  if (PENDING.has(status)) return "Waiting for approval";
  if (status === "EXPIRED") return "Expired";
  if (status === "FAILED") return "Failed";
  if (status === "INACTIVE") return "Disabled";
  return titleCase(status.toLowerCase());
}

export type AppConnectionState = "connected" | "attention" | "pending" | "none";

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

type Listener = () => void;

/** Shared page data and flows; views subscribe and re-render on change. */
export class PageState {
  readonly feature: Feature;
  status?: Status;
  statusError?: string;
  connections?: Connection[];
  connectionsError?: string;
  loadingStatus = true;
  refreshing = false;
  auth?: AuthFlow;
  tab: Tab;
  readonly apps = new Map<string, Pick<CatalogItem, "slug" | "name" | "tagline" | "category">>();
  private readonly listeners = new Set<Listener>();
  private readonly toastListeners = new Set<(text: string, tone: Tone) => void>();

  constructor(
    readonly host: ControlUiHost,
    readonly signal: AbortSignal,
    initialTab: Tab,
    private readonly navigate: (tab: Tab, params?: Record<string, string>) => void,
  ) {
    this.feature = createFeatureClient<typeof contract>(browserContract, host);
    this.tab = initialTab;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onToast(listener: (text: string, tone: Tone) => void): () => void {
    this.toastListeners.add(listener);
    return () => this.toastListeners.delete(listener);
  }

  changed(): void {
    if (this.signal.aborted) return;
    for (const listener of this.listeners) listener();
  }

  toast(text: string, tone: Tone = "ok"): void {
    for (const listener of this.toastListeners) listener(text, tone);
  }

  show(tab: Tab, params: Record<string, string> = {}): void {
    this.tab = tab;
    this.navigate(tab, params);
    this.changed();
  }

  get ready(): boolean {
    return Boolean(this.status?.canManage && this.status.supported && this.status.signedIn);
  }

  appName(slug: string): string {
    return this.apps.get(slug)?.name ?? titleCase(slug);
  }

  remember(items: readonly CatalogItem[]): void {
    for (const item of items) {
      const entry: Pick<CatalogItem, "slug" | "name" | "tagline" | "category"> = { slug: item.slug, name: item.name };
      if (item.tagline) entry.tagline = item.tagline;
      if (item.category) entry.category = item.category;
      this.apps.set(item.slug, entry);
    }
  }

  appState(slug: string): AppConnectionState {
    const accounts = this.connections?.filter((connection) => connection.toolkit === slug) ?? [];
    if (accounts.some((connection) => connection.status === "ACTIVE")) return "connected";
    if (accounts.some((connection) => PENDING.has(connection.status))) return "pending";
    if (accounts.some(isAttention)) return "attention";
    return "none";
  }

  get attentionCount(): number {
    const slugs = new Set(
      (this.connections ?? []).filter(isAttention).map((connection) => connection.toolkit),
    );
    for (const slug of [...slugs]) {
      if (this.appState(slug) === "connected") slugs.delete(slug);
    }
    return slugs.size;
  }

  async refresh(options: { quiet?: boolean } = {}): Promise<void> {
    if (!options.quiet) {
      this.refreshing = true;
      this.changed();
    }
    try {
      this.status = await this.feature.invoke("status", {});
      this.statusError = undefined;
    } catch (error) {
      this.statusError = errorMessage(error);
    }
    this.loadingStatus = false;
    if (this.ready) {
      await this.loadConnections();
    } else {
      this.connections = undefined;
    }
    this.refreshing = false;
    this.changed();
  }

  async loadConnections(): Promise<void> {
    try {
      this.connections = (await this.feature.invoke("connections.list", {})).connections;
      this.connectionsError = undefined;
    } catch (error) {
      this.connectionsError = errorMessage(error);
    }
    void this.resolveNames();
  }

  private readonly resolving = new Set<string>();

  /** Looks up display names and taglines for connected apps the page has not seen yet. */
  private async resolveNames(): Promise<void> {
    const unknown = [...new Set((this.connections ?? []).map((connection) => connection.toolkit))].filter(
      (slug) => !this.apps.has(slug) && !this.resolving.has(slug),
    );
    if (!unknown.length) return;
    for (const slug of unknown) this.resolving.add(slug);
    await Promise.all(
      unknown.map(async (slug) => {
        try {
          const page = await this.feature.invoke("catalog.list", { query: slug, offset: 0, limit: 5 });
          const match = page.items.find((item) => item.slug === slug);
          if (match) this.remember([match]);
        } catch {
          return;
        }
      }),
    );
    this.changed();
  }

  cancelAuth(): void {
    const flow = this.auth;
    flow?.abort.abort();
    if (flow?.tab && !flow.tab.closed && !flow.url) flow.tab.close();
    this.auth = undefined;
    this.changed();
  }

  /** Opens a blank tab during the click so the authorization page is not blocked as a pop-up. */
  private openPlaceholder(): Window | null {
    try {
      const opened = window.open("about:blank", "_blank");
      if (opened) opened.opener = null;
      return opened;
    } catch {
      return null;
    }
  }

  private beginAuth(kind: AuthFlow["kind"], title: string, slug?: string): { flow: AuthFlow; signal: AbortSignal; tab: Window | null } {
    if (this.auth) this.cancelAuth();
    const tab = this.openPlaceholder();
    const flow: AuthFlow = { kind, title, startedAt: Date.now(), abort: new AbortController(), tab };
    if (slug) flow.slug = slug;
    this.auth = flow;
    this.changed();
    return { flow, signal: AbortSignal.any([flow.abort.signal, this.signal]), tab };
  }

  private present(flow: AuthFlow, url: string, tab: Window | null): void {
    flow.url = url;
    if (tab && !tab.closed) {
      tab.location.href = url;
    }
    this.changed();
  }

  private endAuth(flow: AuthFlow, tab: Window | null): void {
    if (this.auth === flow) this.auth = undefined;
    // A tab that never received the authorization page is still blank; close it.
    if (tab && !tab.closed && !flow.url) tab.close();
    this.changed();
  }

  async signIn(): Promise<void> {
    const { flow, signal, tab } = this.beginAuth("login", "Sign in to Composio");
    try {
      const { url } = await this.feature.invoke("login.start", {});
      if (signal.aborted || this.auth !== flow) return;
      this.present(flow, url, tab);
      const deadline = Date.now() + AUTH_WAIT_MS;
      while (!signal.aborted && Date.now() < deadline) {
        const result = await this.feature.invoke("login.poll", { timeoutSeconds: 15 });
        if (signal.aborted) return;
        if (result.signedIn) {
          this.toast("Signed in" + (result.account?.email ? " as " + result.account.email : ""));
          this.endAuth(flow, tab);
          await this.refresh({ quiet: true });
          return;
        }
      }
      if (!signal.aborted) this.toast("Sign-in timed out. Start again when you're ready.", "warn");
    } catch (error) {
      if (!signal.aborted) this.toast(errorMessage(error), "danger");
    } finally {
      this.endAuth(flow, tab);
    }
  }

  async connect(slug: string): Promise<void> {
    const name = this.appName(slug);
    const { flow, signal, tab } = this.beginAuth("link", "Connect " + name, slug);
    try {
      const started = await this.feature.invoke("link.start", { toolkit: slug });
      if (signal.aborted || this.auth !== flow) return;
      this.present(flow, started.url, tab);
      await this.loadConnections();
      this.changed();
      const deadline = Date.now() + AUTH_WAIT_MS;
      while (!signal.aborted && Date.now() < deadline) {
        await delay(LINK_POLL_MS, signal);
        if (signal.aborted) return;
        await this.loadConnections();
        const current = this.connections?.find((connection) => connection.id === started.connectionId);
        if (current?.status === "ACTIVE") {
          this.toast(name + " is connected");
          return;
        }
        if (current && !PENDING.has(current.status)) {
          this.toast(name + " connection " + connectionLabel(current.status).toLowerCase(), "danger");
          return;
        }
        this.changed();
      }
      if (!signal.aborted) this.toast("Authorization timed out. Try connecting again.", "warn");
    } catch (error) {
      if (!signal.aborted) this.toast(errorMessage(error), "danger");
    } finally {
      this.endAuth(flow, tab);
    }
  }

  async remove(connection: Connection): Promise<void> {
    await this.feature.invoke("connection.remove", { connectionId: connection.id });
    this.connections = this.connections?.filter((item) => item.id !== connection.id);
    this.toast("Removed " + this.appName(connection.toolkit) + " account");
    this.changed();
    await this.loadConnections();
    this.changed();
  }

  async install(): Promise<void> {
    const result = await this.feature.invoke("cli.install", {});
    this.toast("Installed Composio CLI" + (result.version ? " " + result.version : ""));
    await this.refresh({ quiet: true });
  }

  async signOut(): Promise<void> {
    await this.feature.invoke("logout", {});
    this.toast("Signed out of Composio", "muted");
    await this.refresh({ quiet: true });
  }
}

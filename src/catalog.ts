import { isToolkitSlug, toolkitSearchTerm } from "./directory.js";

const CATALOG_TTL_MS = 60 * 60_000;
const PUBLIC_CATALOG_URL = "https://docs.composio.dev/data/toolkits-list.json";
const MAX_PUBLIC_BYTES = 2 * 1024 * 1024;
const MAX_PUBLIC_ROWS = 8_000;

export type AppIdentity = { slug: string; name: string };
type Resolution = { app: AppIdentity } | { ambiguous: string[] } | { suggestions: string[] };
type PublicCatalogOptions = { fetch?: typeof fetch; timeoutMs?: number };

// Project before caching or returning anything: catalog metadata does not belong in chat.
function appIdentity(value: unknown): AppIdentity {
  if (!value || typeof value !== "object" || !("slug" in value) || !isToolkitSlug(value.slug) ||
      !("name" in value) || typeof value.name !== "string" || !value.name.trim() || value.name !== value.name.trim() ||
      value.name.length > 80 || /[\p{C}<>@]|:\/\//u.test(value.name)) {
    throw new Error("Invalid Composio catalog identity");
  }
  return { slug: value.slug, name: value.name };
}

async function readPublicApps(options: PublicCatalogOptions): Promise<AppIdentity[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 3_000);
  try {
    const response = await (options.fetch ?? fetch)(PUBLIC_CATALOG_URL, {
      redirect: "error", credentials: "omit", signal: controller.signal,
    });
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_PUBLIC_BYTES) {
      throw new Error("Invalid Composio catalog response");
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PUBLIC_BYTES) throw new Error("Composio catalog exceeds size limit");
      chunks.push(value);
    }
    const rows: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)));
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX_PUBLIC_ROWS) throw new Error("Invalid Composio catalog list");
    const apps = rows.map(appIdentity);
    if (new Set(apps.map((app) => app.slug)).size !== apps.length) throw new Error("Duplicate Composio toolkit slug");
    return apps;
  } finally {
    clearTimeout(timeout);
    controller.abort(); // Also stops a response that exceeded the limit before its body ended.
  }
}

function exactApp(apps: AppIdentity[], term: string): Exclude<Resolution, { suggestions: string[] }> | undefined {
  const slug = apps.find((app) => app.slug === term);
  if (slug) return { app: slug };
  const named = apps.filter((app) => app.name.toLowerCase() === term);
  if (named.length === 1) return { app: named[0]! };
  if (named.length > 1) return { ambiguous: named.slice(0, 3).map((app) => app.slug) };
  return undefined;
}

// Only score suggestions; a fuzzy match must never select an app to connect.
function closeness(term: string, label: string): number {
  if (term.length > 1 && label.includes(term)) return (label.length - term.length) / label.length;
  if (Math.abs(term.length - label.length) > 2) return Infinity;
  const row = Array.from({ length: label.length + 1 }, (_, index) => index);
  for (let i = 1; i <= term.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= label.length; j++) {
      const old = row[j]!;
      row[j] = Math.min(old + 1, row[j - 1]! + 1, previous + Number(term[i - 1] !== label[j - 1]));
      previous = old;
    }
  }
  const distance = row[label.length]!;
  return distance <= Math.min(2, Math.floor(term.length / 2)) ? distance : Infinity;
}

type Cached<T> = { value: T; expiresAt: number };

/** Resolves an app name against Composio's public catalog, which needs no account. */
export class Catalog {
  private publicApps?: Cached<AppIdentity[]>;
  private loadingPublic?: Promise<AppIdentity[]>;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly publicOptions: PublicCatalogOptions = {},
  ) {}

  private async publicCatalog(): Promise<AppIdentity[]> {
    if (this.publicApps && this.publicApps.expiresAt > this.now()) return this.publicApps.value;
    this.loadingPublic ??= readPublicApps(this.publicOptions).then((apps) => {
      this.publicApps = { value: apps, expiresAt: this.now() + CATALOG_TTL_MS };
      return apps;
    }).finally(() => { this.loadingPublic = undefined; });
    return this.loadingPublic;
  }

  async resolveApp(app: string): Promise<Resolution> {
    const term = toolkitSearchTerm(app);
    const apps = await this.publicCatalog();
    const exact = exactApp(apps, term);
    if (exact) return exact;
    const ranked = apps.map(({ name, slug }) => ({ name, score: Math.min(closeness(term, name.toLowerCase()), closeness(term, slug)) }))
      .filter(({ score }) => Number.isFinite(score)).sort((a, b) => a.score - b.score);
    return { suggestions: [...new Set(ranked.map(({ name }) => name))].slice(0, 3) };
  }
}

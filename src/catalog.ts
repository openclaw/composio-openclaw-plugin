import type { ComposioCli, Toolkit, ToolkitInfo, ToolSummary } from "./cli.js";
import { CATEGORIES, DIRECTORY, directoryEntry, isCategory, type CategoryId } from "./directory.js";

const CATALOG_TTL_MS = 60 * 60_000;
const SEARCH_TTL_MS = 10 * 60_000;
const DETAILS_TTL_MS = 30 * 60_000;
const CATALOG_SIZE = 1000;
const MAX_CACHED_SEARCHES = 50;

export type CatalogItem = Toolkit & { category?: CategoryId; tagline?: string; featured: boolean };

export type CatalogPage = {
  items: CatalogItem[];
  total: number;
  catalogSize: number;
  categories: { id: CategoryId; label: string; count: number }[];
};

export type AppDetails = ToolkitInfo & {
  category?: CategoryId;
  tagline?: string;
  highlights: ToolSummary[];
};

type Cached<T> = { value: T; expiresAt: number };

function decorate(toolkit: Toolkit): CatalogItem {
  const entry = directoryEntry(toolkit.slug);
  const item: CatalogItem = { ...toolkit, featured: entry?.featured === true };
  if (entry) {
    item.category = entry.category;
    item.tagline = entry.tagline;
  }
  return item;
}

function matches(item: CatalogItem, needle: string): boolean {
  return (
    item.slug.includes(needle) ||
    item.name.toLowerCase().includes(needle) ||
    item.description.toLowerCase().includes(needle) ||
    (item.tagline?.toLowerCase().includes(needle) ?? false)
  );
}

/** Caches Composio's app catalog and joins it with the curated directory. */
export class Catalog {
  private catalog?: Cached<CatalogItem[]>;
  private loading?: Promise<CatalogItem[]>;
  private readonly searches = new Map<string, Cached<CatalogItem[]>>();
  private readonly details = new Map<string, Cached<AppDetails>>();

  constructor(
    private readonly cli: Pick<ComposioCli, "toolkits" | "toolkitInfo" | "toolHighlights">,
    private readonly now: () => number = Date.now,
  ) {}

  private async all(): Promise<CatalogItem[]> {
    if (this.catalog && this.catalog.expiresAt > this.now()) {
      return this.catalog.value;
    }
    this.loading ??= this.load().finally(() => {
      this.loading = undefined;
    });
    return await this.loading;
  }

  private async load(): Promise<CatalogItem[]> {
    const toolkits = await this.cli.toolkits({ limit: CATALOG_SIZE });
    const known = new Set(toolkits.map((toolkit) => toolkit.slug));
    // Curated apps beyond the first page of the popularity-ordered catalog are looked up by name.
    const missing = Object.keys(DIRECTORY).filter((slug) => !known.has(slug));
    const found = await Promise.all(
      missing.map(async (slug) => {
        try {
          return (await this.cli.toolkits({ query: slug, limit: 5 })).find((toolkit) => toolkit.slug === slug);
        } catch {
          return undefined;
        }
      }),
    );
    const items = [...toolkits, ...found.filter((toolkit): toolkit is Toolkit => Boolean(toolkit))].map(decorate);
    this.catalog = { value: items, expiresAt: this.now() + CATALOG_TTL_MS };
    return items;
  }

  private async search(needle: string, local: CatalogItem[]): Promise<CatalogItem[]> {
    const cached = this.searches.get(needle);
    let remote: CatalogItem[];
    if (cached && cached.expiresAt > this.now()) {
      remote = cached.value;
    } else {
      remote = (await this.cli.toolkits({ query: needle, limit: 60 })).map(decorate);
      if (this.searches.size >= MAX_CACHED_SEARCHES) {
        this.searches.delete(this.searches.keys().next().value as string);
      }
      this.searches.set(needle, { value: remote, expiresAt: this.now() + SEARCH_TTL_MS });
    }
    const seen = new Set(local.map((item) => item.slug));
    return [...local, ...remote.filter((item) => !seen.has(item.slug))];
  }

  async list(input: {
    query?: string;
    category?: string;
    offset: number;
    limit: number;
  }): Promise<CatalogPage> {
    const items = await this.all();
    const categories = CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label,
      count: items.filter((item) => item.category === category.id).length,
    }));
    let selected = items;
    const category = input.category && isCategory(input.category) ? input.category : undefined;
    if (category) {
      selected = selected.filter((item) => item.category === category);
    } else if (input.category === "featured") {
      selected = selected.filter((item) => item.featured);
    }
    const needle = input.query?.trim().toLowerCase();
    if (needle) {
      selected = selected.filter((item) => matches(item, needle));
      if (!category && input.category !== "featured" && needle.length >= 2 && selected.length < 24) {
        selected = await this.search(needle, selected);
      }
      selected = selected
        .map((item, index) => ({ item, index, exact: item.slug === needle || item.name.toLowerCase() === needle }))
        .sort((left, right) => Number(right.exact) - Number(left.exact) || left.index - right.index)
        .map((entry) => entry.item);
    } else if (!category && input.category !== "featured") {
      selected = [...selected.filter((item) => item.featured), ...selected.filter((item) => !item.featured)];
    }
    return {
      items: selected.slice(input.offset, input.offset + input.limit),
      total: selected.length,
      catalogSize: items.length,
      categories,
    };
  }

  async appDetails(slug: string): Promise<AppDetails> {
    const cached = this.details.get(slug);
    if (cached && cached.expiresAt > this.now()) {
      return cached.value;
    }
    const [info, highlights] = await Promise.all([
      this.cli.toolkitInfo(slug),
      this.cli.toolHighlights(slug, 8).catch(() => []),
    ]);
    const entry = directoryEntry(info.slug);
    const details: AppDetails = { ...info, highlights };
    if (entry) {
      details.category = entry.category;
      details.tagline = entry.tagline;
    }
    this.details.set(slug, { value: details, expiresAt: this.now() + DETAILS_TTL_MS });
    return details;
  }
}

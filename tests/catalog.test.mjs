import assert from "node:assert/strict";
import test from "node:test";
import { Catalog } from "../dist/catalog.js";
import { parseToolInfoFixture } from "./fixtures.mjs";
import { CATEGORIES, DIRECTORY } from "../dist/directory.js";
import { parseToolkitInfo, parseToolkits, parseTools } from "../dist/cli.js";

const toolkit = (slug, extra = {}) => ({ slug, name: slug.toUpperCase(), description: slug + " app", toolsCount: 3, triggersCount: 0, noAuth: false, ...extra });

function fakeCli(pages) {
  const calls = [];
  return {
    calls,
    toolkits: async (options) => {
      calls.push(options);
      if (options.query) return pages.search?.[options.query] ?? [];
      return pages.all;
    },
    toolkitInfo: async (slug) => ({ slug, name: slug, description: "", toolsCount: 1, triggersCount: 0, noAuth: false, managedAuth: ["OAUTH2"], authModes: ["OAUTH2"] }),
    toolHighlights: async () => [{ name: "Send", description: "Sends", destructive: false }],
  };
}

test("every curated app has a unique slug and a known category", () => {
  const ids = new Set(CATEGORIES.map((category) => category.id));
  for (const [slug, entry] of Object.entries(DIRECTORY)) {
    assert.match(slug, /^[a-z0-9][a-z0-9_-]*$/u);
    assert.ok(ids.has(entry.category), slug);
    assert.ok(entry.tagline.length > 10 && entry.tagline.length <= 160, slug);
  }
});

test("lists featured apps first and decorates curated entries", async () => {
  const cli = fakeCli({ all: [toolkit("obscure"), toolkit("gmail"), toolkit("slack")] });
  const catalog = new Catalog(cli);
  const page = await catalog.list({ offset: 0, limit: 10 });
  assert.deepEqual(page.items.map((item) => item.slug), ["gmail", "slack", "obscure"]);
  assert.equal(page.items[0].category, "email");
  assert.ok(page.items[0].tagline);
  assert.equal(page.items[2].category, undefined);
  assert.equal(page.categories.find((category) => category.id === "email").count, 1);
});

test("looks up curated apps missing from the first catalog page once", async () => {
  const cli = fakeCli({ all: [toolkit("gmail")], search: { vercel: [toolkit("vercel"), toolkit("v0")] } });
  const catalog = new Catalog(cli);
  const page = await catalog.list({ category: "developer", offset: 0, limit: 10 });
  assert.deepEqual(page.items.map((item) => item.slug), ["vercel"]);
  const lookups = cli.calls.length;
  await catalog.list({ offset: 0, limit: 10 });
  assert.equal(cli.calls.length, lookups, "catalog is cached");
});

test("searches beyond the cached catalog when local matches are few", async () => {
  const cli = fakeCli({ all: [toolkit("gmail")], search: { acme: [toolkit("acme_crm")] } });
  const catalog = new Catalog(cli);
  const page = await catalog.list({ query: "acme", offset: 0, limit: 10 });
  assert.deepEqual(page.items.map((item) => item.slug), ["acme_crm"]);
});

test("ranks exact matches first", async () => {
  const cli = fakeCli({ all: [toolkit("slackbot", { name: "Slackbot" }), toolkit("slack", { name: "Slack" })] });
  const page = await new Catalog(cli).list({ query: "slack", offset: 0, limit: 10 });
  assert.equal(page.items[0].slug, "slack");
});

test("caches app details", async () => {
  const cli = fakeCli({ all: [] });
  let infos = 0;
  cli.toolkitInfo = async (slug) => { infos += 1; return { slug, name: "Gmail", description: "", toolsCount: 1, triggersCount: 0, noAuth: false, managedAuth: [], authModes: [] }; };
  const catalog = new Catalog(cli);
  const details = await catalog.appDetails("gmail");
  await catalog.appDetails("gmail");
  assert.equal(infos, 1);
  assert.equal(details.category, "email");
  assert.equal(details.highlights.length, 1);
});

test("parses the CLI's catalog, details, and tool output", () => {
  const toolkits = parseToolkits(JSON.stringify([
    { name: "Gmail", slug: "gmail", description: "Mail", tools_count: 61, triggers_count: 2, is_no_auth: false, enabled: true },
    { name: "Off", slug: "off", enabled: false },
    { name: "Bad", slug: "--flag" },
  ]));
  assert.deepEqual(toolkits, [{ slug: "gmail", name: "Gmail", description: "Mail", toolsCount: 61, triggersCount: 2, noAuth: false }]);
  const info = parseToolkitInfo(parseToolInfoFixture);
  assert.deepEqual(info.managedAuth, ["OAUTH2"]);
  assert.equal(info.toolsCount, 61);
  const tools = parseTools(JSON.stringify([{ slug: "A", name: "Delete", description: "x", tags: ["destructiveHint"] }, { slug: "B", name: "Read" }]), 8);
  assert.deepEqual(tools, [{ name: "Delete", description: "x", destructive: true }, { name: "Read", description: "", destructive: false }]);
});

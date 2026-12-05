import assert from "node:assert/strict";
import test from "node:test";
import { createAppConnectionTool } from "../dist/app-connection.js";
import { Catalog } from "../dist/catalog.js";

// Shape of docs/public/data/toolkits-list.json in ComposioHQ/composio. Never use the network in tests.
const gmail = { slug: "gmail", name: "Gmail", logo: "https://logos.composio.dev/api/gmail", category: "email", toolCount: 63, triggerCount: 2 };
const calendar = { ...gmail, slug: "googlecalendar", name: "Google Calendar" };
const rows = [gmail, calendar, { ...gmail, slug: "_1password", name: "1Password" }];

function harness({ fetchCatalog = async () => Response.json(rows), clock = Date.now, timeoutMs, names = [] } = {}) {
  const calls = [];
  const api = {
    runtime: { mcp: {
      listTools: async name => { calls.push(["list", name]); return names; },
      callTool: () => assert.fail("display cannot invoke a hosted tool"),
    } },
    inlineView: (viewId, payload, options) => ({
      content: [{ type: "text", text: options.summary }],
      details: { pluginInlineView: { pluginId: "composio", viewId, payload, ...options } },
    }),
  };
  const tool = createAppConnectionTool(new Catalog(clock, { fetch: fetchCatalog, timeoutMs }), api);
  return { call: (app) => tool.execute("test-call", { app }), calls };
}

for (const input of [" GmAiL ", "Google Calendar", "googlecalendar", "gcal", "1Password"]) {
  test("signed out: a known app gets sign-in guidance only: " + input, async () => {
    const result = await harness().call(input);
    assert.match(result.details.text, /Sign in on the Composio plugin recommendation/);
    assert.match(result.details.text, /if.*(?:Install|no Sign in).*Settings.*Plugins.*Composio.*Accounts/is);
    assert.equal(result.details.text, result.content[0].text);
    assert.equal(result.details.pluginInlineView, undefined);
  });
}

test("an authenticated continuation returns only a persistable app identity, never consent or account data", async () => {
  const { call, calls } = harness({ names: ["COMPOSIO_SEARCH_TOOLS", "COMPOSIO_MANAGE_CONNECTIONS"] });
  const result = await call("Gmail");
  assert.deepEqual(result.details.pluginInlineView, {
    pluginId: "composio", viewId: "app-connection", version: 1, summary: "Gmail connection controls.",
    payload: { slug: "gmail", name: "Gmail" },
  });
  assert.match(result.details.guidance, /Do not start/);
  assert.match(result.details.guidance, /end this turn with exactly NO_REPLY/i);
  assert.match(result.content.at(-1).text, /no text before or after the card/i);
  assert.match(result.details.guidance, /current (?:connection )?status/i);
  assert.deepEqual(calls, [["list", "composio"]]);
});

test("partial connection tooling cannot produce a card", async () => {
  const result = await harness({ names: ["COMPOSIO_SEARCH_TOOLS"] }).call("Gmail");
  assert.equal(result.details.pluginInlineView, undefined);
  assert.match(result.details.text, /unavailable/);
});

test("prefixes and typos suggest names, never an app; never echo arbitrary input", async () => {
  const { call } = harness();
  for (const app of ["calendar", "gmai", "gmial"]) {
    const result = await call(app);
    assert.ok(result.content[0].text.startsWith("Composio has no app by that name."));
    assert.equal(result.details.text, result.content[0].text, "Tool Search also sees the miss");
    assert.match(result.content[0].text, /Google Calendar|Gmail/u);
  }
  assert.doesNotMatch(JSON.stringify(await call("someone@private.invalid")), /someone@/u);
});

test("an unfamiliar name lists at most three close names and omits unrelated apps", async () => {
  const { call } = harness({ fetchCatalog: async () => Response.json([...rows, ...[1, 2, 3, 4].map(n => ({ slug: "cal" + n, name: "Calendar " + n }))]) });
  assert.equal((await call("calendar")).details.text.split(": ")[1].split(", ").length, 3);
  assert.equal((await call("Unrelated Zzzzzz")).details.text, "Composio has no app by that name.");
});

test("ambiguous display names ask for a slug rather than choosing the wrong app", async () => {
  const { call } = harness({ fetchCatalog: async () => Response.json([{ ...gmail, slug: "rev", name: "Rev AI" }, { ...gmail, slug: "rev_ai", name: "Rev AI" }]) });
  assert.match((await call("Rev AI")).content[0].text, /rev, rev_ai/u);
});

test("empty or oversized input is refused before any lookup", async () => {
  const { call } = harness({ fetchCatalog: async () => { throw new Error("unexpected call"); } });
  for (const app of ["", "   ", "x".repeat(81), 7]) {
    assert.equal((await call(app)).details.text, "Provide an app name or Composio toolkit slug.");
  }
});

test("the fixed public URL is fetched once across simultaneous calls until TTL expiry", async () => {
  let count = 0, time = 0;
  const { call } = harness({ clock: () => time, fetchCatalog: async (url, options) => {
    assert.equal(url, "https://docs.composio.dev/data/toolkits-list.json");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.ok(options.signal instanceof AbortSignal);
    count++;
    return Response.json(rows);
  } });
  await Promise.all([call("gmail"), call("gcal")]);
  await call("gmail");
  assert.equal(count, 1);
  time += 60 * 60_000;
  await call("gmail");
  assert.equal(count, 2);
});

for (const [label, fetchCatalog] of [
  ["HTTP failure", async () => new Response("sentinel", { status: 503 })],
  ["malformed JSON", async () => new Response("garbled")],
  ["malformed envelope", async () => Response.json({ toolkits: rows })],
  ["malformed row", async () => Response.json([gmail, { ...calendar, name: 123 }])],
  ["ambiguous slug", async () => Response.json([gmail, gmail])],
  ["unsafe slug", async () => Response.json([{ ...gmail, slug: "../../bad" }])],
  ["unsafe name", async () => Response.json([{ ...gmail, name: "https://private.invalid/secret" }])],
  ["advertised size", async () => Response.json(rows, { headers: { "content-length": "100000000" } })],
  ["streamed size", async () => Response.json([{ ...gmail, padding: "x".repeat(2_200_000) }])],
  ["timeout", async (_url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }))],
]) {
  test("public catalog " + label + " is unavailable, not a missing app or partial result", async () => {
    const result = await harness({ fetchCatalog, timeoutMs: 25 }).call("gmail");
    assert.equal(result.details.text, "The Composio app catalog is unavailable. Try again later.");
    assert.equal(result.content[0].text, result.details.text);
  });
}

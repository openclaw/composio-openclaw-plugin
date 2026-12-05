import assert from "node:assert/strict";
import test from "node:test";
import { createAppConnectionTool } from "../dist/app-connection.js";
import { Catalog } from "../dist/catalog.js";

// Shape of docs/public/data/toolkits-list.json in ComposioHQ/composio. Never use the network in tests.
const gmail = { slug: "gmail", name: "Gmail", logo: "https://logos.composio.dev/api/gmail", category: "email", toolCount: 63, triggerCount: 2 };
const calendar = { ...gmail, slug: "googlecalendar", name: "Google Calendar" };
const rows = [gmail, calendar, { ...gmail, slug: "_1password", name: "1Password" }];

function harness({ fetchCatalog = async () => Response.json(rows), clock = Date.now, timeoutMs } = {}) {
  const tool = createAppConnectionTool(new Catalog(clock, { fetch: fetchCatalog, timeoutMs }));
  assert.equal(tool.name, "composio_app_connection");
  return { call: (app) => tool.execute("test-call", { app }) };
}

for (const input of [" GmAiL ", "Google Calendar", "googlecalendar", "gcal", "1Password"]) {
  test("exact public name, slug or alias is offered: " + input, async () => {
    const result = await harness().call(input);
    assert.match(result.content[0].text, /^Composio offers this app\./u);
  });
}

test("a known app gets one answer that holds signed in or out, and never a card", async () => {
  const result = await harness().call("gmail");
  const { text } = result.details;
  assert.equal(result.content.length, 1);
  assert.equal(text, result.content[0].text, "Tool Search and Code Mode read details");
  assert.equal(result.details.pluginInlineView, undefined);
  // The agent, not the plugin, can tell the two states apart.
  assert.match(text, /none of Composio's own tools \(their names contain COMPOSIO_\), Composio is not signed in/u);
  assert.match(text, /If you do have those tools, Composio is signed in/u);
  assert.match(text, /Sign in button on the Composio plugin recommendation in this chat/u);
  assert.match(text, /if that recommendation is not in this chat/iu);
  assert.match(text, /message\(action: "send", clawhub: \{plugin: "@composio\/composio"\}\)/u);
  assert.match(text, /Do not start sign-in yourself or send a sign-in link/u);
  assert.doesNotMatch(text, /Gmail|showing.*card|now visible/iu, "the app is never announced");
  assert.doesNotMatch(JSON.stringify(result), /https?:|\bCLI\b|curl |composio (login|link|upgrade)/iu);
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

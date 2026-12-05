// Browser contract test only. After a local build: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/harness/app-card.mjs
import assert from "node:assert/strict";
import { createHarnessServer } from "./server.mjs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const server = await createHarnessServer();
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const fakeConsent = "https://connect.composio.dev/link/fixture-only";
const ctx = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce" });
const external = [], errors = [];
await ctx.route("**/*", route => {
  const url = route.request().url();
  if (new URL(url).origin === origin) return route.continue();
  if (url === fakeConsent) return route.fulfill({ contentType: "text/plain", body: "Offline approval fixture" });
  external.push(url);
  return route.abort();
});
const p = await ctx.newPage();
p.setDefaultTimeout(6000);
p.on("pageerror", e => errors.push(e.message));
const root = p.locator("#app");
const status = label => root.getByText(label, { exact: true }).waitFor();
const button = label => root.getByRole("button", { name: label, exact: true });
async function open(scenario) { await p.goto(origin + "/?card&scenario=" + scenario); await p.waitForFunction(() => !!window.__harness); }
const patch = data => p.evaluate(v => Object.assign(window.__harness.gateway.state, v), data);
const focus = () => p.evaluate(() => window.dispatchEvent(new Event("focus")));
const calls = () => p.evaluate(() => window.__harness.gateway.calls.map(c => c.method.replace(/^composio\./u, "")));
const remount = () => p.evaluate(() => window.__harness.mountCard());
const off = () => p.evaluate(() => window.__harness.disposeCard());
async function proof(label) { if (process.env.SCREENSHOTS) await root.locator(".cmp-connection-frame").screenshot({ path: process.env.SCREENSHOTS + "/" + label + ".png" }); }
try {
  await open("signedout");
  assert.deepEqual(await calls(), ["link.status"]);
  assert.equal(await root.textContent(), "");
  await remount(); await focus();
  assert.equal(await root.locator("img, button").count(), 0);
  await open("viewer"); await status("Permission required");
  assert.deepEqual(await calls(), []);
  assert.equal(await root.locator("img, button").count(), 0);
  await open("signedin"); await button("Connect").waitFor();
  await remount(); await focus(); await button("Connect").waitFor();
  await button("Connect").evaluate(b => b.click());
  assert.ok((await calls()).every(c => c === "link.status"));
  assert.equal(ctx.pages().length, 1);
  const row = await root.locator(".cmp-connection").elementHandle();
  await proof("connect");
  await patch({ url: fakeConsent });
  const [popup] = await Promise.all([ctx.waitForEvent("page"), button("Connect").click()]);
  await popup.waitForURL(fakeConsent);
  assert.equal(await popup.evaluate(() => opener), null);
  await popup.close(); await p.bringToFront();
  await status("Waiting for authorization");
  await patch({ card: "connected" });
  // No additional agent turn, user gesture, popup callback or click. A read-only poll checks the fixture.
  await status("Connected");
  assert.ok(await row.evaluate(el => el === document.querySelector(".cmp-connection")));
  assert.equal(await root.getByRole("button").count(), 0);
  assert.deepEqual((await calls()).filter(c => c !== "link.status"), ["link.start"]);
  await proof("connected");
  await remount(); await status("Connected");
  await patch({ card: "reconnect" }); await focus(); await button("Reconnect").waitFor();
  await patch({ signedIn: false }); await focus();
  await p.waitForFunction(() => !document.querySelector(".cmp-connection"));
  assert.equal(await root.textContent(), "");

  await open("signedin"); await button("Connect").waitFor();
  await patch({ url: "https://connect.composio.dev.invalid/link/untrusted" });
  await button("Connect").click(); await status("Connection status unavailable");
  await p.waitForFunction(() => !!document.querySelector('[role="alert"]')?.textContent);
  assert.equal(await button("Connect").count(), 0);
  assert.deepEqual((await calls()).filter(c => c !== "link.status"), ["link.start"]);
  await button("Check status").click(); await button("Connect").waitFor();
  assert.equal((await calls()).filter(c => c === "link.start").length, 1);

  await open("signedin"); await button("Connect").waitFor();
  await patch({ delay: "link.start" });
  const [blank] = await Promise.all([ctx.waitForEvent("page"), button("Connect").click()]);
  await p.evaluate(() => window.__harness.setAdmin(false));
  await status("Permission required");
  await p.evaluate(() => window.__harness.gateway.release());
  assert.equal(await button("Reopen authorization").count(), 0);
  assert.equal(await root.getByRole("button").count(), 0);
  await p.waitForFunction(() => document.hasFocus() || !document.hidden);
  assert.ok(blank.isClosed());

  await open("signedin"); await button("Connect").waitFor();
  await patch({ card: "pending" }); await p.clock.install(); await focus();
  await status("Waiting for authorization");
  await p.clock.fastForward(610_000);
  await status("Connection status unavailable");
  const before = (await calls()).length;
  await p.clock.fastForward(610_000);
  assert.equal((await calls()).length, before);
  await off(); await focus(); await p.clock.fastForward(610_000);
  assert.equal((await calls()).length, before);
  assert.equal(await root.textContent(), "");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log("PASS isolated inline card: scoped reads on mount/replay, trusted Connect only, provider-link validation, verified receipt in place, role downgrade, deadline and disposal (fixture only).");
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

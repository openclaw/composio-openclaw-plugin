// Offline contract against the built UI. SCREENSHOTS captures both themes; the optional
// OPENCLAW_CONTROL_UI_STYLES points to the host's ui/src/styles for its actual card tokens.
import assert from "node:assert/strict";
import { checkCardLayout, saveMeasurements } from "./card-layout.mjs";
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
  external.push(new URL(url).origin);
  return route.abort();
});
await ctx.addInitScript(() => {
  const real = window.open.bind(window);
  window.attempts = [];
  window.open = (...args) => {
    window.attempts.push(args);
    if (window.blockPopup) return null;
    return real(...args);
  };
});
const p = await ctx.newPage();
p.setDefaultTimeout(10000);
p.on("pageerror", e => errors.push(e.message));
const root = p.locator("#app");
const status = label => root.getByText(label, { exact: true }).waitFor();
const button = label => root.getByRole("button", { name: label, exact: true });
async function open(scenario) {
  const reference = process.env.OPENCLAW_CONTROL_UI_STYLES ? "&reference=source" : "";
  await p.goto(origin + "/?card&scenario=" + scenario + reference);
  await p.waitForFunction(() => !!window.__harness);
}
const patch = data => p.evaluate(v => Object.assign(window.__harness.gateway.state, v), data);
const focus = () => p.evaluate(() => window.dispatchEvent(new Event("focus")));
const calls = () => p.evaluate(() => window.__harness.gateway.calls.map(c => c.method.replace(/^composio\./u, "")));
const attempts = () => p.evaluate(() => window.attempts);
const remount = () => p.evaluate(() => window.__harness.mountCard());
const release = () => p.evaluate(() => window.__harness.gateway.release());
const signedIn = "You're signed in to Composio. Connect Gmail below to finish.";
const connected = "You're signed in to Composio, and Gmail is already connected.";
const check = (label, status, action, preamble = signedIn, flags = {}) => checkCardLayout(p, label, { status, action, preamble, ...flags });
const safeOpen = [fakeConsent, "_blank", "noopener,noreferrer"];
async function withPopup(click) {
  const [popup] = await Promise.all([ctx.waitForEvent("page"), click()]);
  await popup.waitForURL(fakeConsent);
  assert.equal(await popup.evaluate(() => opener), null);
  await popup.close(); await p.bringToFront();
}
try {
  await open("signedout");
  assert.deepEqual(await calls(), ["link.status"]);
  assert.equal(await root.textContent(), "");
  await remount(); await focus();
  assert.equal(await root.locator("img, button").count(), 0);

  await open("viewer"); await status("Permission required");
  await check("permission-required", "Permission required", "Check status", "Only an administrator can check the connection to Gmail.", { disabled: true });
  assert.deepEqual(await calls(), []);

  await open("unavailable"); await status("Connection status unavailable");
  const unknown = "OpenClaw couldn't check the connection to Gmail.";
  await check("unavailable", "Connection status unavailable", "Check status", unknown);
  await p.evaluate(() => window.__harness.setConnected(false));
  await check("offline", "Connection status unavailable", "Check status", unknown, { disabled: true });

  await open("signedin"); await button("Connect").waitFor();
  await patch({ delay: "link.status", card: "connected" }); await remount();
  await root.getByRole("status", { name: "Checking connection status" }).waitFor();
  await checkCardLayout(p, "checking");
  assert.equal(await root.locator("img, button").count(), 0);
  assert.ok((await calls()).every(c => c === "link.status"));
  await release(); await status("Connected");
  await check("connected", "Connected", "Manage", connected, { success: true });
  await button("Manage").evaluate(b => b.click()); await status("Connected");
  await button("Manage").click();
  await status("Apps and connections");
  await root.getByText(/does not list Composio's apps or your connected accounts/).waitFor();
  assert.ok((await calls()).includes("plugins.inspect"));

  await open("signedin"); await button("Connect").waitFor();
  await remount(); await focus(); await button("Connect").waitFor();
  await check("connect", "Not connected", "Connect");
  await button("Connect").evaluate(b => b.click());
  assert.ok((await calls()).every(c => c === "link.status"));
  assert.deepEqual(await attempts(), []);
  const row = await root.locator(".cmp-connection").elementHandle();
  await patch({ delay: "link.start", url: fakeConsent });
  await p.evaluate(() => { window.blockPopup = true; });
  await button("Connect").click(); await status("Preparing authorization");
  assert.equal(ctx.pages().length, 1);
  assert.deepEqual(await attempts(), []); // Not even a transient about:blank open.
  await check("preparing", "Preparing authorization", "Connect", signedIn, { busy: true, disabled: true });
  await release(); await status("Waiting for authorization");
  assert.deepEqual(await attempts(), [safeOpen]); // The simulated browser refused the late open.
  await check("waiting-open", "Waiting for authorization", "Open authorization", signedIn, { busy: true });
  await p.evaluate(() => { window.blockPopup = false; });
  await button("Open authorization").evaluate(b => b.click());
  assert.deepEqual(await attempts(), [safeOpen]);
  await withPopup(() => button("Open authorization").click());
  await check("waiting-reopen", "Waiting for authorization", "Reopen authorization", signedIn, { busy: true });
  await withPopup(() => button("Reopen authorization").click());
  assert.deepEqual(await attempts(), [safeOpen, safeOpen, safeOpen]);
  await patch({ card: "connected" });
  await status("Connected"); // Read-only poll, without a callback, focus or another user action.
  assert.ok(await row.evaluate(el => el === document.querySelector(".cmp-connection")));
  assert.deepEqual((await calls()).filter(c => c !== "link.status"), ["link.start"]);
  await remount(); await status("Connected"); await status(connected);
  await patch({ card: "reconnect" }); await focus(); await button("Reconnect").waitFor();
  await check("reconnect", "Needs reconnecting", "Reconnect");
  await patch({ signedIn: false }); await focus();
  await p.waitForFunction(() => !document.querySelector(".cmp-connection"));
  assert.equal(await root.textContent(), "");

  await open("signedin"); await button("Connect").waitFor();
  await patch({ url: fakeConsent });
  await withPopup(() => button("Connect").click()); // Real Chromium automatic launch.
  assert.deepEqual(await attempts(), [safeOpen]);

  await open("signedin"); await button("Connect").waitFor();
  await patch({ slowStart: true, url: fakeConsent });
  // Do not query the page while the gesture expires: automation evaluations can
  // themselves grant transient activation. Listen passively for the fixture reply.
  await Promise.all([p.waitForEvent("console", { predicate: m => m.text() === "Fixture activation expired", timeout: 15000 }), button("Connect").click()]);
  await button("Open authorization").waitFor();
  assert.deepEqual(await attempts(), []);
  await withPopup(() => button("Open authorization").click());
  assert.deepEqual(await attempts(), [safeOpen]);

  await open("signedin"); await button("Connect").waitFor();
  await patch({ url: "https://connect.composio.dev.invalid/link/untrusted" });
  await button("Connect").click(); await status("Connection status unavailable");
  await check("invalid-link", "Connection status unavailable", "Check status", "OpenClaw couldn't verify the authorization request.");
  assert.deepEqual(await attempts(), []);
  await button("Check status").click(); await button("Connect").waitFor();
  assert.deepEqual((await calls()).filter(c => c !== "link.status"), ["link.start"]);

  await patch({ delay: "link.start", url: fakeConsent });
  await button("Connect").click(); await status("Preparing authorization");
  await p.evaluate(() => window.__harness.setAdmin(false)); await status("Permission required");
  await release(); assert.deepEqual(await attempts(), []);
  assert.equal(await root.getByRole("button", { disabled: false }).count(), 0);

  await open("signedin"); await button("Connect").waitFor();
  await patch({ card: "pending" }); await p.clock.install(); await focus();
  await status("Waiting for authorization");
  await check("waiting-replay", "Waiting for authorization", "Check status", signedIn, { busy: true });
  await p.clock.fastForward(610_000); await status("Connection status unavailable");
  await check("timed-out", "Connection status unavailable", "Check status", "Authorization timed out before the connection could be verified.");
  const before = (await calls()).length;
  await p.clock.fastForward(610_000);
  assert.equal((await calls()).length, before);
  await p.evaluate(() => window.__harness.disposeCard()); await focus(); await p.clock.fastForward(610_000);
  assert.equal((await calls()).length, before);
  assert.equal(await root.textContent(), "");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  await saveMeasurements();
  console.log("PASS: 13 measured card presentations at 320, 440 and 768px; real noopener and expired-gesture opens, blocked-popup recovery, safe replay, Manage destination, privilege downgrade and disposal (offline fixtures only).");
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

// Browser contract against the built plugin, with local fixtures and no real sign-in.
import assert from "node:assert/strict";
import { createHarnessServer } from "./harness/server.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const server = await createHarnessServer();
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  for (const [fixture, pill, body] of [
    ["signedin", "Signed in", "What you can ask"],
    ["signedout", "Signed out", "Sign in to Composio"],
    ["viewer", "Admins only", "Administrators manage Composio"],
    ["unavailable", "Unavailable", "Couldn't check the Composio sign-in"],
  ]) {
    await page.goto(origin + "/?scenario=" + fixture);
    await page.locator(".cmp-hero").getByText(pill, { exact: true }).waitFor();
    const section = page.locator(".cmp-section");
    await section.getByText(body, { exact: true }).waitFor();
    assert.equal(await section.getByText("Composio is signed in", { exact: true }).count(), 0);
    if (fixture === "signedin") {
      assert.equal(await section.locator(".cmp-card").count(), 2);
      await section.getByText("Apps and connections", { exact: true }).waitFor();
    }
    if (fixture === "signedout") await section.getByText(/select Sign in under Accounts/).waitFor();
    if (fixture === "unavailable") await section.getByRole("button", { name: "Try again" }).waitFor();
  }
  console.log("PASS: signed-in, signed-out, restricted and unavailable settings states");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}

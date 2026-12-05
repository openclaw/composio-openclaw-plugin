import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

const measurements = [];
export async function saveMeasurements() {
  if (process.env.SCREENSHOTS) await writeFile(process.env.SCREENSHOTS + "/card-geometry.json", JSON.stringify(measurements, null, 2) + "\n");
}

// Measure the real painted grid at normal and constrained chat widths. No text or
// action may spill onto a second card row; narrow views may ellipsize the left column.
export async function checkCardLayout(page, state, { status, action, preamble, busy, success, disabled } = {}) {
  const frame = page.locator(".cmp-connection-frame"), card = frame.locator(".cmp-connection");
  await card.waitFor();
  assert.equal(await frame.locator(":scope > .cmp-connection__preamble:first-child").textContent(), preamble ?? "", state);
  assert.equal(await frame.locator(":scope > .cmp-connection:last-child").count(), 1, state);
  assert.equal(await frame.locator(":scope > *").count(), 2, state);
  if (status) {
    assert.equal(await card.locator(".cmp-connection__title").innerText(), "Gmail via Composio");
    assert.equal(await card.locator(".cmp-connection__status").innerText(), status);
    assert.equal(await card.getByRole("button").count(), 1);
    assert.equal(await card.getByRole("button", { name: action, exact: true }).isDisabled(), Boolean(disabled));
    assert.equal(await card.locator(".cmp-connection__spinner").count(), Number(Boolean(busy)));
    assert.equal(await card.locator(".cmp-connection__status svg").count(), Number(Boolean(success)));
  } else {
    await card.getByText("Connected", { exact: true }).waitFor({ state: "hidden" });
    assert.equal(await card.getByRole("button").count(), 0);
    assert.equal(await card.getAttribute("aria-busy"), "true");
  }
  for (const width of [320, 440, 768]) {
    await page.setViewportSize({ width, height: 600 });
    const g = await card.evaluate(row => {
      const rect = el => el.getBoundingClientRect(), box = rect(row);
      const [chip, identity, action] = [...row.children].map(rect);
      const [title, status] = [...row.children[1].children].map(rect);
      const centered = [chip, identity, action].every(r => Math.abs((r.top + r.bottom - box.top - box.bottom) / 2) < 1);
      const fullLabels = [...row.querySelectorAll(".cmp-connection__title, .cmp-connection__label")].every(el => el.scrollWidth <= el.clientWidth);
      return { width: box.width, height: box.height, centered, ordered: chip.right < identity.left && identity.right < action.left,
        contained: row.scrollWidth === row.clientWidth && action.right <= box.right && status.bottom <= box.bottom,
        lines: title.bottom <= status.top && title.left === status.left, fullLabels };
    });
    const { fullLabels, ...row } = g;
    assert.deepEqual(row, { width: Math.min(width, 440), height: 63, centered: true, ordered: true, contained: true, lines: true }, state + " at " + width);
    if (width >= 440) assert.equal(fullLabels, true, state + " desktop labels");
    measurements.push({ state, viewport: width, ...g });
    if (process.env.SCREENSHOTS && width === 768) {
      for (const theme of ["dark", "light"]) {
        await page.evaluate(t => Object.assign(document.documentElement.dataset, { theme: t, themeMode: t }), theme);
        const dir = process.env.SCREENSHOTS + "/" + theme;
        await mkdir(dir, { recursive: true });
        await frame.screenshot({ path: dir + "/" + state + ".png", animations: "disabled" });
      }
      await page.evaluate(() => Object.assign(document.documentElement.dataset, { theme: "dark", themeMode: "dark" }));
    }
  }
}

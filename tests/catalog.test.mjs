import assert from "node:assert/strict";
import test from "node:test";
import { CATEGORIES, DIRECTORY } from "../dist/directory.js";

test("every curated app has a unique slug and a known category", () => {
  const ids = new Set(CATEGORIES.map((category) => category.id));
  for (const [slug, entry] of Object.entries(DIRECTORY)) {
    assert.match(slug, /^[a-z0-9][a-z0-9_-]*$/u);
    assert.ok(ids.has(entry.category), slug);
    assert.ok(entry.tagline.length > 10 && entry.tagline.length <= 160, slug);
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { presentation } from "../src/ui/connection-presentation.ts";

for (const name of ["Gmail", "Google Calendar"]) {
  test(name + " introduces its own verified state on every presentation", () => {
    assert.equal(presentation(name, "connected").preamble, "You're signed in to Composio, and " + name + " is already connected.");
    for (const state of ["connect", "pending", "reconnect"]) {
      assert.equal(presentation(name, state).preamble, "You're signed in to Composio. Connect " + name + " below to finish.");
    }
    for (const state of ["denied", "unavailable"]) assert.doesNotMatch(presentation(name, state).preamble, /signed in|already connected/);
  });
}

test("an authorization URL stays local to its originating view; history cannot reopen it", () => {
  const view = flow => presentation("Gmail", "pending", flow);
  assert.equal(view().label, "Check status");
  assert.equal(view({ opened: false }).status, "Preparing authorization");
  assert.equal(view({ opened: false }).disabled, true);
  assert.equal(view({ url: "fixture", opened: false }).label, "Open authorization");
  assert.equal(view({ url: "fixture", opened: true }).label, "Reopen authorization");
});

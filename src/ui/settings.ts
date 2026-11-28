import { append, busy, button, card, confirmButton, copyText, el, errorMessage, externalLink, facts, icon, panel, pill } from "./dom.js";
import type { PageState } from "./state.js";

export function renderSettings(state: PageState): HTMLElement {
  const status = state.status!;
  const root = el("div", undefined, "cmp-section");
  root.append(
    panel(
      "Composio CLI",
      "OpenClaw runs the composio command on this Gateway host for every app action.",
      facts([
        ["Status", pill(status.supported ? "Installed" : status.installed ? "Update needed" : "Not installed", status.supported ? "ok" : "warn")],
        ["Version", status.version ?? "—"],
        ["Required for this page", status.minimumVersion + " or newer"],
        ["Update", append(el("span", undefined, "cmp-inline"), el("code", "composio upgrade"), button("", () => void copyText("composio upgrade").then((ok) => state.toast(ok ? "Command copied" : "Could not copy", ok ? "muted" : "warn")), "ghost", { icon: "copy", label: "Copy command" }))],
      ]),
    ),
  );
  const signOut = confirmButton("Sign out", "Confirm sign out", (node) => void busy(node, "Signing out…", () => state.signOut()).catch((error) => state.toast(errorMessage(error), "danger")), "danger");
  root.append(
    panel(
      "Account",
      "Every agent on this Gateway acts through this Composio account and its connected apps.",
      facts([
        ["Email", status.account?.email ?? "—"],
        ["Organization", status.account?.organization ?? "—"],
      ]),
      append(el("div", undefined, "cmp-row cmp-row--end"), externalLink("Open Composio dashboard", "https://platform.composio.dev"), signOut),
    ),
  );
  const points: Array<[Parameters<typeof icon>[0], string, string]> = [
    ["shield", "Administrators only", "Composio is one account for the whole Gateway, so only Gateway administrators can view or change it here."],
    ["key", "Credentials stay with Composio", "App tokens are held by Composio. OpenClaw never sees your passwords."],
    ["alert", "You stay in control", "OpenClaw's tool and approval policies still apply, and destructive or bulk actions must be explicitly requested."],
    ["grid", "Logos", "App logos load from logos.composio.dev in your browser."],
  ];
  const list = el("ul", undefined, "cmp-points");
  for (const [name, title, text] of points) {
    list.append(append(el("li", undefined, "cmp-point"), append(el("span", undefined, "cmp-point__icon"), icon(name, 16)), append(el("div"), el("strong", title), el("p", text))));
  }
  root.append(card("How it works", list, append(el("div", undefined, "cmp-row"), externalLink("Composio CLI docs", "https://docs.composio.dev/docs/cli"), externalLink("Browse all toolkits", "https://composio.dev/toolkits"))));
  return root;
}

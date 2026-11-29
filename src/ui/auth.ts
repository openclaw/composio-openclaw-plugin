import { append, button, copyText, el, elapsed, icon, logo, spinner } from "./dom.js";
import type { PageState } from "./state.js";

/** The live "waiting for you to approve" panel shared by sign-in and app linking. */
export function renderAuthPanel(state: PageState): HTMLElement | undefined {
  const flow = state.auth;
  if (!flow) return undefined;
  const root = el("section", undefined, "cmp-auth");
  root.setAttribute("aria-live", "polite");
  const mark = flow.slug ? logo(flow.slug, state.appName(flow.slug), 44) : el("span", undefined, "cmp-auth__mark");
  if (!flow.slug) mark.append(icon("key", 22));
  const pulse = append(el("div", undefined, "cmp-auth__badge"), mark, el("span", undefined, "cmp-auth__ring"));
  const timer = el("span", elapsed(Date.now() - flow.startedAt), "cmp-auth__timer");
  const interval = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(interval);
      return;
    }
    timer.textContent = elapsed(Date.now() - flow.startedAt);
  }, 1000);
  const heading = append(
    el("div", undefined, "cmp-auth__heading"),
    el("strong", flow.url ? "Waiting for your approval" : "Preparing a secure link…", "cmp-auth__title"),
    append(el("span", undefined, "cmp-auth__status"), spinner("sm"), el("span", flow.title), timer),
  );
  const steps = el("ol", undefined, "cmp-auth__steps");
  const labels = flow.kind === "login"
    ? ["Open Composio's sign-in page", "Approve this device", "Come back here — this page updates by itself"]
    : ["Open the authorization page", "Sign in and allow access", "Come back here — the connection appears by itself"];
  labels.forEach((label, index) => {
    const step = el("li", undefined, "cmp-auth__step" + (index === 0 && flow.url ? " cmp-auth__step--active" : ""));
    step.append(el("span", String(index + 1), "cmp-auth__step-index"), el("span", label));
    steps.append(step);
  });
  const actions = el("div", undefined, "cmp-auth__actions");
  if (flow.url) {
    const open = el("a", undefined, "cmp-button cmp-button--primary");
    open.href = flow.url;
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.append(el("span", flow.kind === "login" ? "Open sign-in page" : "Open authorization page"), icon("external", 14));
    const copy = button("Copy link", () => {
      void copyText(flow.url!).then((ok) => state.toast(ok ? "Link copied" : "Could not copy the link", ok ? "muted" : "warn"));
    }, "secondary", { icon: "copy" });
    actions.append(open, copy);
  }
  actions.append(button("Cancel", () => state.cancelAuth(), "ghost"));
  root.append(append(el("div", undefined, "cmp-auth__main"), pulse, heading), steps, actions);
  return root;
}

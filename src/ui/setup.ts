import { append, busy, button, card, copyText, el, emptyState, errorMessage, externalLink, icon, logo, note } from "./dom.js";
import type { PageState } from "./state.js";

const STARTER_APPS: ReadonlyArray<readonly [string, string, string]> = [
  ["gmail", "Gmail", "Inbox triage and drafts"],
  ["googlecalendar", "Google Calendar", "Scheduling and availability"],
  ["slack", "Slack", "Channel search and summaries"],
  ["github", "GitHub", "Pull requests and issues"],
  ["notion", "Notion", "Pages and databases"],
  ["linear", "Linear", "Issues and projects"],
];

type StepState = "done" | "current" | "upcoming";

function step(index: number, title: string, description: string, stepState: StepState, ...body: Node[]) {
  const node = el("li", undefined, "cmp-step cmp-step--" + stepState);
  const marker = el("span", undefined, "cmp-step__marker");
  marker.append(stepState === "done" ? icon("check", 16) : document.createTextNode(String(index)));
  const content = el("div", undefined, "cmp-step__content");
  content.append(el("strong", title, "cmp-step__title"), el("p", description, "cmp-step__description"));
  if (stepState === "current") content.append(...body);
  node.append(marker, content);
  return node;
}

export function starterGrid(state: PageState): HTMLElement {
  const grid = el("div", undefined, "cmp-starters");
  for (const [slug, name, hint] of STARTER_APPS) {
    if (!state.apps.has(slug)) state.apps.set(slug, { slug, name });
    const appState = state.appState(slug);
    const tile = el("button", undefined, "cmp-starter" + (appState === "connected" ? " cmp-starter--connected" : ""));
    tile.type = "button";
    tile.disabled = Boolean(state.auth) || appState === "connected";
    const text = append(el("span", undefined, "cmp-starter__text"), el("span", name, "cmp-starter__name"), el("span", appState === "connected" ? "Connected" : hint, "cmp-starter__hint"));
    tile.append(logo(slug, name, 32), text, icon(appState === "connected" ? "check" : "plus", 16));
    tile.addEventListener("click", () => void state.connect(slug));
    grid.append(tile);
  }
  return grid;
}

/** Guided setup shown until the CLI is installed, current, and signed in. */
export function renderSetup(state: PageState): HTMLElement {
  const status = state.status;
  const root = el("div", undefined, "cmp-section");
  if (state.statusError) {
    root.append(card(undefined, emptyState("alert", "Couldn't reach the Composio plugin", state.statusError, button("Try again", () => void state.refresh(), "primary", { icon: "refresh" }))));
    return root;
  }
  if (!status) return root;
  if (!status.canManage) {
    root.append(card(undefined, emptyState("shield", "Administrators manage Composio", "Composio connects one account for this whole Gateway, so only Gateway administrators can install it, sign in, or connect apps. Ask an administrator to set it up.")));
    return root;
  }
  const installState: StepState = status.installed && status.supported ? "done" : "current";
  const signInState: StepState = installState !== "done" ? "upcoming" : status.signedIn ? "done" : "current";
  const steps = el("ol", undefined, "cmp-steps");

  const installBody: Node[] = [];
  if (!status.installed) {
    const install = button("Install Composio CLI", () => {
      void busy(install, "Installing… about a minute", () => state.install()).catch((error) => state.toast(errorMessage(error), "danger"));
    }, "primary", { icon: "terminal", size: "lg" });
    installBody.push(
      el("p", "Downloads the official release into ~/.composio on this Gateway host, adds a composio command in ~/.local/bin, and may add a managed block to your shell startup files.", "cmp-step__detail"),
      append(el("div", undefined, "cmp-row"), install, externalLink("What gets installed", "https://docs.composio.dev/docs/cli")),
    );
  } else {
    const command = "composio upgrade";
    installBody.push(
      note("Version " + (status.version ?? "unknown") + " is installed. This page needs " + status.minimumVersion + " or newer.", "warn"),
      append(
        el("div", undefined, "cmp-command"),
        el("code", command),
        button("Copy", () => void copyText(command).then((ok) => state.toast(ok ? "Command copied" : "Could not copy", ok ? "muted" : "warn")), "ghost", { icon: "copy" }),
      ),
      el("p", "Run it in a shell on the Gateway host, then refresh.", "cmp-step__detail"),
    );
  }
  steps.append(
    step(1, "Install the Composio CLI", status.installed ? "Composio " + (status.version ?? "") + " on this Gateway host" : "OpenClaw drives Composio through its command-line tool.", installState, ...installBody),
  );

  const signIn = button("Sign in with Composio", () => void state.signIn(), "primary", { icon: "user", size: "lg" });
  signIn.disabled = Boolean(state.auth);
  steps.append(
    step(2, "Sign in", status.signedIn ? "Signed in as " + (status.account?.email ?? "your account") : "Use your Composio account. New accounts are free to create.", signInState,
      el("p", "A secure sign-in page opens in a new tab. Approve it there and this page continues on its own.", "cmp-step__detail"),
      append(el("div", undefined, "cmp-row"), signIn, externalLink("Create an account", "https://platform.composio.dev"))),
  );
  const preview = el("div", undefined, "cmp-step__preview");
  for (const [slug, name] of STARTER_APPS) preview.append(logo(slug, name, 28));
  preview.append(el("span", "+ 1,000 more", "cmp-step__more"));
  const third = step(3, "Connect your first app", "Pick the apps OpenClaw should work with.", "upcoming");
  third.querySelector(".cmp-step__content")?.append(preview);
  steps.append(third);

  root.append(
    append(
      card(undefined),
      append(el("div", undefined, "cmp-setup__intro"), el("h2", "Set up Composio", "cmp-card__title"), el("p", "Three quick steps and OpenClaw can read your inbox, triage issues, update docs, and more across 1,000+ apps.", "cmp-card__lede")),
      steps,
    ),
    showcase(),
  );
  return root;
}

const EXAMPLES: ReadonlyArray<readonly [readonly string[], string, string]> = [
  [["gmail", "googlecalendar"], "Gmail + Google Calendar", "“Find a time with Sam next week and draft the invite.”"],
  [["github", "linear"], "GitHub + Linear", "“List my open pull requests and the Linear issues they close.”"],
  [["slack", "notion"], "Slack + Notion", "“Summarize today's #launch thread into the release notes page.”"],
  [["hubspot", "gmail"], "HubSpot + Gmail", "“Log my last email with Acme on their deal and set a follow-up.”"],
];

const CLOUD = ["gmail", "slack", "github", "notion", "googlecalendar", "linear", "jira", "hubspot", "salesforce", "googledrive", "figma", "asana", "stripe", "shopify", "zendesk", "airtable", "outlook", "zoom", "trello", "dropbox"];

/** A preview of what connecting apps unlocks, shown alongside setup. */
function showcase(): HTMLElement {
  const examples = el("div", undefined, "cmp-examples");
  for (const [slugs, title, prompt] of EXAMPLES) {
    const marks = el("div", undefined, "cmp-example__logos");
    for (const slug of slugs) marks.append(logo(slug, slug, 30));
    examples.append(append(el("article", undefined, "cmp-example"), marks, el("strong", title, "cmp-example__title"), el("p", prompt, "cmp-example__prompt")));
  }
  const cloud = el("div", undefined, "cmp-cloud");
  for (const slug of CLOUD) cloud.append(logo(slug, slug, 34));
  return append(
    card("What you can ask once you're set up"),
    examples,
    append(el("div", undefined, "cmp-cloud__wrap"), cloud, el("p", "Plus 1,000+ more apps across email, chat, code, docs, CRM, finance, and support.", "cmp-cloud__caption")),
  );
}

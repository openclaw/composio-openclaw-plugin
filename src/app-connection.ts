import { Type } from "typebox";
import type { Catalog } from "./catalog.js";

const DESCRIPTION = [
  "Check that Composio offers the requested app, by name or toolkit slug, and report how to proceed.",
  "Call it right after the Composio plugin is installed to continue the user's app request.",
  "It never starts authentication or connects an account. Follow its guidance; do not announce an app card.",
].join(" ");
const AppInput = Type.Object({
  app: Type.String({ minLength: 1, maxLength: 80, description: "App name or Composio toolkit slug, such as Gmail or googlecalendar." }),
}, { additionalProperties: false });

// The generated manifest and the registered tool share this declaration.
export const appConnectionTool = {
  name: "composio_app_connection", label: "Check app connection", description: DESCRIPTION, parameters: AppInput,
};

// OpenClaw owns the Composio sign-in and exposes no account state to plugin code, so one
// result has to be true in both states. The agent can tell them apart: Composio's own
// tools are in its tool list only while the Gateway is signed in.
const GUIDANCE = [
  "Composio offers this app.",
  "If you have none of Composio's own tools (their names contain COMPOSIO_), Composio is not signed in on this Gateway:",
  "the user signs in with the Sign in button on the Composio plugin recommendation in this chat.",
  'If that recommendation is not in this chat, present it with message(action: "send", clawhub: {plugin: "@composio/composio"}).',
  "Do not start sign-in yourself or send a sign-in link, do not duplicate an existing recommendation, and do not announce an app card or claim one is visible.",
  "Say that the app can be connected once Composio is signed in.",
  "If you do have those tools, Composio is signed in: use them to connect or use the app.",
].join(" ");

function textOnly(text: string) {
  return { content: [{ type: "text" as const, text }], details: { text } };
}

export function createAppConnectionTool(catalog: Pick<Catalog, "resolveApp">) {
  return {
    ...appConnectionTool, resultContentSource: "network" as const,
    async execute(_toolCallId: string, { app }: { app: string }, signal?: AbortSignal) {
      if (typeof app !== "string" || !app.trim() || app.length > 80) return textOnly("Provide an app name or Composio toolkit slug.");
      signal?.throwIfAborted();
      const match = await catalog.resolveApp(app).catch(() => undefined);
      signal?.throwIfAborted();
      if (!match) return textOnly("The Composio app catalog is unavailable. Try again later.");
      if ("ambiguous" in match) return textOnly("Several Composio apps have that name. Choose a toolkit slug: " + match.ambiguous.join(", ") + ".");
      if ("suggestions" in match) return textOnly("Composio has no app by that name." + (match.suggestions.length ? " Close names: " + match.suggestions.join(", ") + "." : ""));
      return textOnly(GUIDANCE);
    },
  };
}

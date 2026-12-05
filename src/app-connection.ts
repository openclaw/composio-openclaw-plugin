import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import { available, ownedMcp } from "./hosted-mcp.js";
import { Type } from "typebox";
import type { Catalog } from "./catalog.js";

const DESCRIPTION = [
  "Check that Composio offers the requested app, by name or toolkit slug, and report how to proceed.",
  "Call it right after the Composio plugin is installed to continue the user's app request.",
  "It never starts authentication or connects an account. Follow its guidance; do not announce a card until one is returned.",
].join(" ");
const AppInput = Type.Object({
  app: Type.String({ minLength: 1, maxLength: 80, description: "App name or Composio toolkit slug, such as Gmail or googlecalendar." }),
}, { additionalProperties: false });

// The generated manifest and the registered tool share this declaration.
export const appConnectionTool = {
  name: "composio_app_connection", label: "Check app connection", description: DESCRIPTION, parameters: AppInput,
};

const SIGN_IN = [
  "No Composio tools are available. Use Sign in on the Composio plugin recommendation only if that button is shown.",
  "If the recommendation shows Install or has no Sign in button, do not reinstall. Use Settings → Plugins → Composio → Accounts → Sign in instead.",
  'If that recommendation is absent, present it once with message(action: "send", clawhub: {plugin: "@composio/composio"}).',
  "Do not start sign-in, send links or announce an app card.",
].join(" ");
const SHOW = "The app card is already presented. Its view supplies the current connection status and the sentence before it. End this turn with exactly NO_REPLY. Add no text before or after the card; do not send another message. Do not start consent, ask for a link, or access the app.";

function textOnly(text: string) {
  return { content: [{ type: "text" as const, text }], details: { text } };
}

export function createAppConnectionTool(catalog: Pick<Catalog, "resolveApp">, api: OpenClawPluginApi) {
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
      const state = await available(ownedMcp(api), signal);
      signal?.throwIfAborted();
      if (state === "no-tools") return textOnly(SIGN_IN);
      if (state !== "ready") return textOnly("Composio's connection tools are unavailable. Check the plugin's sign-in under Accounts. No app card was created. Do not start consent.");
      const { slug, name } = match.app;
      const view = api.inlineView("app-connection", { slug, name }, { version: 1, summary: name + " connection controls." });
      return { content: [...view.content, { type: "text" as const, text: SHOW }], details: { ...view.details, guidance: SHOW } };
    },
  };
}

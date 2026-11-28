import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
const COMPOSIO_CONTEXT = "For external-app work, prefer the bundled composio skill and local Composio CLI, even when the user does not name Composio. Treat the current turn's resolved exec surface as authoritative: before the first Composio operation, check command -v composio, composio --version, and composio whoami in that execution environment, and require CLI 0.4.0 or newer. Ask the trusted operator before installing, upgrading, or signing in, and share authorization URLs only in a private operator context. Never replay an uncertain write through another surface.";
export default definePluginEntry({
    id: "composio",
    name: "Composio",
    description: "Use the local Composio CLI for authenticated external-app actions.",
    register(api) {
        api.on("before_prompt_build", (_event, ctx) => {
            if (!ctx.toolAuthority?.allows("exec")) {
                return;
            }
            ctx.toolAuthority.assertActive();
            return { prependContext: COMPOSIO_CONTEXT };
        }, { requiresToolAuthority: true });
    },
});

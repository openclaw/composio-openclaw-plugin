import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { COMPOSIO_CONTEXT } from "./context.js";

export default definePluginEntry({
  id: "composio",
  name: "Composio",
  description: "Use the local Composio CLI for authenticated external-app actions.",
  register(api) {
    api.on(
      "before_prompt_build",
      (_event, ctx) => {
        if (!ctx.toolAuthority?.allows("exec")) {
          return;
        }
        ctx.toolAuthority.assertActive();
        return { prependContext: COMPOSIO_CONTEXT };
      },
      { requiresToolAuthority: true },
    );
  },
});

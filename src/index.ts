import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import { defineToolPlugin, getToolPluginMetadata, toolPluginMetadataSymbol } from "openclaw/plugin-sdk/tool-plugin";
import { appConnectionTool, createAppConnectionTool } from "./app-connection.js";
import { Catalog } from "./catalog.js";
import { registerLinkActions } from "./link-actions.js";

// The Composio MCP server and its OAuth sign-in are declared in openclaw.plugin.json.
// OpenClaw owns both: it signs in, keeps the credential and gives agents Composio's tools.
const plugin = defineToolPlugin({
  id: "composio",
  name: "Composio",
  description: "Sign in to Composio's hosted MCP server for authenticated external-app actions.",
  tools: (tool) => {
    const catalog = new Catalog();
    return [tool({ ...appConnectionTool, workspaceAccess: false, factory: ({ api }) => createAppConnectionTool(catalog, api) })];
  },
});

export default {
  ...plugin,
  [toolPluginMetadataSymbol]: getToolPluginMetadata(plugin),
  register(api: OpenClawPluginApi) {
    plugin.register(api);
    api.session.controls.registerControlUiDescriptor({
      id: "app-connection", surface: "inline", version: 1, label: "App connection", requiredScopes: ["operator.read"],
    });
    registerLinkActions(api);
  },
};

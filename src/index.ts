import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { appConnectionTool, createAppConnectionTool } from "./app-connection.js";
import { Catalog } from "./catalog.js";

// The Composio MCP server and its OAuth sign-in are declared in openclaw.plugin.json.
// OpenClaw owns both: it signs in, keeps the credential and gives agents Composio's tools.
export default defineToolPlugin({
  id: "composio",
  name: "Composio",
  description: "Sign in to Composio's hosted MCP server for authenticated external-app actions.",
  tools: (tool) => {
    const catalog = new Catalog();
    return [tool({ ...appConnectionTool, workspaceAccess: false, factory: () => createAppConnectionTool(catalog) })];
  },
});

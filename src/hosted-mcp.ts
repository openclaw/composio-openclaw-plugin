import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";

export const SERVER = "composio";
export const SEARCH = "COMPOSIO_SEARCH_TOOLS";
export const MANAGE = "COMPOSIO_MANAGE_CONNECTIONS";
export type McpResult = { content: readonly unknown[]; structuredContent?: Record<string, unknown>; isError?: boolean };
// Optional until the owning host's public runtime SDK ships the bridge. Older hosts
// have no alternate provider transport or credential fallback.
export interface OwnedMcp {
  listTools(serverName: string, options?: { signal?: AbortSignal }): Promise<readonly string[]>;
  callTool(serverName: string, toolName: string, args: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<McpResult>;
}
export function ownedMcp(api: OpenClawPluginApi): OwnedMcp | undefined {
  return (api.runtime as typeof api.runtime & { mcp?: OwnedMcp })?.mcp;
}
export async function available(mcp: OwnedMcp | undefined, signal?: AbortSignal): Promise<"ready" | "no-tools" | "unavailable"> {
  if (!mcp) return "unavailable";
  try {
    const names = await mcp.listTools(SERVER, { signal });
    if (!names.length) return "no-tools";
    return names.includes(SEARCH) && names.includes(MANAGE) ? "ready" : "unavailable";
  } catch { return "unavailable"; }
}

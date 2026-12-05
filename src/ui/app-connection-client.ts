import type { ControlUiHost } from "openclaw/plugin-sdk/control-ui";

import { connectUrl } from "../connect-url.ts";

/** Browser contract. Status never initiates account authorization; only start may create a link. */
export type LinkState = "signed-out" | "unavailable" | "connect" | "reconnect" | "connected" | "pending";
const STATES: ReadonlySet<unknown> = new Set<LinkState>(["signed-out", "unavailable", "connect", "reconnect", "connected", "pending"]);

export function connectionClient(host: ControlUiHost, sessionKey: string, toolkit: string) {
  let pendingFailures = 0;
  const request = async (actionId: "link.status" | "link.start") => {
    if (host.pluginId !== "composio" || !host.connection.connected || !host.connection.canAdmin || host.signal.aborted) {
      throw Error("Permission required");
    }
    const response = await host.request<{ ok?: unknown; result?: Record<string, unknown> }>("composio." + actionId, {
      sessionKey, toolkit,
    });
    if (response?.ok !== true || !response.result) throw Error("Connection operation unavailable");
    return response.result;
  };
  return {
    async status(pending = false): Promise<LinkState> {
      if (!pending) pendingFailures = 0;
      try {
        const { state } = await request("link.status");
        pendingFailures = 0;
        return STATES.has(state) ? state as LinkState : "unavailable";
      } catch (error) {
        if (pending && !host.signal.aborted && host.connection.canAdmin && host.connection.connected && ++pendingFailures < 3) return "pending";
        throw error;
      }
    },
    async start(): Promise<string> {
      const { url } = await request("link.start");
      return connectUrl(url);
    },
  };
}

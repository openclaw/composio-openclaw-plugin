import type { LinkState } from "./app-connection-client.js";

export type CardState = Exclude<LinkState, "signed-out"> | "checking" | "denied";
export type Authorization = { url?: string; opened: boolean };
export type CardAction = "start" | "open" | "manage" | "refresh";

// Only the mounted view knows the current app status. Nothing here is persisted in chat.
export function presentation(name: string, state: Exclude<CardState, "checking">, flow?: Authorization) {
  const connect = "You're signed in to Composio. Connect " + name + " below to finish.";
  function show(preamble: string, status: string, label: string, action: CardAction, style: "busy" | "success" | "normal" = "normal", disabled = false) {
    return { preamble, status, label, action, style, disabled };
  }
  if (flow && !flow.url) return show(connect, "Preparing authorization", state === "reconnect" ? "Reconnect" : "Connect", "start", "busy", true);
  if (flow?.url) return show(connect, "Waiting for authorization", flow.opened ? "Reopen authorization" : "Open authorization", "open", "busy");
  switch (state) {
    case "connect": return show(connect, "Not connected", "Connect", "start");
    case "reconnect": return show(connect, "Needs reconnecting", "Reconnect", "start");
    case "connected": return show("You're signed in to Composio, and " + name + " is already connected.", "Connected", "Manage", "manage", "success");
    // History never contains a provider URL. A replay can check progress but cannot reopen it.
    case "pending": return show(connect, "Waiting for authorization", "Check status", "refresh", "busy");
    case "unavailable": return show("OpenClaw couldn't check the connection to " + name + ".", "Connection status unavailable", "Check status", "refresh");
    case "denied": return show("Only an administrator can check the connection to " + name + ".", "Permission required", "Check status", "refresh", "normal", true);
  }
}

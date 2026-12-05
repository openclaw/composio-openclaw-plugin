import type { OpenClawPluginApi, GatewayRequestHandlerOptions } from "openclaw/plugin-sdk/core";
import { connectUrl } from "./connect-url.js";
import { connectionResult, listResult } from "./connection-results.js";
import { isToolkitSlug } from "./directory.js";
import { available, MANAGE, ownedMcp, SERVER } from "./hosted-mcp.js";

const MAX_ATTEMPTS = 100, TTL = 10 * 60_000, TIMEOUT = 25_000;
type Attempt = { owner: string; expires: number; id?: string; starting: boolean };
type Action = "link.status" | "link.start";
const denied = () => new Error("Unavailable");
const status = (state: string) => ({ ok: true as const, result: { state } });

/** A bounded, in-process duplicate guard, not a source of connection truth. Never retain a URL,
 * provider response, credential or account list. Replayed cards always reread Composio. */
export function registerLinkActions(api: OpenClawPluginApi, now = Date.now) {
  const attempts = new Map<string, Attempt>();
  async function invoke(name: Action, ctx: GatewayRequestHandlerOptions) {
    // These methods never open or mutate a chat. The chat key only distinguishes two cards
    // for the same operator; it grants no authority. The host attests the actual caller and
    // denies all synthetic clients/agent invocations at the point it owns MCP dispatch.
    const { client, params } = ctx;
    if (!client?.connId || !client.connect.scopes?.includes("operator.admin") ||
        !ctx.assertHandlerCurrent || typeof params.sessionKey !== "string" || !params.sessionKey.trim() ||
        params.sessionKey.length > 512 || Object.keys(params).length !== 2 || !isToolkitSlug(params.toolkit)) throw denied();
    // A display profile can be shared by several administrators. Without a verified
    // user identity, keep this attempt on the single authenticated connection instead.
    const owner = JSON.stringify([client.authenticatedUserId ? "user" : "connection", client.authenticatedUserId ?? client.connId, params.sessionKey]);
    const toolkit = params.toolkit, mcp = ownedMcp(api), timeout = AbortSignal.timeout(TIMEOUT);
    const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
    const check = () => { signal.throwIfAborted(); ctx.assertHandlerCurrent!(); };
    check();
    const capability = await available(mcp, signal);
    check();
    if (capability === "no-tools" && name === "link.status") return status("signed-out");
    if (capability !== "ready" || !mcp) throw denied();
    const call = async (tool: string, args: Record<string, unknown>) => {
      check();
      const result = await mcp.callTool(SERVER, tool, args, { signal });
      check();
      return result;
    };
    // Status comes only from the exact toolkit's read-only account list. Hosted search ranks
    // toolkits by relevance and can leave the requested one out of its connection statuses.
    const list = async () => listResult(await call(MANAGE, { toolkits: [{ name: toolkit, action: "list" }] }), toolkit);
    const add = async () => connectionResult(await call(MANAGE, { toolkits: [{ name: toolkit, action: "add" }] }), toolkit);
    for (const [slug, item] of attempts) if (!item.starting && item.expires <= now()) attempts.delete(slug);
    const prior = attempts.get(toolkit);
    if (name === "link.status") {
      // Never poll another caller's pending connection or disclose its authorization URL.
      if (prior && prior.owner !== owner) return status("unavailable");
      if (prior?.starting) return status("pending");
      const found = await list();
      if (prior !== attempts.get(toolkit)) return status("pending");
      if (!prior) return status(found.active ? "connected" : "connect");
      if (prior.expires <= now()) return status("unavailable");
      // Active at toolkit level need not mean the account this user just authorized. When the
      // list identifies its accounts, only this attempt's account can confirm it. Never expose
      // or log the account list.
      const identified = found.accounts.filter(account => account.id);
      const mine = prior.id ? identified.find(account => account.id === prior.id) : undefined;
      if (mine?.status === "failed") { attempts.delete(toolkit); return status("reconnect"); }
      if (!found.active) return status("pending");
      // Another authorization can activate the same toolkit. Without a binding from add,
      // even a single active row cannot prove that this caller completed this attempt.
      if (!prior.id) return status("unavailable");
      if (!identified.length) return status("pending");
      if (!mine) return status("unavailable");
      if (mine.status !== "active") return status("pending");
      attempts.delete(toolkit);
      return status("connected");
    }
    if (prior || attempts.size >= MAX_ATTEMPTS) throw denied();
    // Reserve before a single await. Two tabs cannot race two 'add' calls on this Gateway.
    const attempt: Attempt = { owner, starting: true, expires: now() + TTL };
    attempts.set(toolkit, attempt);
    let dispatched = false;
    try {
      const found = await list();
      if (found.active) throw denied(); // The hosted add action ALWAYS creates a new link.
      check();
      dispatched = true;
      const result = await add();
      if (result.status !== "initiated") throw denied();
      const url = connectUrl(result.url);
      attempt.id = result.id;
      return { ok: true, result: { url } };
    } finally {
      attempt.starting = false;
      if (!dispatched) attempts.delete(toolkit);
      // Uncertain writes are not replayed. The reservation survives even a lost reply.
    }
  }
  for (const id of ["link.status", "link.start"] as const) {
    api.registerGatewayMethod("composio." + id, async ctx => {
      try { return await invoke(id, ctx); }
      catch { return { ok: false, error: "Could not verify this app connection." }; }
    }, { scope: "operator.admin", profileAccess: "required" });
  }
}

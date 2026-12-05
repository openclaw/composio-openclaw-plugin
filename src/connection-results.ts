import type { McpResult } from "./hosted-mcp.js";

const invalid = () => new Error("Unrecognized Composio connection result");
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
// The hosted catalog advertises McpToolResult, not an operation-specific output schema.
// Accept only the documented successful JSON envelope, never prose, URLs extracted from text,
// partial failures, or raw provider error messages. See the compatibility notes in README.
function data(result: McpResult): Record<string, unknown> {
  if (result.isError || !Array.isArray(result.content)) throw invalid();
  let value: unknown = result.structuredContent;
  if (value === undefined) {
    if (result.content.length !== 1) throw invalid();
    const block = object(result.content[0]);
    if (block.type !== "text" || typeof block.text !== "string" || block.text.length > 1_000_000) throw invalid();
    value = JSON.parse(block.text);
  }
  const body = object(value);
  if (body.successful !== true || body.error != null) throw invalid();
  return object(body.data);
}
function opaqueId(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/u.test(value) ? value : undefined;
}
export function connectionResult(result: McpResult, toolkit: string) {
  const results = object(data(result).results);
  if (Object.keys(results).length !== 1 || !Object.hasOwn(results, toolkit)) throw invalid();
  const item = object(results[toolkit]);
  if (item.toolkit !== toolkit || (item.status !== "active" && item.status !== "initiated" && item.status !== "failed")) throw invalid();
  let id = opaqueId(item.connected_account_id);
  if (!id && item.accounts !== undefined) {
    if (!Array.isArray(item.accounts) || item.accounts.length > 100) throw invalid();
    const initiated = item.accounts.map(object).filter(row => typeof row.status === "string" && row.status.toLowerCase() === "initiated");
    if (initiated.length > 1) throw invalid(); // Never guess which account the link belongs to.
    if (initiated.length === 1 && !(id = opaqueId(initiated[0].id))) throw invalid();
  }
  return { status: item.status, id, url: item.redirect_url };
}
/** The read-only per-toolkit account list. Hosted search ranks toolkits by relevance and can
 * omit the requested one, so only this exact-toolkit result may report connection status. */
export function listResult(result: McpResult, toolkit: string) {
  const results = object(data(result).results);
  if (Object.keys(results).length !== 1 || !Object.hasOwn(results, toolkit)) throw invalid();
  const item = object(results[toolkit]);
  const rows = item.accounts ?? [];
  if (item.toolkit !== toolkit || typeof item.status !== "string" || !Array.isArray(rows) || rows.length > 100) throw invalid();
  const accounts = rows.map(object).map(row => ({
    id: opaqueId(row.id) ?? opaqueId(row.connected_account_id),
    status: typeof row.status === "string" ? row.status.toLowerCase() : undefined,
  }));
  return { active: item.status === "active" || accounts.some(account => account.status === "active"), accounts };
}

export function connectUrl(value: unknown): string {
  // Only the documented, provider-hosted Connect Link route. Do not rewrite, log or synthesize it.
  const prefix = "https://connect.composio.dev/link/";
  if (typeof value !== "string" || !value.startsWith(prefix) || !/^[A-Za-z0-9_-]{1,256}$/u.test(value.slice(prefix.length)) || new URL(value).href !== value) throw new Error("Invalid Composio Connect link");
  return value;
}

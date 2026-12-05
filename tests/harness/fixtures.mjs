// A stand-in for the Gateway's `plugins.inspect`. Nothing here is real account state, and this
// per-browser-session stand-in never starts a process or makes a network request.
export function fixtures(initial) {
  const state = {
    connected: true,
    admin: initial !== "viewer",
    failed: initial === "unavailable",
    signedIn: initial === "signedin",
  };
  const calls = [];
  return {
    state,
    calls,
    async request(method, params) {
      calls.push({ method, params: structuredClone(params ?? {}) });
      if (method !== "plugins.inspect" || state.failed) throw new Error("Fixture request failed");
      return { mcpAuth: [{ serverName: "composio", state: state.signedIn ? "authorized" : "unauthorized" }] };
    },
  };
}

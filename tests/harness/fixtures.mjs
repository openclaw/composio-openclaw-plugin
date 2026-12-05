// Offline stand-ins for plugin inspection and per-card RPC. No process, remote endpoint or account.
export function fixtures(initial) {
  const state = {
    connected: true,
    admin: initial !== "viewer",
    failed: initial === "unavailable",
    signedIn: initial === "signedin",
    card: "connect",
    // No navigable remote URL in a manually opened offline harness. The browser test supplies
    // its fake link only after installing an intercept that fulfills it without network access.
    url: null,
  };
  const calls = [];
  let unblock;
  return {
    state,
    calls,
    release() { unblock?.(); },
    async request(method, params) {
      calls.push({ method, params: structuredClone(params ?? {}) });
      if (!state.failed && method === "plugins.inspect") {
        return { mcpAuth: [{ serverName: "composio", state: state.signedIn ? "authorized" : "unauthorized" }] };
      }
      if (method.startsWith("composio.link.") && !state.failed && state.admin && params.sessionKey === "agent:main:fixture" && params.toolkit === "gmail") {
        const actionId = method.slice("composio.".length);
        if (state.slowStart && actionId === "link.start") {
          const limit = Date.now() + 12000;
          while (navigator.userActivation.isActive && Date.now() < limit) await new Promise(resolve => setTimeout(resolve, 100));
          if (navigator.userActivation.isActive) throw Error("Fixture activation did not expire");
          console.info("Fixture activation expired");
        }
        if (state.delay === actionId) await new Promise(resolve => { unblock = resolve; });
        if (actionId === "link.status") return { ok: true, result: { state: state.signedIn ? state.card : "signed-out" } };
        if (actionId === "link.start" && state.signedIn) return { ok: true, result: { url: state.url } };
      }
      throw new Error("Fixture request failed");
    },
  };
}

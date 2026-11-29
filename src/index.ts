import {
  defineFeaturePlugin,
  type FeatureHandlers,
  type FeatureInvocationContext,
} from "openclaw/plugin-sdk/feature-plugin";
import { ComposioCli, MINIMUM_CLI_VERSION, compareVersions, type Account } from "./cli.js";
import { Catalog } from "./catalog.js";
import { COMPOSIO_CONTEXT } from "./context.js";
import { contract } from "./contract.js";

const ADMIN_SCOPE = "operator.admin";

function canManage(context: FeatureInvocationContext): boolean {
  return context.source === "session-action" && Boolean(context.action.client?.scopes.includes(ADMIN_SCOPE));
}

/** Composio acts as one host-wide account, so only Gateway administrators may see or change it. */
function requireAdmin(context: FeatureInvocationContext): void {
  if (!canManage(context)) {
    throw new Error("Managing Composio requires Gateway administrator access");
  }
}

function publicAccount(account: Account): { email?: string; organization?: string } {
  const result: { email?: string; organization?: string } = {};
  if (account.email) result.email = account.email;
  if (account.organization) result.organization = account.organization;
  return result;
}

export function createHandlers(
  cli: ComposioCli,
  catalog: Pick<Catalog, "list" | "appDetails"> = new Catalog(cli),
): FeatureHandlers<typeof contract> {
  let installing: Promise<void> | undefined;
  return {
    async status(_input, context) {
      const manage = canManage(context);
      const version = await cli.version();
      const installed = version !== undefined || (await cli.binary()) !== undefined;
      const supported = version !== undefined && compareVersions(version, MINIMUM_CLI_VERSION) >= 0;
      const status: {
        installed: boolean;
        version?: string;
        minimumVersion: string;
        supported: boolean;
        signedIn?: boolean;
        account?: { email?: string; organization?: string };
        canManage: boolean;
      } = { installed, minimumVersion: MINIMUM_CLI_VERSION, supported, canManage: manage };
      if (version) status.version = version;
      if (manage && supported) {
        const account = await cli.whoami();
        status.signedIn = Boolean(account);
        if (account) status.account = publicAccount(account);
      }
      return status;
    },
    async "cli.install"(_input, context) {
      requireAdmin(context);
      installing ??= cli.install().finally(() => {
        installing = undefined;
      });
      await installing;
      const version = await cli.version();
      return version ? { version } : {};
    },
    async "login.start"(_input, context) {
      requireAdmin(context);
      const { url } = await cli.startLogin();
      return { url };
    },
    async "login.poll"(input, context) {
      requireAdmin(context);
      const account = await cli.pollLogin(input.timeoutSeconds);
      return account ? { signedIn: true, account: publicAccount(account) } : { signedIn: false };
    },
    async logout(_input, context) {
      requireAdmin(context);
      await cli.logout();
      return { ok: true as const };
    },
    async "connections.list"(_input, context) {
      requireAdmin(context);
      return { connections: await cli.connections() };
    },
    async "link.start"(input, context) {
      requireAdmin(context);
      return await cli.startLink(input.toolkit, input.alias);
    },
    async "catalog.list"(input, context) {
      requireAdmin(context);
      const request: { query?: string; category?: string; offset: number; limit: number } = {
        offset: input.offset,
        limit: input.limit,
      };
      if (input.query) request.query = input.query;
      if (input.category) request.category = input.category;
      return await catalog.list(request);
    },
    async "app.details"(input, context) {
      requireAdmin(context);
      return await catalog.appDetails(input.slug);
    },
    async "connection.remove"(input, context) {
      requireAdmin(context);
      await cli.removeConnection(input.connectionId);
      return { ok: true as const };
    },
  };
}

export default defineFeaturePlugin({
  contract,
  name: "Composio",
  description: "Use the local Composio CLI for authenticated external-app actions.",
  setup(api) {
    api.on(
      "before_prompt_build",
      (_event, ctx) => {
        if (!ctx.toolAuthority?.allows("exec")) {
          return;
        }
        ctx.toolAuthority.assertActive();
        return { prependContext: COMPOSIO_CONTEXT };
      },
      { requiresToolAuthority: true },
    );
    return createHandlers(new ComposioCli());
  },
});

import { Type } from "typebox";
import { defineFeatureContract } from "openclaw/plugin-sdk/feature-contract";

const Empty = Type.Object({}, { additionalProperties: false });
const Ok = Type.Object({ ok: Type.Literal(true) }, { additionalProperties: false });
const Account = Type.Object(
  {
    email: Type.Optional(Type.String({ maxLength: 320 })),
    organization: Type.Optional(Type.String({ maxLength: 256 })),
  },
  { additionalProperties: false },
);
const Toolkit = Type.String({ minLength: 1, maxLength: 64, pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$" });
const ConnectionId = Type.String({ minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$" });
const Url = Type.String({ minLength: 1, maxLength: 2048 });
const Connection = Type.Object(
  {
    id: ConnectionId,
    toolkit: Type.String({ maxLength: 64 }),
    status: Type.String({ maxLength: 32 }),
    alias: Type.Optional(Type.String({ maxLength: 128 })),
    wordId: Type.Optional(Type.String({ maxLength: 128 })),
  },
  { additionalProperties: false },
);

const Slug = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z0-9][a-z0-9_-]*$" });
const CategoryId = Type.String({ maxLength: 32 });
const Text = (maxLength: number) => Type.String({ maxLength });
const CatalogItem = Type.Object(
  {
    slug: Slug,
    name: Text(80),
    description: Text(280),
    toolsCount: Type.Integer({ minimum: 0 }),
    triggersCount: Type.Integer({ minimum: 0 }),
    noAuth: Type.Boolean(),
    featured: Type.Boolean(),
    category: Type.Optional(CategoryId),
    tagline: Type.Optional(Text(160)),
  },
  { additionalProperties: false },
);
const ToolSummary = Type.Object(
  { name: Text(80), description: Text(200), destructive: Type.Boolean() },
  { additionalProperties: false },
);

export const contract = defineFeatureContract({
  pluginId: "composio",
  operations: {
    status: {
      kind: "query",
      description: "Report whether the Composio CLI is installed, its version, and the signed-in account.",
      input: Empty,
      output: Type.Object(
        {
          installed: Type.Boolean(),
          version: Type.Optional(Type.String({ maxLength: 64 })),
          minimumVersion: Type.String({ maxLength: 64 }),
          supported: Type.Boolean(),
          signedIn: Type.Optional(Type.Boolean()),
          account: Type.Optional(Account),
          canManage: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
    },
    "cli.install": {
      kind: "action",
      description: "Install the Composio CLI with the official installer.",
      input: Empty,
      output: Type.Object({ version: Type.Optional(Type.String({ maxLength: 64 })) }, { additionalProperties: false }),
    },
    "login.start": {
      kind: "action",
      description: "Start a Composio browser sign-in and return its authorization link.",
      input: Empty,
      output: Type.Object({ url: Url }, { additionalProperties: false }),
    },
    "login.poll": {
      kind: "action",
      description: "Wait briefly for a pending Composio sign-in to complete.",
      input: Type.Object({ timeoutSeconds: Type.Integer({ minimum: 1, maximum: 60 }) }, { additionalProperties: false }),
      output: Type.Object({ signedIn: Type.Boolean(), account: Type.Optional(Account) }, { additionalProperties: false }),
    },
    logout: {
      kind: "action",
      description: "Sign the Composio CLI out.",
      input: Empty,
      output: Ok,
    },
    "connections.list": {
      kind: "query",
      description: "List connected Composio app accounts.",
      input: Empty,
      output: Type.Object({ connections: Type.Array(Connection, { maxItems: 500 }) }, { additionalProperties: false }),
    },
    "link.start": {
      kind: "action",
      description: "Start linking an app account, such as Gmail, and return its authorization link.",
      input: Type.Object(
        { toolkit: Toolkit, alias: Type.Optional(ConnectionId) },
        { additionalProperties: false },
      ),
      output: Type.Object({ connectionId: ConnectionId, url: Url, toolkit: Type.String({ maxLength: 64 }) }, { additionalProperties: false }),
    },
    "catalog.list": {
      kind: "query",
      description: "Browse and search Composio's app catalog with curated categories.",
      input: Type.Object(
        {
          query: Type.Optional(Type.String({ maxLength: 80 })),
          category: Type.Optional(CategoryId),
          offset: Type.Integer({ minimum: 0, maximum: 5000 }),
          limit: Type.Integer({ minimum: 1, maximum: 60 }),
        },
        { additionalProperties: false },
      ),
      output: Type.Object(
        {
          items: Type.Array(CatalogItem, { maxItems: 60 }),
          total: Type.Integer({ minimum: 0 }),
          catalogSize: Type.Integer({ minimum: 0 }),
          categories: Type.Array(
            Type.Object(
              { id: CategoryId, label: Text(64), count: Type.Integer({ minimum: 0 }) },
              { additionalProperties: false },
            ),
            { maxItems: 32 },
          ),
        },
        { additionalProperties: false },
      ),
    },
    "app.details": {
      kind: "query",
      description: "Describe one Composio app: authentication, counts, and highlighted actions.",
      input: Type.Object({ slug: Slug }, { additionalProperties: false }),
      output: Type.Object(
        {
          slug: Slug,
          name: Text(80),
          description: Text(600),
          toolsCount: Type.Integer({ minimum: 0 }),
          triggersCount: Type.Integer({ minimum: 0 }),
          noAuth: Type.Boolean(),
          managedAuth: Type.Array(Text(64), { maxItems: 8 }),
          authModes: Type.Array(Text(64), { maxItems: 8 }),
          category: Type.Optional(CategoryId),
          tagline: Type.Optional(Text(160)),
          highlights: Type.Array(ToolSummary, { maxItems: 8 }),
        },
        { additionalProperties: false },
      ),
    },
    "connection.remove": {
      kind: "action",
      description: "Remove a connected Composio app account.",
      input: Type.Object({ connectionId: ConnectionId }, { additionalProperties: false }),
      output: Ok,
    },
  },
  events: {},
});

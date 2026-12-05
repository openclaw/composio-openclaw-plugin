# Composio for OpenClaw

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

> [!WARNING]
> **Not for distribution.** This repository is a working fork by the OpenClaw
> team, shared so the Composio team can review it and fold it into the official
> plugin. It is not an official Composio release. Don't install it from here or
> republish it; use the official Composio plugin on ClawHub instead.

Connect OpenClaw to [1,000+ apps](https://composio.dev/toolkits) through
[Composio's hosted MCP server](https://docs.composio.dev/docs/composio-connect).
Ask for the outcome; OpenClaw chooses the workflow, while
[Composio](https://composio.dev) handles tool discovery, live schemas, OAuth
connections, and execution.

## What you can do

- Read email, calendars, tickets, source control, CRM records, and cloud files.
- Create approved issues, messages, events, tasks, and other app records.
- Connect a missing account without leaving the active task.
- Coordinate multi-app workflows with parallel calls.

For example:

```text
List my open GitHub pull requests and the Linear issues linked to them.
Draft a summary of today's meetings, then ask before sending it to Slack.
Connect my Notion account and resume the database lookup after I authorize it.
```

## Install the official plugin

For normal use, install the **official** plugin from ClawHub, not from this fork:

```bash
openclaw plugins install clawhub:@composio/composio
openclaw plugins enable composio
openclaw gateway restart
```

The rest of this document describes the working-fork implementation, not what a
particular official release contains. This implementation registers no prompt
hook and requires no conversation-access grant. To inspect a local test build:

```bash
openclaw plugins inspect composio --runtime --json
openclaw skills info composio --json
```

The runtime inspection should report the `composio_app_connection` agent tool and no hooks. The
`composio` skill should be eligible, model-visible, and user-invocable.

## Sign in

The plugin's manifest declares one MCP server, `composio`, at
`https://connect.composio.dev/mcp` with OAuth. OpenClaw owns the sign-in: it
registers itself with Composio, opens Composio's sign-in page, receives the
callback, and keeps the credential on the Gateway. The plugin never sees a
token, and nothing is installed on the Gateway host.

A Gateway administrator signs in from either place:

- **In chat:** after the plugin is installed from its ClawHub recommendation,
  that same card offers **Sign in**. When sign-in completes, the card shows
  **Connected**.
- **On the plugin's page:** open Composio under Plugins and select **Sign in**
  under **Accounts**. **Sign out** is in the same place.

Composio is one account for the whole Gateway. Once signed in, agents may get tools for discovery, schemas, execution, and connection management. The server's live catalog is authoritative; tool availability also depends on host policy. Uninstalling the plugin removes the saved sign-in.

Browser sign-in needs the Control UI served by this Gateway over HTTPS or a
browser-trusted loopback address, because Composio redirects back to the
Gateway. See OpenClaw's MCP documentation for sign-in from a terminal.

## App requests in chat

OpenClaw's bundled ClawHub skill guides plugin discovery. For an app request
through Composio, the agent calls `composio_app_connection` with the app name
or toolkit slug, including when continuing a request after the Composio plugin
was just installed. The tool checks the name against Composio's public catalog,
which needs no account, and resolves exact names, slugs, and reviewed aliases.
It cannot install software, sign anyone in, link accounts, or run an app action.

When the owning host reports no Composio tools, the tool returns text pointing to the original **Sign in** recommendation. It does not stage a hidden card. When the Gateway advertises Composio's search and connection tools, it returns a separate native app card in the current assistant message. History retains only the app's name and toolkit slug—not a sign-in URL or account data. On hosts without the plugin-owned MCP runtime bridge, no app card is offered.

The card's **Connect** is separate from Composio sign-in. Opening chat history checks the requested toolkit's connection state; it does not initiate consent. A Gateway administrator's click rechecks the toolkit, then requests **one** new link. The card shows **Preparing authorization** without opening a tab. It opens only a validated provider-issued HTTPS Connect Link; if the browser cannot confirm that it opened, **Open authorization** lets the user open the same link directly. The card displays its own status-aware introduction, including on replay. For a connected app, **Manage** opens the Composio page inside OpenClaw. While the attempt is pending, the same card checks for provider confirmation. Closing the tab, elapsed time, a different active account or a changed response format does not confirm the attempt. This flow does not read Gmail, schedule a continuation, or send a message. Non-admins cannot start or inspect a connection.

### Hosted response compatibility

The signed-in hosted catalog advertises `COMPOSIO_MANAGE_CONNECTIONS` with explicit per-toolkit `add` and read-only `list` actions. Omitted actions default to `add` and must not be used to check status. The card reads the requested toolkit's account list, not a ranked search result. When the add reply identifies the account (directly or by a single initiated row), only that account can confirm the pending connection. Neither the list nor the ID is sent to chat or the browser. The wait tool is not polled: its description requires the user's confirmation first.

The hosted tools do **not** publish operation-specific output schemas. Tests cover the hosted Gmail list and add response shapes using invented values, including an active account row with extra provider metadata. For an unfamiliar result, the card declines to show a link or confirm an attempt. See [Composio’s card example](https://docs.composio.dev/docs/authentication#render-connection-links-as-cards) and its [published meta-tool schemas](https://github.com/ComposioHQ/composio/blob/382eefd86356a90b2a40769817b501bf611c0aab/docs/public/data/meta-tools.json).

## Composio page

The plugin adds a **Composio** page to the Control UI sidebar. It reads from
OpenClaw whether the Gateway is signed in to Composio, with the viewer's own
permissions, and rereads when you return to the tab.

- **Signed out:** one setup step, signing in, with where to do it, plus example
  requests that combine apps.
- **Signed in:** the title shows a Signed in pill above the examples. Manage the
  account under **Plugins → Composio → Accounts**.
- **Not an administrator:** a note that administrators manage Composio.

The page does not list Composio's app catalog or your connected accounts in
this version. App logos load in the browser from `logos.composio.dev`, and a
lettered tile is shown if a logo fails.

Native plugin pages need the Control UI served by this Gateway over HTTPS or
a browser-trusted loopback address. The plugin requires OpenClaw 2026.11.10 or
newer.

## How it works

```text
external-app request
        |
        v
App setup -> ClawHub discovery -> Composio recommendation -> Sign in (OpenClaw-owned OAuth)
Other app work -> OpenClaw tool policy + bundled skill
        |
        v
Composio's MCP tools, called by OpenClaw with the Gateway's sign-in
        |
        v
Composio-managed app connection and tool
```

The package is a native OpenClaw plugin with three parts:

- An `mcpServers` declaration in `openclaw.plugin.json`. OpenClaw connects to
  the server, owns its OAuth sign-in, and applies its normal tool policy to the
  server's tools.
- One display-only agent tool, `composio_app_connection`, and two admin-only Gateway methods for its card: `composio.link.status` and `composio.link.start`.
- A bundled `composio` skill with routing, sign-in, execution, recovery, and
  safety guidance.

## Use

Natural-language external-app requests route through Composio by default after
the plugin is installed. You can also invoke the skill explicitly:

```text
/composio List my open GitHub pull requests.
/composio Send this approved update to the release channel.
```

The skill follows a narrow workflow:

1. Find tools for the task with `COMPOSIO_SEARCH_TOOLS`.
2. Read the live schema with `COMPOSIO_GET_TOOL_SCHEMAS` when inputs are unclear.
3. Run the tools with `COMPOSIO_MULTI_EXECUTE_TOOL`.
4. For a missing app or a connection request, show its app card and stop; let the user initiate authorization.
5. Use Composio's remote sandbox for large results or bulk processing.

Another integration is used only when the user asks for it or Composio cannot
provide the required capability. Native OpenClaw tools remain the route for
local files, shell work, browser interaction, and public web search.

## Trust boundary

Composio's tools act through the one account this Gateway is signed in to and
the apps connected to it. This integration is intended for a trusted local
operator or a deployment whose sender, tool, and plugin policies explicitly
authorize those accounts.

Installing the plugin does not authorize arbitrary channel participants,
scheduled jobs, or subagents to use the operator's accounts. Share
authorization URLs only with the user who asked for that connection. Never
replay an uncertain write through another execution surface.

OpenClaw controls plugin enablement, tool availability, sandboxing, and
approvals. Composio accounts and some connected services may require paid
plans.

## Updates

Preview and apply plugin updates through OpenClaw's tracked ClawHub install:

```bash
openclaw plugins update composio --dry-run
openclaw plugins update composio
```

## Development

Install dependencies, then build and run the unit tests:

```bash
npm ci --ignore-scripts
npm run check
npm test
```

`npm run check` type-checks the backend and the page. `npm run build` cleans
`dist`, compiles the sources, bundles the backend into
`dist/index.js` with esbuild (only `openclaw` stays external), and runs
`openclaw plugins build` to bundle the page into `dist/control-ui/` and update
the manifest's `controlUi` entry. `npm run pack` builds and writes the
`npm pack` artifact, which includes the bundled skill.

`npm run harness` serves the built page at `http://127.0.0.1:4317` with a stand-in
Control UI host for visual checks. The sign-in state is a fixture; no Composio
account is needed. Choose it with `?scenario=signedout`, `signedin`, `viewer`
or `unavailable`, and add `&theme=light` for the light theme. To preview with
host styles, set `OPENCLAW_CONTROL_UI_STYLES` to an OpenClaw checkout's
`ui/src/styles` directory. The harness serves the host's original stylesheets
read-only; it does not run that checkout. Alternatively, point
`OPENCLAW_CONTROL_UI_ASSETS` at a built host's `dist/control-ui/assets`
directory. To preview another package in the same synthetic host, set
`PLUGIN_PACKAGE_ROOT` to a separately built or unpacked plugin directory before
starting `node tests/harness/server.mjs`.

Run `npm test` to check app resolution and tool guidance, the manifest's MCP
declaration, and registration in an isolated, real OpenClaw loader. Run
`npm run validate` for the authored manifest and browser bundle.

### Working-fork package

`0.4.3` identifies the local-preview build with the single-row, status-aware app connection card. Keep `package.json`, the manifest, and
the bundled skill metadata in sync. `npm pack` is for inspecting and testing
the artifact locally; it does not publish it. The offline fixture proves page
rendering, not a live Composio sign-in or app consent. Merging a change here
is not an npm, ClawHub, or official Composio release.

## License

MIT. See [LICENSE](./LICENSE).

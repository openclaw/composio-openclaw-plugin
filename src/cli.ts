import { execFile } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

/** Oldest CLI verified to emit the connection IDs, link JSON, and non-interactive flags the page uses. */
export const MINIMUM_CLI_VERSION = "0.6.4";
export const INSTALLER_URL = "https://composio.dev/install";

const MAX_OUTPUT_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const TOOLKIT_SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const ACCOUNT_SELECTOR = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const CLI_KEY = /^[A-Za-z0-9-]{8,128}$/u;

export type RunResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

export type Runner = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number; env: NodeJS.ProcessEnv },
) => Promise<RunResult>;

export type CliEnvironment = {
  env: NodeJS.ProcessEnv;
  home: string;
  run: Runner;
  fetchText: (url: string) => Promise<string>;
};

/** Runs a file without a shell; stdin is closed so interactive prompts end instead of hanging. */
export const defaultRunner: Runner = (file, args, options) =>
  new Promise((resolve) => {
    const child = execFile(
      file,
      [...args],
      {
        env: options.env,
        timeout: options.timeoutMs,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const failure = error as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        const code = failure ? (failure as { code?: unknown }).code : 0;
        resolve({
          code: typeof code === "number" ? code : null,
          stdout: String(stdout),
          stderr: String(stderr),
          timedOut: Boolean(failure?.killed),
        });
      },
    );
    child.stdin?.end();
  });

async function defaultFetchText(url: string): Promise<string> {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) {
    throw new Error("Installer download failed with HTTP " + response.status);
  }
  if (new URL(response.url || url).protocol !== "https:") {
    throw new Error("Installer download must use HTTPS");
  }
  return await response.text();
}

export function defaultEnvironment(): CliEnvironment {
  return { env: process.env, home: homedir(), run: defaultRunner, fetchText: defaultFetchText };
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Finds the CLI on PATH, then in the official installer's default locations. */
export async function resolveBinary(environment: CliEnvironment): Promise<string | undefined> {
  const pathEntries = (environment.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const candidates = [
    ...pathEntries.map((entry) => path.join(entry, "composio")),
    path.join(environment.home, ".local", "bin", "composio"),
    path.join(environment.home, ".composio", "composio"),
  ];
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export function compareVersions(left: string, right: string): number {
  const parse = (value: string) =>
    (value.split("-")[0] ?? "").split(".").map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) {
      return Math.sign(difference);
    }
  }
  return 0;
}

export function parseVersion(output: string): string | undefined {
  return /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/u.exec(output)?.[1];
}

function parseJson(output: string): unknown {
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start < 0 || end < start) {
    return undefined;
  }
  try {
    return JSON.parse(output.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export type Account = { email?: string; organization?: string; accountType?: string };

export function parseWhoami(result: RunResult): Account | undefined {
  if (result.code !== 0) {
    return undefined;
  }
  const record = asRecord(parseJson(result.stdout));
  if (!record) {
    return undefined;
  }
  const account: Account = {};
  const email = optionalString(record.email);
  const organization = optionalString(record.current_org_name);
  const accountType = optionalString(record.account_type);
  if (email) account.email = email;
  if (organization) account.organization = organization;
  if (accountType) account.accountType = accountType;
  return email || organization ? account : undefined;
}

export type Connection = {
  id: string;
  toolkit: string;
  status: string;
  alias?: string;
  wordId?: string;
};

export function parseConnections(output: string): Connection[] {
  const record = asRecord(parseJson(output));
  if (!record) {
    throw new Error("Composio returned an unreadable connection list");
  }
  const connections: Connection[] = [];
  for (const [toolkit, entries] of Object.entries(record)) {
    if (!Array.isArray(entries)) {
      continue;
    }
    for (const entry of entries) {
      const item = asRecord(entry);
      const id = optionalString(item?.id);
      if (!item || !id) {
        continue;
      }
      const connection: Connection = {
        id,
        toolkit,
        status: optionalString(item.status)?.toUpperCase() ?? "UNKNOWN",
      };
      const alias = optionalString(item.alias);
      const wordId = optionalString(item.word_id);
      if (alias) connection.alias = alias;
      if (wordId) connection.wordId = wordId;
      connections.push(connection);
    }
  }
  return connections.sort(
    (left, right) => left.toolkit.localeCompare(right.toolkit) || left.id.localeCompare(right.id),
  );
}

export function parseAuthorizationUrl(output: string): string | undefined {
  for (const match of output.matchAll(/https:\/\/[^\s"'<>]+/gu)) {
    try {
      const url = new URL(match[0]);
      if (url.hostname === "composio.dev" || url.hostname.endsWith(".composio.dev")) {
        return url.toString();
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

export function cliKeyFromLoginUrl(url: string): string | undefined {
  const key = new URL(url).searchParams.get("cliKey") ?? undefined;
  return key && CLI_KEY.test(key) ? key : undefined;
}

export type LinkStart = { connectionId: string; url: string; toolkit: string };

export function parseLinkStart(output: string): LinkStart {
  const record = asRecord(parseJson(output));
  const connectionId = optionalString(record?.connected_account_id);
  const redirect = optionalString(record?.redirect_url);
  const url = redirect ? parseAuthorizationUrl(redirect) : undefined;
  const toolkit = optionalString(record?.toolkit);
  if (!record || !connectionId || !url || !toolkit) {
    const message = optionalString(record?.message) ?? optionalString(record?.error);
    throw new Error(message ?? "Composio did not return an authorization link");
  }
  return { connectionId, url, toolkit };
}

export type Toolkit = {
  slug: string;
  name: string;
  description: string;
  toolsCount: number;
  triggersCount: number;
  noAuth: boolean;
};

function parseJsonArray(output: string): unknown[] | undefined {
  const start = output.indexOf("[");
  const end = output.lastIndexOf("]");
  if (start < 0 || end < start) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(output.slice(start, end + 1));
    return Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

function clip(value: string, length: number): string {
  return value.length > length ? value.slice(0, length - 1).trimEnd() + "…" : value;
}

export function parseToolkits(output: string): Toolkit[] {
  const entries = parseJsonArray(output);
  if (!entries) {
    throw new Error("Composio returned an unreadable app list");
  }
  const toolkits: Toolkit[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const item = asRecord(entry);
    const slug = optionalString(item?.slug);
    if (!item || !slug || !TOOLKIT_SLUG.test(slug) || seen.has(slug) || item.enabled === false) {
      continue;
    }
    seen.add(slug);
    toolkits.push({
      slug,
      name: clip(optionalString(item.name) ?? slug, 80),
      description: clip(optionalString(item.description) ?? "", 280),
      toolsCount: count(item.tools_count),
      triggersCount: count(item.triggers_count),
      noAuth: item.is_no_auth === true,
    });
  }
  return toolkits;
}

export type ToolkitInfo = {
  slug: string;
  name: string;
  description: string;
  toolsCount: number;
  triggersCount: number;
  noAuth: boolean;
  managedAuth: string[];
  authModes: string[];
};

function stringList(value: unknown, limit: number): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.length <= 64).slice(0, limit)
    : [];
}

export function parseToolkitInfo(output: string): ToolkitInfo {
  const record = asRecord(parseJson(output));
  const slug = optionalString(record?.slug);
  if (!record || !slug) {
    throw new Error("Composio returned unreadable app details");
  }
  const meta = asRecord(record.meta) ?? {};
  return {
    slug,
    name: clip(optionalString(record.name) ?? slug, 80),
    description: clip(optionalString(meta.description) ?? "", 600),
    toolsCount: count(meta.tools_count),
    triggersCount: count(meta.triggers_count),
    noAuth: record.is_no_auth === true,
    managedAuth: stringList(record.composio_managed_auth_schemes, 8),
    authModes: stringList(record.auth_modes, 8),
  };
}

export type ToolSummary = { name: string; description: string; destructive: boolean };

export function parseTools(output: string, limit: number): ToolSummary[] {
  const entries = parseJsonArray(output) ?? [];
  const tools: ToolSummary[] = [];
  for (const entry of entries) {
    const item = asRecord(entry);
    const name = optionalString(item?.name) ?? optionalString(item?.slug);
    if (!item || !name) {
      continue;
    }
    tools.push({
      name: clip(name, 80),
      description: clip(optionalString(item.description) ?? "", 200),
      destructive: stringList(item.tags, 32).includes("destructiveHint"),
    });
    if (tools.length >= limit) {
      break;
    }
  }
  return tools;
}

export function assertToolkit(toolkit: string): string {
  const slug = toolkit.trim().toLowerCase();
  if (!TOOLKIT_SLUG.test(slug)) {
    throw new Error("Use a toolkit slug such as gmail or github");
  }
  return slug;
}

export function assertAccountSelector(selector: string): string {
  if (!ACCOUNT_SELECTOR.test(selector)) {
    throw new Error("Invalid connection identifier");
  }
  return selector;
}

function failureMessage(result: RunResult, fallback: string): string {
  if (result.timedOut) {
    return fallback + ": Composio CLI timed out";
  }
  const detail = (result.stderr.trim() || result.stdout.trim()).split("\n").slice(-3).join(" ");
  return detail ? fallback + ": " + detail.slice(0, 400) : fallback;
}

export class ComposioCli {
  constructor(private readonly environment: CliEnvironment = defaultEnvironment()) {}

  async binary(): Promise<string | undefined> {
    return await resolveBinary(this.environment);
  }

  private async run(args: readonly string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<RunResult> {
    const binary = await this.binary();
    if (!binary) {
      throw new Error("The Composio CLI is not installed");
    }
    return await this.environment.run(binary, args, { timeoutMs, env: this.environment.env });
  }

  async version(): Promise<string | undefined> {
    if (!(await this.binary())) {
      return undefined;
    }
    const result = await this.run(["--version"], 10_000);
    return result.code === 0 ? parseVersion(result.stdout) : undefined;
  }

  async whoami(): Promise<Account | undefined> {
    return parseWhoami(await this.run(["whoami"], 15_000));
  }

  /** Downloads the official installer over HTTPS and runs it with sh, without a shell pipeline. */
  async install(): Promise<void> {
    const script = await this.environment.fetchText(INSTALLER_URL).catch((error: unknown) => {
      if (error instanceof Error && asRecord(error.cause)?.code === "CERT_REVOKED") {
        throw new Error(
          "Composio installer download blocked: the TLS certificate was revoked. " +
            "Contact the server or HTTPS proxy administrator to replace it, then retry. " +
            "Keep certificate verification enabled.",
          { cause: error },
        );
      }
      throw error;
    });
    if (!script.startsWith("#!")) {
      throw new Error("The Composio installer download was not a shell script");
    }
    const directory = await mkdtemp(path.join(tmpdir(), "composio-install-"));
    try {
      const file = path.join(directory, "install.sh");
      await writeFile(file, script, { mode: 0o700 });
      const result = await this.environment.run("sh", [file], {
        timeoutMs: 5 * 60_000,
        env: this.environment.env,
      });
      if (result.code !== 0) {
        // The shell installer exits 1 for curl failures; inspect its diagnostic before tail clipping.
        if (!result.timedOut && /^curl: \(60\)(?:[ \t]|$)/mu.test(result.stderr)) {
          throw new Error(
            "Composio CLI installation failed: TLS certificate verification failed in curl. " +
              "Contact the server or HTTPS proxy administrator to check its certificate, " +
              "or correct curl's maintained custom CA bundle, then retry. " +
              "Keep certificate verification enabled.",
          );
        }
        throw new Error(failureMessage(result, "Composio CLI installation failed"));
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  async startLogin(): Promise<{ url: string; key: string }> {
    const result = await this.run(["login", "--no-browser", "--no-wait", "--no-skill-install"]);
    const url = parseAuthorizationUrl(result.stdout + "\n" + result.stderr);
    const key = url ? cliKeyFromLoginUrl(url) : undefined;
    if (result.code !== 0 || !url || !key) {
      throw new Error(failureMessage(result, "Could not start Composio sign-in"));
    }
    return { url, key };
  }

  /**
   * Waits briefly for the CLI's most recent pending browser sign-in and returns the account
   * once it completes. The CLI rejects --key together with --poll, so this uses its cached
   * pending login; a missing pending login is an error rather than a signed-out result.
   */
  async pollLogin(timeoutSeconds: number): Promise<Account | undefined> {
    const seconds = Math.max(1, Math.min(60, Math.trunc(timeoutSeconds)));
    const result = await this.run(
      ["login", "--poll", "--timeout", String(seconds), "--yes", "--no-skill-install"],
      (seconds + 15) * 1000,
    );
    const account = await this.whoami();
    if (account) {
      return account;
    }
    const output = result.stdout + "\n" + result.stderr;
    if (result.code !== 0 && !parseAuthorizationUrl(output)) {
      throw new Error(failureMessage(result, "Composio sign-in failed"));
    }
    return undefined;
  }

  async logout(): Promise<void> {
    const result = await this.run(["logout", "--yes"]);
    if (result.code !== 0) {
      throw new Error(failureMessage(result, "Composio sign-out failed"));
    }
  }

  async connections(): Promise<Connection[]> {
    const result = await this.run(["connections", "list"]);
    if (result.code !== 0) {
      throw new Error(failureMessage(result, "Could not list Composio connections"));
    }
    return parseConnections(result.stdout);
  }

  async startLink(toolkit: string, alias?: string): Promise<LinkStart> {
    const slug = assertToolkit(toolkit);
    const args = ["link", slug, "--no-wait", "--no-browser"];
    if (alias) {
      args.push("--alias", assertAccountSelector(alias));
    }
    const result = await this.run(args);
    if (result.code !== 0) {
      throw new Error(failureMessage(result, "Could not start linking " + slug));
    }
    return parseLinkStart(result.stdout);
  }

  /** Lists Composio's app catalog, most popular first; a query searches the whole catalog. */
  async toolkits(options: { query?: string; limit: number }): Promise<Toolkit[]> {
    const args = ["dev", "toolkits", "list", "--limit", String(Math.max(1, Math.min(1000, Math.trunc(options.limit))))];
    if (options.query) {
      args.push("--query", options.query.slice(0, 80));
    }
    const result = await this.run(args, 90_000);
    if (result.code !== 0) {
      throw new Error(failureMessage(result, "Could not load the Composio app catalog"));
    }
    return parseToolkits(result.stdout);
  }

  async toolkitInfo(toolkit: string): Promise<ToolkitInfo> {
    const result = await this.run(["dev", "toolkits", "info", assertToolkit(toolkit)], 45_000);
    if (result.code !== 0) {
      throw new Error(failureMessage(result, "Could not load details for " + toolkit));
    }
    return parseToolkitInfo(result.stdout);
  }

  /** Returns the toolkit's most important tools, falling back to its first tools. */
  async toolHighlights(toolkit: string, limit: number): Promise<ToolSummary[]> {
    const slug = assertToolkit(toolkit);
    const important = await this.run(["tools", "list", slug, "--tags", "important", "--limit", String(limit)], 45_000);
    const tools = important.code === 0 ? parseTools(important.stdout, limit) : [];
    if (tools.length > 0) {
      return tools;
    }
    const any = await this.run(["tools", "list", slug, "--limit", String(limit)], 45_000);
    return any.code === 0 ? parseTools(any.stdout, limit) : [];
  }

  async removeConnection(connectionId: string): Promise<void> {
    const result = await this.run(["connections", "remove", assertAccountSelector(connectionId), "--yes"]);
    if (result.code !== 0) {
      throw new Error(failureMessage(result, "Could not remove the connection"));
    }
  }
}

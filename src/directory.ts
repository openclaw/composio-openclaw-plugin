/** Hand-curated directory metadata that Composio's toolkit list does not provide. */

export const CATEGORIES = [
  { id: "email", label: "Email & calendar" },
  { id: "chat", label: "Chat & meetings" },
  { id: "developer", label: "Developer tools" },
  { id: "docs", label: "Docs & knowledge" },
  { id: "projects", label: "Projects & tasks" },
  { id: "crm", label: "CRM & sales" },
  { id: "files", label: "Files & storage" },
  { id: "marketing", label: "Marketing & social" },
  { id: "commerce", label: "Finance & commerce" },
  { id: "data", label: "Data & analytics" },
  { id: "support", label: "Support & ops" },
  { id: "research", label: "Search & AI" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

/** Composio prefixes some digit-leading brands with an underscore, e.g. _1password. */
export const TOOLKIT_SLUG_PATTERN = "^_?[a-z0-9][a-z0-9_-]*$";
const toolkitSlug = new RegExp(TOOLKIT_SLUG_PATTERN, "u");
export function isToolkitSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && toolkitSlug.test(value);
}

export type DirectoryEntry = { category: CategoryId; tagline: string; featured?: true; aliases?: string[] };

/** Slug → category and a short line about what the agent can do once the app is connected. */
export const DIRECTORY: Readonly<Record<string, DirectoryEntry>> = {
  gmail: { category: "email", tagline: "Triage your inbox, draft replies, and send approved email", featured: true },
  outlook: { category: "email", tagline: "Read, search, and send Outlook mail and manage your calendar", featured: true },
  googlecalendar: { category: "email", aliases: ["gcal"], tagline: "Check availability, schedule meetings, and update events", featured: true },
  calendly: { category: "email", tagline: "Look up booking links, scheduled events, and invitees" },
  cal: { category: "email", tagline: "Manage Cal.com event types, bookings, and availability" },
  zoho_mail: { category: "email", tagline: "Read and send Zoho Mail messages" },
  sendgrid: { category: "email", tagline: "Send transactional email and manage templates" },
  slack: { category: "chat", tagline: "Search channels, summarize threads, and post approved messages", featured: true },
  microsoft_teams: { category: "chat", tagline: "Read chats and channels and post to Teams", featured: true },
  discord: { category: "chat", tagline: "Read servers and channels as your Discord account" },
  whatsapp: { category: "chat", tagline: "Send WhatsApp Business messages and templates" },
  zoom: { category: "chat", tagline: "Schedule meetings and fetch recordings and participants", featured: true },
  googlemeet: { category: "chat", tagline: "Create Meet links and look up conference records" },
  webex: { category: "chat", tagline: "Schedule Webex meetings and send messages" },
  fireflies: { category: "chat", tagline: "Search meeting transcripts, summaries, and action items" },
  dialpad: { category: "chat", tagline: "Look up calls, contacts, and send texts" },
  intercom: { category: "chat", tagline: "Read conversations and reply to customers" },
  github: { category: "developer", tagline: "Review pull requests, triage issues, and search code", featured: true },
  bitbucket: { category: "developer", tagline: "Work with Bitbucket repositories and pull requests" },
  sentry: { category: "developer", tagline: "Investigate errors, issues, and releases", featured: true },
  supabase: { category: "developer", tagline: "Query projects, tables, and functions in Supabase" },
  vercel: { category: "developer", tagline: "Inspect deployments, domains, and project settings" },
  cloudflare: { category: "developer", tagline: "Manage DNS records, zones, and Workers" },
  datadog: { category: "developer", tagline: "Query metrics, monitors, and incidents" },
  pagerduty: { category: "developer", tagline: "See who is on call and manage incidents" },
  posthog: { category: "developer", tagline: "Query product analytics events and feature flags" },
  launch_darkly: { category: "developer", tagline: "Inspect and toggle feature flags" },
  neon: { category: "developer", tagline: "Manage Neon Postgres projects and branches" },
  ngrok: { category: "developer", tagline: "Inspect tunnels, endpoints, and domains" },
  figma: { category: "developer", tagline: "Read files, comments, and design components", featured: true },
  notion: { category: "docs", tagline: "Search pages, update databases, and write docs", featured: true },
  googledocs: { category: "docs", tagline: "Create, read, and edit Google Docs", featured: true },
  confluence: { category: "docs", tagline: "Search spaces and create or update pages" },
  coda: { category: "docs", tagline: "Read and update Coda docs and tables" },
  airtable: { category: "docs", tagline: "Read and write records in your bases", featured: true },
  googlesheets: { category: "docs", tagline: "Read, append, and update spreadsheet rows", featured: true },
  share_point: { category: "docs", tagline: "Search SharePoint sites, lists, and documents" },
  baserow: { category: "docs", tagline: "Read and write rows in Baserow tables" },
  miro: { category: "docs", tagline: "Read and add items to Miro boards" },
  mural: { category: "docs", tagline: "Work with Mural boards and widgets" },
  canva: { category: "docs", tagline: "Find designs and export Canva assets" },
  linear: { category: "projects", tagline: "File, triage, and update issues and projects", featured: true },
  jira: { category: "projects", tagline: "Search, create, and transition Jira issues", featured: true },
  asana: { category: "projects", tagline: "Create tasks, update projects, and track progress", featured: true },
  trello: { category: "projects", tagline: "Manage boards, lists, and cards" },
  clickup: { category: "projects", tagline: "Create and update ClickUp tasks and lists" },
  monday: { category: "projects", tagline: "Read and update monday.com boards and items" },
  todoist: { category: "projects", tagline: "Add, complete, and organize your tasks", featured: true },
  googletasks: { category: "projects", tagline: "Manage your Google Tasks lists" },
  wrike: { category: "projects", tagline: "Work with Wrike tasks, folders, and projects" },
  shortcut: { category: "projects", tagline: "Manage Shortcut stories, epics, and iterations" },
  productboard: { category: "projects", tagline: "Capture feedback and manage feature ideas" },
  basecamp: { category: "projects", tagline: "Work with Basecamp projects, to-dos, and messages" },
  hubspot: { category: "crm", tagline: "Look up contacts and deals and log activity", featured: true },
  salesforce: { category: "crm", tagline: "Query accounts, opportunities, and records", featured: true },
  pipedrive: { category: "crm", tagline: "Manage deals, people, and pipeline stages" },
  attio: { category: "crm", tagline: "Search and update records in your Attio workspace" },
  apollo: { category: "crm", tagline: "Find prospects and enrich contacts and companies" },
  close: { category: "crm", tagline: "Manage leads, opportunities, and activities" },
  affinity: { category: "crm", tagline: "Track relationships, lists, and opportunities" },
  zoho: { category: "crm", tagline: "Work with Zoho CRM modules and records" },
  dynamics365: { category: "crm", tagline: "Work with Dynamics 365 accounts and leads" },
  kommo: { category: "crm", tagline: "Manage Kommo leads, contacts, and pipelines" },
  gong: { category: "crm", tagline: "Search calls and conversation insights" },
  docusign: { category: "crm", tagline: "Send envelopes and check signature status" },
  pandadoc: { category: "crm", tagline: "Create documents and track signatures" },
  googledrive: { category: "files", tagline: "Find, read, and organize files in Drive", featured: true },
  dropbox: { category: "files", tagline: "Search, upload, and share Dropbox files" },
  one_drive: { category: "files", tagline: "Find and manage files in OneDrive" },
  box: { category: "files", tagline: "Search and manage Box files and folders" },
  googlephotos: { category: "files", tagline: "Browse albums and media items" },
  twitter: { category: "marketing", tagline: "Read timelines, search posts, and publish approved tweets", featured: true },
  linkedin: { category: "marketing", tagline: "Publish posts and look up your profile" },
  reddit: { category: "marketing", tagline: "Search subreddits and read or submit posts" },
  youtube: { category: "marketing", tagline: "Search videos and manage your channel" },
  facebook: { category: "marketing", tagline: "Manage Facebook Pages and posts" },
  mailchimp: { category: "marketing", tagline: "Manage audiences and email campaigns" },
  klaviyo: { category: "marketing", tagline: "Manage profiles, lists, and campaigns" },
  brevo: { category: "marketing", tagline: "Send campaigns and manage contacts" },
  mailerlite: { category: "marketing", tagline: "Manage subscribers, groups, and campaigns" },
  active_campaign: { category: "marketing", tagline: "Manage contacts and automations" },
  semrush: { category: "marketing", tagline: "Research keywords, domains, and backlinks" },
  ahrefs: { category: "marketing", tagline: "Analyze backlinks, keywords, and site rankings" },
  googleads: { category: "marketing", tagline: "Report on campaigns and manage audiences" },
  metaads: { category: "marketing", tagline: "Report on Meta ad campaigns" },
  typefully: { category: "marketing", tagline: "Draft and schedule social threads" },
  webflow: { category: "marketing", tagline: "Manage Webflow sites and CMS items" },
  stripe: { category: "commerce", tagline: "Look up customers, payments, and subscriptions", featured: true },
  shopify: { category: "commerce", tagline: "Manage products, orders, and customers", featured: true },
  square: { category: "commerce", tagline: "Look up payments, orders, and catalog items" },
  xero: { category: "commerce", tagline: "Work with invoices, contacts, and accounts" },
  quickbooks: { category: "commerce", tagline: "Manage invoices, customers, and reports" },
  freshbooks: { category: "commerce", tagline: "Track invoices, clients, and expenses" },
  brex: { category: "commerce", tagline: "Look up cards, expenses, and transactions" },
  ynab: { category: "commerce", tagline: "Review budgets, accounts, and transactions" },
  gumroad: { category: "commerce", tagline: "Check products, sales, and subscribers" },
  coinbase: { category: "commerce", tagline: "Check balances, prices, and transactions" },
  zoho_books: { category: "commerce", tagline: "Manage Zoho Books invoices and contacts" },
  deel: { category: "commerce", tagline: "Look up contracts, people, and payments" },
  rippling: { category: "commerce", tagline: "Look up employees and company data" },
  bamboohr: { category: "commerce", tagline: "Look up employees, time off, and reports" },
  googlebigquery: { category: "data", tagline: "Run queries and explore datasets", featured: true },
  snowflake: { category: "data", tagline: "Run SQL against your Snowflake warehouse" },
  mixpanel: { category: "data", tagline: "Query events, funnels, and user profiles" },
  amplitude: { category: "data", tagline: "Analyze events, cohorts, and charts" },
  google_analytics: { category: "data", tagline: "Report on traffic, audiences, and conversions" },
  microsoft_clarity: { category: "data", tagline: "Pull session insights and heatmap data" },
  peopledatalabs: { category: "data", tagline: "Enrich people and company records" },
  zendesk: { category: "support", tagline: "Search, update, and reply to tickets", featured: true },
  freshdesk: { category: "support", tagline: "Manage tickets, contacts, and agents" },
  zoho_desk: { category: "support", tagline: "Manage Zoho Desk tickets and contacts" },
  front: { category: "support", tagline: "Read and reply to shared inbox conversations" },
  gorgias: { category: "support", tagline: "Handle e-commerce support tickets" },
  servicenow: { category: "support", tagline: "Create and update incidents and requests" },
  survey_monkey: { category: "support", tagline: "Read surveys and collect responses" },
  perplexityai: { category: "research", tagline: "Ask Perplexity for cited answers", featured: true },
  tavily: { category: "research", tagline: "Run agent-optimized web searches" },
  exa: { category: "research", tagline: "Search the web semantically and fetch contents" },
  serpapi: { category: "research", tagline: "Pull Google search results and news" },
  firecrawl: { category: "research", tagline: "Crawl and extract clean content from websites" },
  hackernews: { category: "research", tagline: "Read top stories, comments, and users" },
  semanticscholar: { category: "research", tagline: "Search papers, authors, and citations" },
  elevenlabs: { category: "research", tagline: "Generate speech and manage voices" },
  heygen: { category: "research", tagline: "Create AI avatar videos" },
  mem0: { category: "research", tagline: "Store and recall long-term memories" },
  google_maps: { category: "research", tagline: "Look up places, directions, and distances" },
  browserbase_tool: { category: "research", tagline: "Run headless browser sessions" },
};

const aliasSlugs = new Map(Object.entries(DIRECTORY).flatMap(([slug, entry]) =>
  (entry.aliases ?? []).map((alias) => [alias, slug] as const),
));

export function toolkitSearchTerm(app: string): string {
  const term = app.trim().toLowerCase().replace(/\s+/gu, " ");
  return aliasSlugs.get(term) ?? term;
}

export function directoryEntry(slug: string): DirectoryEntry | undefined {
  return Object.hasOwn(DIRECTORY, slug) ? DIRECTORY[slug] : undefined;
}

export function isCategory(value: string): value is CategoryId {
  return CATEGORIES.some((category) => category.id === value);
}

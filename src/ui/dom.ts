/** DOM builders shared by the Composio page sections. */
export type Tone = "muted" | "ok" | "warn" | "danger" | "accent";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function append<T extends HTMLElement>(node: T, ...children: (Node | string | undefined | false)[]): T {
  for (const child of children) {
    if (child !== undefined && child !== false) node.append(child);
  }
  return node;
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle";

export function button(
  text: string,
  run: (event: MouseEvent) => void,
  variant: ButtonVariant = "secondary",
  options: { icon?: IconName; size?: "sm" | "md" | "lg"; label?: string } = {},
) {
  const node = el("button", undefined, "cmp-button cmp-button--" + variant + (options.size ? " cmp-button--" + options.size : ""));
  node.type = "button";
  if (options.icon && options.icon !== "arrow") node.append(icon(options.icon));
  if (text) node.append(el("span", text, "cmp-button__label"));
  if (options.icon === "arrow") node.append(icon("arrow"));
  if (options.label) node.setAttribute("aria-label", options.label);
  node.addEventListener("click", (event) => {
    event.stopPropagation();
    run(event);
  });
  return node;
}

/** Runs async work with a spinner and busy label on the button; restores it afterwards. */
export async function busy<T>(node: HTMLButtonElement, label: string, work: () => Promise<T>): Promise<T> {
  const previous = [...node.childNodes];
  const wasDisabled = node.disabled;
  node.disabled = true;
  node.setAttribute("aria-busy", "true");
  node.replaceChildren(spinner("sm"), el("span", label, "cmp-button__label"));
  try {
    return await work();
  } finally {
    node.replaceChildren(...previous);
    node.disabled = wasDisabled;
    node.removeAttribute("aria-busy");
  }
}

/** A destructive button that asks for a second press before acting. */
export function confirmButton(text: string, confirmText: string, run: (node: HTMLButtonElement) => void, variant: ButtonVariant = "ghost") {
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const node = button(text, () => {
    if (!armed) {
      armed = true;
      node.classList.add("cmp-button--armed");
      label.textContent = confirmText;
      timer = setTimeout(() => {
        armed = false;
        node.classList.remove("cmp-button--armed");
        label.textContent = text;
      }, 4000);
      return;
    }
    clearTimeout(timer);
    armed = false;
    node.classList.remove("cmp-button--armed");
    label.textContent = text;
    run(node);
  }, variant);
  const label = node.querySelector(".cmp-button__label") as HTMLElement;
  return node;
}

export function spinner(size: "sm" | "md" | "lg" = "md") {
  const node = el("span", undefined, "cmp-spinner cmp-spinner--" + size);
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function pill(text: string, tone: Tone) {
  return el("span", text, "cmp-pill cmp-pill--" + tone);
}

export function note(text: string, tone: Tone = "muted") {
  return el("p", text, "cmp-note cmp-note--" + tone);
}

export function card(title?: string, ...children: (Node | undefined | false)[]) {
  const node = el("section", undefined, "cmp-card");
  if (title) node.append(el("h2", title, "cmp-card__title"));
  return append(node, ...children);
}

export function panel(title: string, description: string, ...children: (Node | undefined | false)[]) {
  return card(title, el("p", description, "cmp-card__lede"), ...children);
}

export function facts(rows: ReadonlyArray<readonly [string, string | Node]>) {
  const list = el("dl", undefined, "cmp-facts");
  for (const [label, value] of rows) {
    const description = el("dd");
    description.append(value);
    list.append(el("dt", label), description);
  }
  return list;
}

export function stat(label: string, value: string | Node, options: { tone?: Tone; hint?: string; onClick?: () => void } = {}) {
  const node = el(options.onClick ? "button" : "div", undefined, "cmp-stat" + (options.onClick ? " cmp-stat--action" : "")) as HTMLElement;
  if (node instanceof HTMLButtonElement) {
    node.type = "button";
    node.addEventListener("click", options.onClick!);
  }
  const valueNode = el("span", undefined, "cmp-stat__value" + (options.tone ? " cmp-tone--" + options.tone : ""));
  valueNode.append(value);
  node.append(el("span", label, "cmp-stat__label"), valueNode);
  if (options.hint) node.append(el("span", options.hint, "cmp-stat__hint"));
  return node;
}

export function skeleton(className: string) {
  const node = el("div", undefined, "cmp-skeleton " + className);
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function emptyState(iconName: IconName, title: string, text: string, ...actions: Node[]) {
  const node = el("div", undefined, "cmp-empty");
  const badge = el("span", undefined, "cmp-empty__icon");
  badge.append(icon(iconName));
  node.append(badge, el("strong", title, "cmp-empty__title"), el("p", text, "cmp-empty__text"));
  if (actions.length) node.append(append(el("div", undefined, "cmp-empty__actions"), ...actions));
  return node;
}

const LOGO_BASE = "https://logos.composio.dev/api/";

/** An app logo from Composio's logo service, falling back to a colored monogram. */
export function logo(slug: string, name: string, size = 40) {
  const frame = el("span", undefined, "cmp-logo");
  frame.style.setProperty("--cmp-logo-size", size + "px");
  frame.style.setProperty("--cmp-logo-hue", String(hue(slug)));
  const fallback = el("span", (name.trim()[0] ?? "?").toUpperCase(), "cmp-logo__monogram");
  const image = el("img", undefined, "cmp-logo__image");
  image.alt = "";
  image.loading = "lazy";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
  image.width = size;
  image.height = size;
  image.addEventListener("load", () => frame.classList.add("cmp-logo--loaded"), { once: true });
  image.addEventListener("error", () => image.remove(), { once: true });
  image.src = LOGO_BASE + encodeURIComponent(slug);
  frame.append(fallback, image);
  return frame;
}

function hue(value: string): number {
  let hash = 0;
  for (const char of value) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

export function titleCase(slug: string): string {
  return slug.replace(/[_-]+/gu, " ").replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function plural(count: number, one: string, many = one + "s"): string {
  return count.toLocaleString() + " " + (count === 1 ? one : many);
}

export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

const SVG = "http://www.w3.org/2000/svg";

const ICONS = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4.35-4.35",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 11a8 8 0 0 0-14.9-3.9M4 4v4h4M4 13a8 8 0 0 0 14.9 3.9M20 20v-4h-4",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  copy: "M9 9h10v10H9zM5 15V5h10",
  plug: "M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0V8ZM12 17v4",
  alert: "M12 8v5M12 16.5v.5M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z",
  terminal: "M4 5h16v14H4zM7.5 9.5 10 12l-2.5 2.5M12.5 15h4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 20a7 7 0 0 1 14 0",
  shield: "M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z",
  bolt: "M13 3 5 14h6l-1 7 8-11h-6l1-7Z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  x: "M6 6l12 12M18 6 6 18",
  arrow: "M5 12h14M13 6l6 6-6 6",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z",
  key: "M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7Z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  trash: "M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4ZM5 17a3 3 0 0 1 3-3h11",
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 16) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("cmp-icon");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

export function externalLink(text: string, href: string, className = "cmp-link") {
  const node = el("a", undefined, className);
  node.href = href;
  node.target = "_blank";
  node.rel = "noopener noreferrer";
  node.append(el("span", text), icon("external", 14));
  return node;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

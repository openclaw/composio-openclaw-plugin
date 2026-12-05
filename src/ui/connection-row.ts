import brandSvg from "../../assets/composio.svg" with { type: "text" };
import calendarSvg from "../../assets/googlecalendar.svg" with { type: "text" };
import gmailSvg from "../../assets/gmail.svg" with { type: "text" };
import { append, el, icon, logo } from "./dom.js";
import type { presentation } from "./connection-presentation.js";

function artwork(svg: string, className: string) {
  const image = el("img", undefined, className);
  image.src = "data:image/svg+xml," + encodeURIComponent(svg);
  image.alt = "";
  return image;
}

export function connectionRow(app: { slug: string; name: string }, run: () => void) {
  const element = el("section", undefined, "card cmp-connection");
  element.setAttribute("aria-label", app.name + " via Composio");
  const chip = el("span", undefined, "cmp-connection__chip");
  chip.setAttribute("aria-hidden", "true");
  const localMark = app.slug === "gmail" ? gmailSvg : app.slug === "googlecalendar" ? calendarSvg : undefined;
  const tile = el("span", undefined, "cmp-connection__tile");
  tile.append(localMark ? artwork(localMark, "cmp-connection__app-mark") : app.name.charAt(0));
  chip.append(tile, artwork(brandSvg, "cmp-connection__brand"));
  const title = append(el("span", undefined, "cmp-connection__title"),
    el("strong", app.name, "cmp-connection__name"), " ", el("small", "via Composio", "cmp-connection__sub"));
  title.title = element.getAttribute("aria-label")!;
  const status = el("span", undefined, "cmp-connection__status");
  status.setAttribute("role", "status");
  const button = el("button", undefined, "cmp-connection__button");
  button.type = "button";
  button.addEventListener("click", event => { if (event.isTrusted) run(); });
  element.append(chip, append(el("span", undefined, "cmp-connection__identity"), title, status), button);
  let lastStatus = "";
  return {
    element,
    update(view: ReturnType<typeof presentation>, allowed: boolean) {
      // A restricted/offline viewer never starts an external logo request.
      if (!localMark && allowed && tile.parentNode === chip) tile.replaceWith(logo(app.slug, app.name, 32));
      if (view.status !== lastStatus) {
        lastStatus = view.status;
        status.replaceChildren();
        status.title = view.status;
        if (view.style === "success") status.append(icon("check", 15));
        if (view.style === "busy") {
          const spinner = el("span", undefined, "cmp-connection__spinner");
          spinner.setAttribute("aria-hidden", "true");
          status.append(spinner);
        }
        status.append(el("span", view.status, "cmp-connection__label"));
      }
      if (button.textContent !== view.label) button.textContent = view.label;
      button.classList.toggle("cmp-connection__button--primary", view.action === "start");
      button.disabled = view.disabled || !allowed;
    },
  };
}

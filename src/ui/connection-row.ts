import brandSvg from "../../assets/composio.svg" with { type: "text" };
import calendarSvg from "../../assets/googlecalendar.svg" with { type: "text" };
import { append, el, icon, logo } from "./dom.js";

const brand = "data:image/svg+xml," + encodeURIComponent(brandSvg);
const calendar = "data:image/svg+xml," + encodeURIComponent(calendarSvg);
function artwork(src: string, className: string) {
  const image = el("img", undefined, className);
  image.src = src;
  image.alt = "";
  return image;
}

export function connectionButton(label: string, run: (event: MouseEvent) => void, variant = "primary", disabled = false) {
  const button = el("button", label, "cmp-connection__button cmp-connection__button--" + variant);
  button.type = "button";
  button.disabled = disabled;
  button.addEventListener("click", run);
  return button;
}

export function connectionRow(app: { slug: string; name: string }) {
  const name = app.name;
  const element = el("section", undefined, "card cmp-connection");
  element.setAttribute("aria-label", name + " via Composio");
  const listing = el("div", undefined, "cmp-connection__listing");
  const chip = el("span", undefined, "cmp-connection__chip");
  chip.setAttribute("aria-hidden", "true");
  chip.append(app.slug === "googlecalendar"
    ? append(el("span", undefined, "cmp-connection__calendar"), artwork(calendar, "cmp-connection__app-mark"))
    : logo(app.slug, app.name, 32), artwork(brand, "cmp-connection__brand"));
  const subtitle = el("small", "via Composio", "cmp-connection__sub");
  const identity = append(el("span", undefined, "cmp-connection__identity"), el("strong", name, "cmp-connection__name"), subtitle);
  listing.append(chip, identity);
  const status = el("span", undefined, "cmp-connection__status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("aria-atomic", "true");
  const actions = el("div", undefined, "cmp-connection__actions");
  element.append(listing, status, actions);
  let lastStatus = "", lastActions = "";
  return {
    element,
    setStatus(label: string, style: "busy" | "success" | "normal", visuallyHidden: boolean) {
      if (lastStatus === label) return;
      lastStatus = label;
      element.setAttribute("aria-busy", String(style === "busy"));
      status.classList.toggle("cmp-connection__sr-only", visuallyHidden);
      // Compact rows reserve the right side for a confirmed receipt; waiting/errors
      // use the subtitle so their longer text and reopen/cancel actions can wrap.
      if (!visuallyHidden && style !== "success") {
        subtitle.hidden = true;
        identity.append(status);
      } else {
        subtitle.hidden = false;
        element.insertBefore(status, actions);
      }
      status.replaceChildren();
      if (style === "success") status.append(icon("check", 15));
      if (style === "busy") {
        const spinner = el("span", undefined, "cmp-connection__spinner");
        spinner.setAttribute("aria-hidden", "true");
        status.append(spinner);
      }
      status.append(el("span", label));
    },
    setActions(buttons: HTMLButtonElement[]) {
      // A status poll must not replace a focused button with an identical one.
      const signature = buttons.map(b => b.textContent + ":" + b.disabled).join("|");
      if (lastActions === signature) return;
      lastActions = signature;
      actions.replaceChildren(...buttons);
    },
  };
}

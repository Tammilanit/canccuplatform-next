import { Html, attrs, html, raw, type Slot } from "./html.js";
import { eventTokens, themeStyle, type ProfileLike } from "./theme.js";

export interface ButtonOptions {
  label: string;
  type?: "submit" | "button" | "reset";
  variant?: "primary" | "secondary" | "danger";
  name?: string;
  value?: string;
  disabled?: boolean;
}

/** A button; `type` defaults to `submit`, `variant` to `primary`. */
export function button(o: ButtonOptions): Html {
  const variant = o.variant ?? "primary";
  return html`<button${attrs({
    class: `lanstage-button lanstage-button--${variant}`,
    type: o.type ?? "submit",
    name: o.name,
    value: o.value,
    disabled: o.disabled,
  })}>${o.label}</button>`;
}

export interface FieldOption {
  value: string;
  label: string;
  /** Never offered, but a script may still set the select to it, so a value it holds is kept. */
  hidden?: boolean;
}

export interface FieldOptions {
  name: string;
  label: string;
  type?: "text" | "number" | "password" | "checkbox" | "select" | "url";
  value?: string | number | boolean;
  hint?: string;
  error?: string;
  required?: boolean;
  /** The browser's own check of a typed value (an input's `pattern`), before the form is sent. */
  pattern?: string;
  /** Choices for `type: "select"`. */
  options?: readonly FieldOption[];
}

/** A labelled form field with an optional hint and error (settings value types: text, number, bool, choice). */
export function field(o: FieldOptions): Html {
  const type = o.type ?? (o.options ? "select" : "text");
  const id = `lanstage-field-${o.name}`;
  const describedBy = o.error ? `${id}-error` : o.hint ? `${id}-hint` : undefined;
  const common = {
    id,
    name: o.name,
    required: o.required,
    "aria-invalid": o.error ? "true" : undefined,
    "aria-describedby": describedBy,
  };
  let control: Html;
  if (type === "select") {
    const options = (o.options ?? []).map(
      (opt) =>
        // A hidden option alone is still listed and picked by iOS Safari's picker; disabled is not.
        html`<option${attrs({ value: opt.value, selected: String(o.value) === opt.value, hidden: opt.hidden, disabled: opt.hidden })}>${opt.label}</option>`,
    );
    control = html`<select${attrs({ class: "lanstage-input", ...common })}>${options}</select>`;
  } else if (type === "checkbox") {
    control = html`<input${attrs({ class: "lanstage-check", type, value: "true", checked: o.value === true, ...common })}>`;
  } else {
    const value = o.value === undefined || typeof o.value === "boolean" ? undefined : o.value;
    control = html`<input${attrs({ class: "lanstage-input", type, value, pattern: o.pattern, ...common })}>`;
  }
  const label = html`<label${attrs({ class: "lanstage-field__label", for: id })}>${o.label}</label>`;
  const help: Slot = o.error
    ? html`<p${attrs({ class: "lanstage-field__error", id: `${id}-error` })}>${o.error}</p>`
    : o.hint
      ? html`<p${attrs({ class: "lanstage-field__hint", id: `${id}-hint` })}>${o.hint}</p>`
      : undefined;
  const body = type === "checkbox" ? html`${control} ${label}` : html`${label}${control}`;
  const cls = type === "checkbox" ? "lanstage-field lanstage-field--check" : "lanstage-field";
  return html`<div${attrs({ class: cls })}>${body}${help}</div>`;
}

export interface CardOptions {
  title?: string;
  body: Slot;
}

/** A card: a bordered section with an optional heading. */
export function card(o: CardOptions): Html {
  const title = o.title === undefined ? "" : html`<h2 class="lanstage-card__title">${o.title}</h2>`;
  return html`<section class="lanstage-card">${title}${o.body}</section>`;
}

/** Which kind of page this is; a theme targets `lanstage-surface--<surface>` (contracts/theming.md). */
export type Surface = "screen" | "hub" | "info" | "admin";

export interface PageOptions {
  title: string;
  body: Slot;
  /** The event profile; its theme overrides the ui.css defaults. */
  profile?: ProfileLike;
  /** URL of the main logo (`logos.main`), resolved by the module. */
  logoUrl?: string;
  /** Where the module serves ui.css. */
  cssHref?: string;
  /** Defaults to `admin`: the surface themes restyle least, so a forgotten option fails safe. */
  surface?: Surface;
  /** The response's CSP nonce for the theme `<style>`; required once the module sends the nonce CSP. */
  nonce?: string;
  /** In place of the title header: the hub's menu (hubBar), as a hub page draws it. */
  header?: Html;
}

/** A full HTML document: ui.css, the profile theme, a header with the logo, and main. */
export function page(o: PageOptions): Html {
  const style = raw(themeStyle(o.profile, o.nonce));
  const logo =
    o.logoUrl === undefined
      ? ""
      : html`<img${attrs({ class: "lanstage-header__logo", src: o.logoUrl, alt: "" })}>`;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title}</title>
<link${attrs({ rel: "stylesheet", href: o.cssHref ?? "/ui/ui.css" })}>
${style}${eventTokens(o.surface ?? "admin")}
</head>
<body${attrs({ class: `lanstage-page lanstage-surface lanstage-surface--${o.surface ?? "admin"}` })}>
${o.header ?? html`<header class="lanstage-header">${logo}<span class="lanstage-header__title">${o.title}</span></header>`}
<main class="lanstage-main">${o.body}</main>
</body>
</html>
`;
}

export type HealthStatus = "ok" | "degraded" | "down";

/** A health badge (contracts/admin.md Health status); the text is the status word. */
export function healthBadge(status: HealthStatus): Html {
  return html`<span${attrs({ class: `lanstage-badge lanstage-badge--${status}` })}>${status}</span>`;
}

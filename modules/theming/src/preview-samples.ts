/**
 * The sample content of the Studio's preview surfaces (plan issue-185 D9, issue-784 D2), in stable
 * classes only, so a theme restyles them as it will the real surfaces. Each page also takes the
 * live preview's token values (static/preview-live.js).
 */
import { html, hubBar, shellPage } from "@lanstage/ui";
import type { EventInfo, Html, Surface } from "@lanstage/ui";
import { STUDIO } from "./studio-views.js";

export const LIVE_SCRIPT = html`<script src="${STUDIO}static/preview-live.js"></script>`;

/** What one preview links: the token CSS, the event CSS, the logo and the Discord colour. */
export interface Look {
  tokens: string;
  /** The organiser pages' tokens: the platform colours where the theme fails the contrast rules. */
  adminTokens: string;
  css: string | undefined;
  logo: string | undefined;
  embedColor: string;
}

// Each one its box's shown widget, as the player marks it: the layout guard reads only those (#1408).
const widget = (type: string, title: string, body: Html | string, footer = ""): Html =>
  html`<article class="lanstage-widget lanstage-widget--${type} lanstage-is-active">
    <h2 class="lanstage-widget__title">${title}</h2>
    <div class="lanstage-widget__body">${body}</div>
    ${footer === "" ? "" : html`<footer class="lanstage-widget__footer">${footer}</footer>`}
  </article>`;

const region = (id: string, content: Html): Html =>
  html`<section class="lanstage-region lanstage-region--${id}">${content}</section>`;

/** The sample content of each surface, in stable classes only. */
export const SAMPLES: Record<
  string,
  {
    title: string;
    surface: Surface;
    body: () => Html;
    /** The page's own header, given the event's name and the look's logo (null: none). */
    header?: (event: string, logo: string | null) => Html;
  }
> = {
  screen: {
    title: "Demo Event",
    surface: "screen",
    body: () =>
      html`<div class="lanstage-layout lanstage-layout--preview">
        ${region(
          "hero",
          widget(
            "agenda",
            "Now",
            html`<p class="lanstage-is-active">Dinner</p>
              <p>+15 min</p>`,
            "Next: Demo Game Cup, 21:00 · Stage",
          ),
        )}${region("side", widget("clock", "Time", html`<p>18:42</p>`))}${region(
          "ticker",
          widget("ticker", "Info", html`<p>Pizza orders close at 20:00</p>`),
        )}
      </div>`,
  },
  hub: {
    title: "Demo Event",
    surface: "hub",
    // The hub's one menu, as every attendee page draws it (#1555), so a theme is seen on it.
    // The look's logo, never the live one hubBar draws by default: a draft shows its own.
    header: (event, logo) =>
      hubBar({
        event: { name: event },
        current: "now",
        session: null,
        signIn: "/admin/sign-in",
        logoUrl: logo,
        // Its live count would read the organiser's own news into a draft's preview.
        bellCount: false,
      }),
    // The hub's home as the pack draws it (sheet 1): now, the next things, and the alerts.
    body: () =>
      html`<div class="lanstage-grid">
          <section class="lanstage-card">
            <p class="lanstage-overline">Now</p>
            <h2 class="lanstage-card__title">
              Dinner <span class="lanstage-badge lanstage-badge--late">+15 min</span>
            </h2>
            <p>Café · until 19:15</p>
            <button class="lanstage-button lanstage-button--primary" type="button">
              Order pizza
            </button>
          </section>
          <section class="lanstage-card">
            <h2 class="lanstage-card__title">Tournament final</h2>
            <p class="lanstage-muted">Main hall · 20:00</p>
          </section>
          <section class="lanstage-card">
            <h2 class="lanstage-card__title">Pizza</h2>
            <p class="lanstage-muted">Orders open until 19:55</p>
          </section>
          <section class="lanstage-card">
            <h2 class="lanstage-card__title">Schedule</h2>
            <p class="lanstage-muted">6 more today</p>
          </section>
        </div>
        <button
          class="lanstage-button lanstage-button--primary lanstage-button--block"
          type="button"
        >
          Turn on alerts
        </button>`,
  },
};

/** A whole embed as the bot posts it: Discord's own look, the event's bar colour and logo. */
export function discordCard(look: Look, event: string): Html {
  const logo =
    look.logo === undefined
      ? ""
      : html`<img class="lanstage-preview-discord__logo" src="${look.logo}" alt="" />`;
  // An SVG bar, not a style attribute: the page policy allows no inline styles.
  return html`<div class="lanstage-preview-discord">
    <div class="lanstage-preview-discord__embed">
      <svg
        class="lanstage-preview-discord__bar"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect width="1" height="1" fill="${look.embedColor}" />
      </svg>
      <div class="lanstage-preview-discord__body">
        <p class="lanstage-preview-discord__author">${logo}${event}</p>
        <p class="lanstage-preview-discord__title">Dinner is 15 min late</p>
        <p>Now until 19:15 in the café. The semi-finals start at 19:45.</p>
      </div>
    </div>
  </div>`;
}

/**
 * The organiser pages as they are: the shell with the event's admin tokens, which every organiser
 * page links (UX audit C3: the preview shows what is). After the current tokens the shell links,
 * so the draft's win.
 */
export function organiserPage(
  nonce: string,
  event: EventInfo | undefined,
  look: Look,
  stylesheet: (href: string | undefined) => Html | string,
): Html {
  return shellPage({
    title: "Run of show",
    description: "Everything that happens at the event, in time order.",
    nonce,
    surface: "admin",
    cssHref: `${STUDIO}static/ui.css`,
    head: html`<link rel="stylesheet" href="${STUDIO}static/preview.css" />${stylesheet(
        look.adminTokens,
      )}`,
    event,
    tabs: [
      { href: "#", label: "Day", current: true },
      { href: "#", label: "Templates" },
    ],
    body: html`<section class="lanstage-card">
        <h2 class="lanstage-card__title">Dinner</h2>
        <p class="lanstage-muted">Café · until 19:15</p>
        <p class="lanstage-cluster">
          <button class="lanstage-button lanstage-button--primary" type="button">Save</button>
          <button class="lanstage-button lanstage-button--ghost" type="button">Undo</button>
          <a href="#">A link</a>
        </p>
        <p class="lanstage-cluster">
          <span class="lanstage-badge lanstage-badge--ok">Running</span>
          <span class="lanstage-badge lanstage-badge--degraded">Slow</span>
          <span class="lanstage-badge lanstage-badge--down">Down</span>
        </p>
      </section>
      ${LIVE_SCRIPT}`,
  });
}

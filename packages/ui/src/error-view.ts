/**
 * The error page family (docs/design/mockups.html, sheet 7): a title by case, one sentence in
 * plain words, the next step and a way on. kit-py's `lanstage_kit.ui` writes the same markup.
 */
import { html, type Html, type Slot } from "./html.js";
import { icon, menuFor, signOutForm, type Viewer } from "./shell.js";

export interface PageError {
  status: number;
  code: string;
  /** The module's own words; shown only for a refused change, never for a refusal of access. */
  message: string;
}

export interface ErrorContext {
  session?: Viewer | undefined;
  /** What the page is, in words: "the Theme studio". */
  page?: string;
  event?: string | undefined;
  /** The address to try again (the page's own). */
  retry?: string;
  back?: { href: string; label: string };
}

type Kind = "no_access" | "not_found" | "not_at_venue" | "archived" | "failed" | "refused";

function kindOf(err: PageError): Kind {
  if (err.status >= 500) return "failed";
  if (err.code === "missing_right") return "no_access";
  if (err.code === "admin_access_restricted") return "not_at_venue";
  if (err.code === "event_archived") return "archived";
  if (err.status === 404) return "not_found";
  return "refused";
}

const TITLES: Record<Kind, string> = {
  no_access: "No access",
  not_found: "Not found",
  not_at_venue: "Venue network only",
  archived: "Event archived",
  failed: "Something went wrong",
  refused: "Couldn't do that",
};

/** The title of an error page by its case. */
export const errorTitle = (err: PageError): string => TITLES[kindOf(err)];

/**
 * An error page's view: a title by case, one sentence in plain words, the next step and a way on.
 * Right ids, paths and addresses stay in the server log (UX audit B3).
 */
export function errorView(err: PageError, c: ErrorContext): Html {
  const kind = kindOf(err);
  const home = c.session ? menuFor(c.session.rights)[0]?.items[0] : undefined;
  const health = c.session
    ? menuFor(c.session.rights)
        .flatMap((g) => g.items)
        .find((i) => i.id === "health")
    : undefined;
  const link = (href: string, label: string, variant: string, ico = ""): Html =>
    html`<a class="lanstage-button lanstage-button--${variant}" href="${href}">${ico ? icon(ico) : ""}${label}</a>`;
  const back = c.back ? link(c.back.href, c.back.label, "secondary") : "";
  // No retry after a form post (a link would GET it): the way back instead.
  const retry = c.retry ? link(c.retry, "Try again", "primary", "refresh") : back;
  const event = c.event ?? "this event";
  const views: Record<Kind, [string, Slot, Slot, Slot]> = {
    no_access: [
      "lock",
      `Your role in ${event} doesn't include ${c.page ?? "this page"}.`,
      "If you need it, ask an event owner to add it to your role.",
      [
        home ? link(home.href, `Go to ${home.label}`, "primary") : "",
        signOutForm("Sign in as someone else", "lanstage-button lanstage-button--ghost"),
      ],
    ],
    not_found: [
      "compass",
      "There's nothing at this address. It may have been removed, or the link is cut short.",
      "",
      home ? link(home.href, `Open ${home.label}`, "primary") : back,
    ],
    not_at_venue: [
      "pin",
      "This event's organiser pages open only from the venue's network.",
      "Ask an organiser if you need in.",
      retry,
    ],
    archived: [
      "archive",
      `${c.event ?? "The event"} has ended. Everything can still be read; nothing can be changed.`,
      "",
      back,
    ],
    failed: [
      "alert",
      "The page didn't load. It's on our side, not yours.",
      health
        ? "Try again in a moment. If it stays, Health shows which part is down."
        : "Try again in a moment. If it stays, tell an organiser.",
      [retry, health ? link(health.href, "Open Health", "secondary") : ""],
    ],
    refused: ["alert", err.message, "", back],
  };
  const [ico, text, next, actions] = views[kind];
  return html`<div class="lanstage-error"><span class="lanstage-error__icon">${icon(ico)}</span><h1 class="lanstage-error__title">${TITLES[kind]}</h1><p class="lanstage-error__text">${text}</p>${next ? html`<p class="lanstage-error__next">${next}</p>` : ""}<div class="lanstage-cluster">${actions}</div></div>`;
}

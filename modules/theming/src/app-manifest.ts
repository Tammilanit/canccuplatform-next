/**
 * `GET /theming/manifest.webmanifest` (contracts/theming.md, The phone hub; #1559): the event's
 * web app as a phone or a PC installs it from the hub's pages, which link it. Its scope is the
 * whole hostname, so every module's page stays inside the app (D3 A of the App track's plan), and
 * it opens on Now at `/` (D21 A). Under the icon stands the event's own name (L5 A, L11 B).
 */
import type { FastifyInstance } from "fastify";
import type { Db } from "./db.js";
import type { LogoDeps } from "./logo.js";
import { visibleName } from "./logo.js";
import type { ProfileSource } from "./profile.js";
import { currentTheme } from "./theme.js";
import type { ResolvedTheme } from "./theme.js";
import { notFound } from "./http.js";

/** About what a home screen shows under an icon before it cuts the name itself (L5 A). */
const SHORT = 12;

// By what a reader sees as one character, so a joined emoji or an accent is never cut in two.
const graphemes = (s: string): string[] =>
  Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s), (g) => g.segment); // prettier-ignore

/** The event's name for the icon: whole while it fits, else its first words, else cut. */
export function shortName(name: string): string {
  const whole = name.trim().replace(/\s+/g, " ");
  if (graphemes(whole).length <= SHORT) return whole;
  let words = "";
  for (const word of whole.split(" ")) {
    const next = words === "" ? word : `${words} ${word}`;
    if (graphemes(next).length > SHORT) break;
    words = next;
  }
  return words !== ""
    ? words
    : `${graphemes(whole)
        .slice(0, SHORT - 1)
        .join("")}…`;
}

/** The manifest for the event's name and current theme. */
export function appManifest(eventName: string, theme: ResolvedTheme): Record<string, unknown> {
  const name = eventName.trim() || "Event";
  const icons = theme.icon_urls
    ? [
        { src: theme.icon_urls["192"], sizes: "192x192", type: "image/png", purpose: "any" },
        { src: theme.icon_urls["512"], sizes: "512x512", type: "image/png", purpose: "any" },
        {
          src: theme.icon_urls.maskable_512,
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ]
    : // The initials (or the logo) at one stable address: an SVG of any size makes the app
      // installable until the theme has drawn its set.
      [{ src: "/theming/logo", sizes: "any", type: "image/svg+xml" }];
  return {
    id: "/",
    name,
    short_name: shortName(name),
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: theme.tokens.colors.surface,
    background_color: theme.tokens.colors.background,
    icons,
  };
}

export interface AppManifestDeps {
  db: Db;
  profile: ProfileSource;
  tenants?: LogoDeps["tenants"] | undefined;
}

export function appManifestRoutes(app: FastifyInstance, deps: AppManifestDeps): void {
  app.get("/theming/manifest.webmanifest", async (request, reply) => {
    const draft = request.tenant?.status === "draft";
    // A draft event shows guests nothing (contracts/tenants.md, Lifecycle): as on the logo,
    // tenants alone decides who learns its name, and the answer is then that session's.
    const named = await visibleName(deps, request);
    if (named === null) throw notFound();
    const theme = await currentTheme(deps.db, deps.profile);
    return reply
      .header("content-type", "application/manifest+json; charset=utf-8")
      .header("cache-control", draft ? "private, no-cache" : "no-cache")
      .header("x-content-type-options", "nosniff")
      .send(JSON.stringify(appManifest(named.name, theme)));
  });
}

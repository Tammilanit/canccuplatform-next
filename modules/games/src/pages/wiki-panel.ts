/**
 * The Wiki panel (#1266, the plan's "Wiki (new)"): the wiki's main page, one example game page with
 * its game, and the pattern the module finds in it, or the advanced field when it finds none. Read
 * under the settings rights (the games' crew included, #746), saved with `admin.settings.write` or
 * `games.settings.write` through `PUT /api/games/wiki`.
 */
import type { FastifyInstance } from "fastify";
import { attrs, html, notice } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { AppDeps } from "../http.js";
import type { Game } from "../model.js";
import { PREFIX, back, formText, missingRight, pageCtx, viaApi } from "./crew-kit.js";

export interface WikiOut {
  main_url: string | null;
  example_url: string | null;
  example_game_id: string | null;
  pattern: string | null;
  pattern_typed: boolean;
  lan: boolean;
  lan_approved: boolean;
  revision: number;
}

const bare = (u: string | null): string => (u ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");

function state(s: WikiOut): Html {
  const lan = s.lan
    ? html`<p class="gms-lan" role="status">
        ${s.lan_approved ? "Your wiki is on the event's LAN: approved, pages are checked" : "Your wiki is on the event's LAN: pages aren't checked"}
      </p>`
    : "";
  if (s.main_url === null && s.pattern === null)
    return html`<p class="lanstage-muted">
        No wiki yet: games show no wiki link until you set one.
      </p>
      ${lan}`;
  if (s.pattern === null)
    return html`<p class="lanstage-muted">No pattern: every game links to the wiki's main page.</p>
      ${lan}`;
  return html`<div class="lanstage-field gms-pattern">
      <span class="lanstage-field__label" id="gms-found-label"
        >${s.pattern_typed ? "Pattern typed" : "Pattern found"}</span
      ><output class="gms-found" aria-labelledby="gms-found-label">${bare(s.pattern)}</output>
    </div>
    ${lan}`;
}

const urlField = (name: string, label: string, value: string | null, hint: string): Html =>
  html`<div class="lanstage-field">
    <label class="lanstage-field__label" for="gms-${name}">${label}</label
    ><input
      class="lanstage-input"
      id="gms-${name}"
      name="${name}"
      type="url"
      value="${value ?? ""}"
      placeholder="https://"
    />
    <p class="lanstage-field__hint">${hint}</p>
  </div>`;

/** `games` are those offered as the example's game: the event's own, in the page's order. */
export function wikiCard(s: WikiOut, games: Game[], write: boolean, advanced: boolean): Html {
  const head = html`<h2 class="lanstage-card__title" id="gms-wiki-title">Wiki</h2>
    <p class="lanstage-card__desc">
      Each game links to its page in your wiki. Paste any one game's page and the platform finds the
      pattern.
    </p>`;
  if (!write) {
    return html`<section
      class="lanstage-card gms-panel gms-wiki"
      id="gms-wiki"
      aria-labelledby="gms-wiki-title"
    >
      ${head}
      <dl class="lanstage-dl">
        <dt>Wiki main page</dt>
        <dd>${bare(s.main_url) || "None"}</dd>
        <dt>Example game page</dt>
        <dd>${bare(s.example_url) || "None"}</dd>
      </dl>
      ${state(s)}
    </section>`;
  }
  const options = games.map(
    (g) =>
      html`<option${attrs({ value: g.id, selected: g.id === s.example_game_id })}>${g.name}</option>`,
  );
  return html`<section class="lanstage-card gms-panel gms-wiki" id="gms-wiki" aria-labelledby="gms-wiki-title">${head}
    <form method="post" action="${PREFIX}crew/wiki" class="gms-wiki__form">
      <input type="hidden" name="revision" value="${s.revision}" />
      <div class="gms-wiki__cols">
        <div>${urlField("main_url", "Wiki main page", s.main_url, "The wiki's front page: where a game without its own page links.")}
          ${urlField("example_url", "Example game page", s.example_url, "Any one game's page in the wiki.")}</div>
        <div><div class="lanstage-field"><label class="lanstage-field__label" for="gms-example-game">Which game is it?</label>
          <select class="lanstage-input" id="gms-example-game" name="example_game_id"><option value="">Pick the game</option>${options}</select></div>
          ${state(s)}
          <details${attrs({ class: "gms-advanced", open: advanced || s.pattern_typed })}><summary>Type it yourself (advanced)</summary>
            <div class="lanstage-field"><label class="lanstage-field__label" for="gms-pattern">Pattern</label>
              <input class="lanstage-input" id="gms-pattern" name="pattern" type="text" value="${s.pattern_typed ? (s.pattern ?? "") : ""}" placeholder="https://wiki.example.org/wiki/{Game_Name}" />
              <p class="lanstage-field__hint">The address of any game's page with {Game_Name} where its name goes.</p></div>
          </details></div>
      </div>
      <div class="lanstage-cluster"><button class="lanstage-button lanstage-button--primary" type="submit">Save the wiki</button></div>
    </form>
  </section>`;
}

/** The setting, or "unread" while it cannot be read (the panel then says so, `wikiUnread`). */
export async function readWiki(
  app: FastifyInstance,
  request: Parameters<typeof viaApi>[1],
): Promise<WikiOut | "unread"> {
  const a = await viaApi(app, request, "GET", "/api/games/wiki");
  return a.status < 400 ? (a.body as unknown as WikiOut) : "unread";
}

/** The panel while the setting cannot be read: the games keep the links they have. */
export const wikiUnread = (): Html =>
  html`<section class="lanstage-card gms-panel gms-wiki" id="gms-wiki" aria-labelledby="gms-wiki-title">
    <h2 class="lanstage-card__title" id="gms-wiki-title">Wiki</h2>
    ${notice({ kind: "down", title: "The wiki setting can't be read right now", text: "Try again in a minute. Games keep the wiki links they have." })}
  </section>`; // prettier-ignore

export function wikiRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.post("/crew/wiki", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.settingsWrite) throw missingRight();
    const orNull = (name: string) => formText(request, name) || null;
    const example = orNull("example_url");
    const pattern = orNull("pattern");
    const a = await viaApi(app, request, "PUT", "/api/games/wiki", {
      revision: Number(formText(request, "revision")),
      main_url: orNull("main_url"),
      example_url: example,
      // The example's game goes with its page and with nothing else.
      example_game_id: example === null ? null : orNull("example_game_id"),
      ...(pattern === null ? {} : { pattern }),
    });
    const advanced = (a.body.error as { code?: string } | undefined)?.code === "pattern_not_found";
    return back(reply, advanced ? "crew?advanced=1" : "crew", a, "The wiki is saved.");
  });
}

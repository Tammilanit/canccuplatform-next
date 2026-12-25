/**
 * The organiser's Games page (#1266) under /games/crew, in a scope of its own inside the hub
 * pages': a refusal is an organiser page, not the hub's, and its forms are read here.
 */
import type { FastifyInstance } from "fastify";
import { notFound } from "../errors.js";
import { checkOn } from "../http.js";
import type { AppDeps } from "../http.js";
import { crewPages } from "./crew.js";
import { gamePages } from "./game.js";
import { hotPages } from "./hot.js";
import { pageErrors } from "./crew-kit.js";
import { wikiRoutes } from "./wiki-panel.js";

/**
 * A plain form's fields; a repeated field becomes a list. It replaces the app's parser, which keeps
 * one value per field and takes only the hub's small forms.
 */
function formBody(scope: FastifyInstance): void {
  scope.removeContentTypeParser("application/x-www-form-urlencoded");
  scope.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 65_536 },
    (_request, body, done) => {
      const form: Record<string, string | string[]> = {};
      for (const [k, v] of new URLSearchParams(body as string)) {
        const had = form[k];
        form[k] = had === undefined ? v : [...(Array.isArray(had) ? had : [had]), v];
      }
      done(null, form);
    },
  );
}

export function crewRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((pages, _opts, done) => {
    pageErrors(pages, deps);
    formBody(pages);
    // The API's own routes answer the page's actions through `inject`, as the person.
    crewPages(pages, deps);
    wikiRoutes(pages, deps);
    gamePages(pages, deps);
    hotPages(pages, deps);
    // An unknown address is the organiser's not-found page, not the kit's JSON (#1590); the
    // router tries every named route first, so this takes only what none of them matched.
    pages.all("/crew/*", (request) => {
      checkOn(request);
      throw notFound("page");
    });
    done();
  });
}

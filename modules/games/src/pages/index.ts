/** The Games page (#1266), in its own scope: a refusal is a page, not JSON, and forms are read here. */
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../http.js";
import { crewPages } from "./crew.js";
import { gamePages } from "./game.js";
import { hotPages } from "./hot.js";
import { pageErrors, staticRoutes } from "./kit.js";
import { wikiRoutes } from "./wiki-panel.js";

/** A plain form's fields; a repeated field becomes a list. */
function formBody(scope: FastifyInstance): void {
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

export function pageRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((pages, _opts, done) => {
    pageErrors(pages, deps);
    formBody(pages);
    staticRoutes(pages);
    // The API's own routes answer the page's actions through `inject`, as the person.
    crewPages(pages, deps);
    wikiRoutes(pages, deps);
    gamePages(pages, deps);
    hotPages(pages, deps);
    done();
  });
}

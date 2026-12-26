/** The tournament's pages, in their own scope: a page's refusal is a page, not JSON. */
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../http.js";
import { crewPages } from "./crew.js";
import { footagePages } from "./footage.js";
import { hubPages } from "./hub.js";
import { staticRoutes } from "./kit.js";
import { pageErrors } from "./page-errors.js";
import { readerPages } from "./reader-views.js";
import { sampleShotPages } from "./sample-shot.js";
import { scoringPages } from "./scoring.js";
import { setupPages } from "./setup.js";
import { standingsPages } from "./standings.js";

export function pageRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((pages, _opts, done) => {
    pageErrors(pages, deps);
    staticRoutes(pages);
    hubPages(pages, deps);
    crewPages(pages, deps);
    setupPages(pages, deps);
    standingsPages(pages, deps);
    scoringPages(pages, deps);
    readerPages(pages, deps);
    sampleShotPages(pages, deps);
    footagePages(pages, deps);
    done();
  });
}

/** The standings as a CSV file for the crew (mockup 08's Export). */
import type { FastifyInstance } from "fastify";
import { KitError } from "@lanstage/kit";
import type { AppDeps } from "../http.js";
import type { StandingRow } from "../points.js";
import { chosen } from "./crew.js";
import { crewCtx, must, viaApi } from "./kit.js";

type P = { Querystring: { t?: string } };

const csvCell = (v: string | number): string => {
  // A cell that starts with = + - @ would be a formula in a spreadsheet: a name is text.
  const text = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function standingsCsv(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>("/crew/standings.csv", async (request, reply) => {
    await crewCtx(deps, request);
    const { t } = await chosen(deps, request);
    if (t === undefined)
      throw new KitError("No tournament yet.", { status: 404, code: "not_found" });
    const rows = must(
      await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/standings`),
    ).standings as StandingRow[];
    const csv = [
      ["Place", "Player", "Points", "Sessions", "Wins"].join(","),
      ...rows.map((r) =>
        [r.rank, r.person.name, r.points, r.played, r.firsts].map(csvCell).join(","),
      ),
    ].join("\r\n");
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="standings.csv"')
      .header("cache-control", "no-store")
      .send(`${csv}\r\n`);
  });
}

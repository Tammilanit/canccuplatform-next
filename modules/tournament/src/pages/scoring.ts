/**
 * The scoring page's routes (contracts/tournament.md, Scoring): the page reads the scoring API as
 * the person, and each form is one operation sent on to that API (kit.ts's viaApi), so a tap has
 * the API's rights and rules and nothing of its own. A tap changes only its part of the sheet; the
 * page then shows the sheet again with its preview.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError } from "@lanstage/kit";
import { html } from "@lanstage/ui";
import type { AppDeps } from "../http.js";
import type { Decisions } from "../scoring-sheet.js";
import { readNotSent } from "../screen-register.js";
import { back, crewCtx, crewPage, formText, isLead, must, PREFIX, sending, viaApi } from "./kit.js";
import type { ApiAnswer } from "./kit.js";
import { singleMatchId } from "../views.js";
import { matchResults, publishedBody } from "./scoring-published.js";
import type { ResultJson, VersionJson } from "./scoring-published.js";
import { notSentNotice } from "./scoring-parts.js";
import { scoringBody } from "./scoring-views.js";
import type { FullSheet } from "./scoring-views.js";

type P = { Params: { session: string; match: string } };

const DONE: Record<string, string> = {
  ready: "Scored: the reveal is on the hall screen.",
  correct: "Corrected. The reason is shown with the result.",
  read: "Read. Check what it found.",
  decide: "Done.",
};

/** An image form's file, sent on to the API as its body, with the form's key. */
export async function sendImage(
  app: FastifyInstance,
  request: FastifyRequest,
  url: string,
  noFile = "Choose a picture first.",
): Promise<ApiAnswer> {
  let key = "";
  let file: { bytes: Buffer; type: string } | null = null;
  for await (const part of request.parts()) {
    if (part.type === "file") file = { bytes: await part.toBuffer(), type: part.mimetype };
    else if (part.fieldname === "idempotency_key") key = String(part.value);
  }
  if (file === null) throw new KitError(noFile, { status: 400, code: "no_file" });
  const res = await app.inject({
    method: "POST",
    url,
    headers: {
      host: request.headers.host ?? "",
      cookie: request.headers.cookie ?? "",
      "content-type": file.type,
      "idempotency-key": key,
      ...(request.headers["x-forwarded-for"] === undefined
        ? {}
        : { "x-forwarded-for": request.headers["x-forwarded-for"] }),
    },
    payload: file.bytes,
  });
  const body =
    res.headers["content-type"]?.toString().startsWith("application/json") === true
      ? (JSON.parse(res.body) as Record<string, unknown>)
      : {};
  return { status: res.statusCode, body };
}

/** The API call a form's operation makes, from the sheet as it is now. */
function change(f: (k: string) => string | null, sheet: FullSheet & { decisions: Decisions }) {
  const d = sheet.decisions;
  const key = f("key") ?? "";
  switch (f("op")) {
    case "tap": {
      const side = f("side") ?? "";
      return {
        placed: d.placed.includes(side) ? d.placed.filter((x) => x !== side) : [...d.placed, side],
      };
    }
    case "clear":
      return { placed: [] };
    case "game": {
      const side = f("side") ?? "";
      const other = sheet.match.sides.find((s) => s.side_id !== side)?.side_id ?? "";
      return { games: [...d.games, [side, other]] };
    }
    case "round":
      // The order as the page shows it: the crew's taps, else the read's (#1253).
      return { games: [...d.games, sheet.order], placed: [] };
    case "ungame":
      return { games: d.games.slice(0, -1) };
    case "row": {
      const status = f("status");
      const side = f("side");
      return {
        rows: {
          [key]: status === null ? {} : { status, ...(side === null ? {} : { side_id: side }) },
        },
      };
    }
    case "confirm": {
      const name = f("name");
      const user = f("user");
      return {
        rows: { [key]: { status: "played" } },
        ...(name === null || user === null ? {} : { links: { [name]: user } }),
      };
    }
    case "link":
      return { links: { [f("name") ?? ""]: f("user") } };
    case "award": {
      const typeId = f("award");
      const type =
        sheet.award_types.find((t) => t.id === typeId) ??
        (typeId === "mvp" ? sheet.award_types.find((t) => /mvp/i.test(t.name)) : undefined);
      const points = f("points");
      const name = type?.name ?? f("name") ?? "";
      return {
        awards: [
          ...d.awards,
          {
            key,
            award_id: type?.id ?? null,
            name,
            // An award's own points prefill; MVP without an award type of its name is +1 (D28).
            points: points !== null ? Number(points) : (type?.points ?? (typeId === "mvp" ? 1 : 0)),
            reason: f("reason") ?? "",
          },
        ],
      };
    }
    case "unaward":
      return { awards: d.awards.slice(0, -1) };
    case "lead":
      return { lead_screen: f("screen") };
    default:
      throw new KitError("That is not a button of this page.", {
        status: 400,
        code: "invalid_request",
      });
  }
}

export function scoringPages(app: FastifyInstance, deps: AppDeps): void {
  const api = (r: FastifyRequest<P>) =>
    `/api/tournament/sessions/${encodeURIComponent(r.params.session)}/matches/${encodeURIComponent(r.params.match)}`;
  const page = (r: FastifyRequest<P>) =>
    `crew/sessions/${r.params.session}/score/${r.params.match}`;

  app.get<P>("/crew/sessions/:session/score/:match", async (request, reply) => {
    const c = await crewCtx(deps, request);
    const sheet = must(
      await viaApi(app, request, "GET", `${api(request)}/scoring`),
    ) as unknown as FullSheet & {
      session: { id: string; name: string };
      decisions: Decisions;
      match: { runner?: unknown };
    };
    // After the API's GET, which took the viewer's own screens again first.
    const notSent = await readNotSent(deps, c.session.userId, request.method);
    const notice = notSentNotice(notSent.list, c.zone);
    const sides = sheet.match.sides.map((s) => s.name);
    const title =
      sides.length === 2 ? `Score · ${sides.join(" vs ")}` : `Score · ${sheet.session.name}`;
    const crumb = {
      href: `${PREFIX}crew/sessions/${request.params.session}`,
      label: sheet.session.name,
    };
    const description = `${sheet.session.name} · round ${String(sheet.match.round)}${sheet.match.kind === "series" ? ` · best of ${String(sheet.match.best_of)}` : ""}`;
    if (sheet.published) {
      const s = must(
        await viaApi(app, request, "GET", `/api/tournament/sessions/${request.params.session}`),
      );
      const versions = must(
        await viaApi(
          app,
          request,
          "GET",
          `/api/tournament/sessions/${request.params.session}/results/versions`,
        ),
      ).versions as VersionJson[];
      const results = (s.results ?? []) as ResultJson[];
      // A bracket match's page: the session's results wait for the bracket's end (#1253).
      const bracketRuns =
        sheet.match.id !== singleMatchId(request.params.session) && results.length === 0;
      await notSent.told();
      return crewPage(request, reply, deps, c, {
        title,
        wide: true,
        crumb,
        description,
        body: html`${notice}${publishedBody(
          page(request),
          bracketRuns ? matchResults(sheet) : results,
          versions,
          {
            lead: isLead(c),
            sessionName: sheet.session.name,
            correcting: (request.query as { correct?: string }).correct === "1",
            bracketRuns,
          },
        )}`,
      });
    }
    await notSent.told();
    return crewPage(request, reply, deps, c, {
      title,
      wide: true,
      crumb,
      description,
      actions:
        sheet.open === 0
          ? html`<span class="trn-sc__need trn-sc__need--none">Every row is settled</span>`
          : html`<span class="trn-sc__need"
              ><b>${String(sheet.open)}</b> ${sheet.open === 1 ? "row needs" : "rows need"} you
              before Score ready</span
            >`,
      body: html`${notice}${scoringBody(page(request), sheet, c.zone)}`,
    });
  });

  app.post<P>("/crew/sessions/:session/score/:match/screen", async (request, reply) => {
    await crewCtx(deps, request);
    const a = await sendImage(app, request, `${api(request)}/score-screens?as=crew`);
    const done = sending(a)
      ? "Sending… it counts once matches has it."
      : "The score screen is in. Read it, or score by hand.";
    return back(reply, page(request), a, done);
  });

  app.post<P>("/crew/sessions/:session/score/:match", async (request, reply) => {
    await crewCtx(deps, request);
    const f = (k: string) => formText(request, k);
    const which = f("op") ?? "";
    let a: ApiAnswer;
    if (which === "ready")
      a = await viaApi(app, request, "POST", `${api(request)}/scoring/ready`, {});
    else if (which === "read")
      a = await viaApi(
        app,
        request,
        "POST",
        `/api/tournament/score-screens/${encodeURIComponent(f("screen") ?? "")}/read`,
        {},
      );
    else if (which === "decide")
      a = await viaApi(
        app,
        request,
        "POST",
        `/api/tournament/score-screens/${encodeURIComponent(f("screen") ?? "")}/decide`,
        // As sent: the API refuses a missing or unknown decision, and the page shows why.
        { decision: f("decision") ?? undefined },
      );
    else if (which === "correct") {
      const rank = f("rank");
      a = await viaApi(
        app,
        request,
        "POST",
        `/api/tournament/sessions/${request.params.session}/corrections`,
        {
          reason: f("reason") ?? "",
          players: [
            {
              user_id: f("user") ?? "",
              ...(rank === "no_show"
                ? { no_show: true }
                : { no_show: false, rank: rank === null ? null : Number(rank) }),
            },
          ],
        },
      );
    } else {
      const sheet = must(
        await viaApi(app, request, "GET", `${api(request)}/scoring`),
      ) as unknown as FullSheet & {
        decisions: Decisions;
      };
      a = await viaApi(app, request, "PUT", `${api(request)}/scoring`, change(f, sheet));
    }
    return back(reply, page(request), a, DONE[which]);
  });
}

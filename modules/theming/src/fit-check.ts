/**
 * The fit check of an imported package (#1592; contracts/theming.md, The theme package). Own CSS
 * and templates come only in packages, so a package is checked before it can be used: the Theme
 * studio draws the draft at the layout guard's sizes (static/studio-fit.js) and stores what the
 * guard's `cut` and `clipped` checks found with `PUT /api/theming/draft/fit`. Theming has no
 * browser of its own, so it keeps the studio's answer for the draft version it was given. Publish
 * waits for a clean check, which then holds until the next import; a failed check is done again
 * after any change to the draft.
 */
import type { FastifyInstance } from "fastify";
import { KitError } from "@lanstage/kit";
import { Ajv2020 } from "ajv/dist/2020.js";
import { isObject, list } from "./checks.js";
import type { Manifest } from "./checks.js";
import type { DraftDeps } from "./draft-routes.js";
import { draftBody, loadDraft, lockDraft } from "./drafts.js";
import type { DraftRow } from "./drafts.js";
import { WRITE, assertWritable, invalidRequest, needs } from "./http.js";

export interface FitProblem {
  check: "cut" | "clipped";
  /** The screen size it was drawn at, as `1920 × 1080`. */
  size: string;
  /** The box as a person reads it (the guard's `name`). */
  box: string;
  detail: string;
}

/** As stored: the version checked (null: none yet) and what the check found there. */
export interface FitRecord {
  version: number | null;
  problems: FitProblem[];
}

export interface FitState {
  state: "pending" | "passed" | "failed";
  problems: FitProblem[];
}

const conflict = (code: string, message: string): KitError =>
  new KitError(message, { status: 409, code });

/** The check an import asks for: none done yet. */
export const PENDING: FitRecord = { version: null, problems: [] };

/** The draft's check as the Draft answers it: null when the draft needs none. */
export function fitState(row: Pick<DraftRow, "draft_version" | "fit_check">): FitState | null {
  const fit = row.fit_check;
  if (fit === null || fit === undefined) return null;
  if (fit.version === null) return { state: "pending", problems: [] };
  // A clean check holds until the next import: the studio's own guard warns about later edits.
  if (fit.problems.length === 0) return { state: "passed", problems: [] };
  // A failed one is done again after any change, which may have put it right (Remove it, a font).
  if (fit.version !== row.draft_version) return { state: "pending", problems: [] };
  return { state: "failed", problems: fit.problems };
}

/** Whether a manifest draws with code of its own: CSS files or templates. */
export function ownCode(manifest: Manifest): boolean {
  const templates = isObject(manifest.templates) ? Object.keys(manifest.templates) : [];
  return list(manifest.css).length > 0 || templates.length > 0;
}

/** One line per problem: the box, the size, then what the guard saw. */
export const fitLine = (p: FitProblem): string => `${p.box} at ${p.size}: ${p.detail}`;

/** 409 unless the draft needs no check or its version's check found nothing. */
export function assertFits(row: DraftRow): void {
  const fit = fitState(row);
  if (fit === null || fit.state === "passed") return;
  if (fit.state === "pending") {
    throw conflict(
      "fit_check_needed",
      "The imported theme is still being checked for cut text and clipped glows. Keep the Theme studio open until it is done.",
    );
  }
  throw conflict(
    "fit_check_failed",
    `The imported theme cuts text or glows: ${fit.problems.map(fitLine).join("; ")}. Fix it in the package and import it again.`,
  );
}

const text = (max: number) => ({ type: "string", minLength: 1, maxLength: max });
interface FitBody {
  draft_version: number;
  problems: FitProblem[];
}

const fitBodyCheck = new Ajv2020({ allErrors: true }).compile<FitBody>({
  type: "object",
  additionalProperties: false,
  required: ["draft_version", "problems"],
  properties: {
    draft_version: { type: "integer", minimum: 1 },
    problems: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["check", "size", "box", "detail"],
        properties: {
          check: { enum: ["cut", "clipped"] },
          size: { type: "string", pattern: "^[0-9]{3,4} × [0-9]{3,4}$" },
          box: text(80),
          detail: text(200),
        },
      },
    },
  },
});

/**
 * `String.prototype.toWellFormed` (ES2024, past this module's lib): a text the guard cut by UTF-16
 * units can end in half an emoji, which jsonb refuses. With `u`, only a lone surrogate matches.
 */
const wellFormed = (text: string): string => text.replace(/\p{Surrogate}/gu, "\uFFFD");

export function fitRoutes(app: FastifyInstance, deps: DraftDeps): void {
  app.put("/api/theming/draft/fit", { preHandler: needs(deps.rights, WRITE) }, async (request) => {
    assertWritable(request);
    if (!fitBodyCheck(request.body)) {
      const first = fitBodyCheck.errors?.[0];
      throw invalidRequest(`${first?.instancePath || "body"} ${first?.message ?? "is invalid"}`);
    }
    const body = request.body;
    const row = await deps.db.tenant(async (c) => {
      const draft = await lockDraft(c, body.draft_version);
      if (fitState(draft) === null) {
        throw conflict("fit_check_not_needed", "Only an imported theme is checked.");
      }
      const problems = body.problems.map((p) => ({
        ...p,
        box: wellFormed(p.box),
        detail: wellFormed(p.detail),
      }));
      const record: FitRecord = { version: draft.draft_version, problems };
      // Not through editDraft: the check changes no content, so the version stays the one checked.
      await c.query(`UPDATE theming_drafts SET fit_check = $1`, [JSON.stringify(record)]);
      return (await loadDraft(c)) as DraftRow;
    });
    return draftBody(row);
  });
}

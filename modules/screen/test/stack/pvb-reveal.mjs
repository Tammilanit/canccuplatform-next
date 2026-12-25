// The lead's plan-vs-build shots of the reveal's full frames (#1090; s1-redesign png, FINAL.md):
// each frame of the run full bleed over the header and the ticker, as compose places it while the
// run plays (src/compose/tourney.ts), and the recap and the standings between the header and the
// ticker after it. Registered in pvb-shots.mjs; named `pvb-tourney-<frame>`, so a change to a
// tourney file takes them (scripts/demo-stack-shots.mjs). The fit check: no text past its box or
// the stage, only a nick may end in "…" (#1088).
import { keyArt } from "./handed.mjs";
import {
  FOOTAGE_PATH,
  REVEAL_NICKS,
  serveFootage,
  stageStill,
  tallBody,
} from "./handed-tourney.mjs";
import { inZone } from "./handed-tourney-window.mjs";
import * as F from "./reveal-fixtures.mjs";

/** The reveal's claim with `own` as its section: full bleed while `bleed`, else in the zone. */
export function hand(session, own, { bleed = true, footage = false } = {}) {
  const change = (s) => {
    inZone(s.tenant?.time_zone);
    const content = {
      kind: "reveal", look: "reveal", hype: "after", kicker: "Results", title: session.name,
      game_name: session.game.name, session, head_when: null, reveal: own, qr: null,
      card_art: { url: keyArt(), veil: 0.72 },
      // The recap's best clip in its card (tourney-phase.ts); the stack's photo stands in.
      footage: footage ? { kind: "photo", url: FOOTAGE_PATH, muted: true, volume: 0 } : null,
    }; // prettier-ignore
    const claim = {
      override_id: `tournament:${session.id}:reveal`, hidden: false, role: "full", rank: 85,
      template: "tournament", content, steps: null, sound: null, on_end: "resume",
      starts_at: session.starts_at, ends_at: null, expires_at: null,
      // Full bleed: neither kept; after the run both are (src/compose/tourney.ts).
      ...(bleed ? {} : { keep_ticker: true, keep_header: true }),
    }; // prettier-ignore
    const top = Math.max(...s.regions.filter((r) => r.role === "header").map((r) => r.area.row + r.area.rows)); // prettier-ignore
    const foot = Math.min(...s.regions.filter((r) => r.role === "ticker").map((r) => r.area.row));
    const regions = s.regions.map(
      (r) =>
      r.role !== "full" ? r : { ...r, claim, ...(bleed ? {} : { area: { ...r.area, row: top, rows: foot - top } }) }, // prettier-ignore
    );
    return { ...s, regions };
  };
  return footage ? Object.assign(change, { serve: serveFootage }) : change;
}

/** A finished solo final's winner (08s1 as the cup's final), portrait too (#1585, screen-views.mjs). */
export const FINAL_WINNER_VIEW = "pvb-tourney-08s1-reveal-final-winner";

/** Each frame's view: its layout, its hand, what it draws. */
export const PVB_REVEAL = {
  "pvb-tourney-08s1-reveal-winner": ["pulse", hand(F.HEAT_SESSION, F.bleedOwn("winner", F.WINNER_HEAT)), "tr-winner"], // prettier-ignore
  "pvb-tourney-08s2-reveal-places": ["pulse", hand(F.HEAT_SESSION, F.bleedOwn("places", F.PODIUM)), "tr-podium"], // prettier-ignore
  "pvb-tourney-r2-08a-award-single": ["pulse", hand(F.TEAM_SESSION, F.bleedOwn("awards", F.AWARD_ONE)), "tr-award-one"], // prettier-ignore
  "pvb-tourney-r2-08b-awards-two": ["pulse", hand(F.HEAT_SESSION, F.bleedOwn("awards", F.AWARDS_TWO)), "tr-cards"], // prettier-ignore
  "pvb-tourney-r3-08s4-reveal-standings": ["pulse", hand(F.HEAT_SESSION, F.bleedOwn("standings", F.BOARD_HEAT)), "tr-board"], // prettier-ignore
  "pvb-tourney-08t1-reveal-team-winner": ["pulse", hand(F.TEAM_SESSION, F.bleedOwn("winner", F.WINNER_TEAM)), "tr-versus"], // prettier-ignore
  "pvb-tourney-08t1-reveal-duel-winner": ["pulse", hand(F.DUEL_SESSION, F.bleedOwn("winner", F.WINNER_DUEL)), "tr-slam"], // prettier-ignore
  [FINAL_WINNER_VIEW]: ["pulse", hand({ ...F.DUEL_SESSION, is_final: true, name: "Demo Duel 1v1 final" }, F.bleedOwn("winner", F.WINNER_FINAL)), "tr-slam"], // prettier-ignore
  "pvb-tourney-08t3-reveal-team-standings": ["pulse", hand(F.TEAM_SESSION, F.bleedOwn("standings", F.BOARD_TIE)), "tr-board"], // prettier-ignore
  "pvb-tourney-09a-recap": ["dashboard", hand(F.HEAT_SESSION, F.pageOwn("recap", F.RECAP), { bleed: false, footage: true }), "tr-recap"], // prettier-ignore
  "pvb-tourney-r3-09b-standings-16": ["dashboard", hand(F.HEAT_SESSION, F.pageOwn("standings", F.STANDINGS_16), { bleed: false }), "tr-standings"], // prettier-ignore
  "pvb-tourney-09c-standings-40": ["dashboard", hand(F.HEAT_SESSION, F.pageOwn("standings-wide", F.STANDINGS_40), { bleed: false }), "tr-standings"], // prettier-ignore
};

const SCOPE = ".lanstage-region--_full";
/** The frame's own part, drawn and on, waited for before the shot. */
export const PVB_REVEAL_DRAWN = Object.fromEntries(
  Object.entries(PVB_REVEAL).map(([view, [, , part]]) => [view, `${SCOPE} .lanstage-widget__tourney--reveal .lanstage-widget__${part}`]), // prettier-ignore
);

/**
 * No text past its box or under the stage's foot, the phase no taller than its stage, and only
 * nicks may end in "…" (the fit check of #1088 for the reveal's frames).
 */
export async function revealFits(page) {
  if ((await page.$(".lanstage-widget__footage-media")) !== null)
    await page.waitForFunction(() => {
      const img = document.querySelector(".lanstage-widget__footage-media");
      return !(img instanceof HTMLImageElement) || (img.complete && img.naturalWidth > 0);
    });
  await stageStill(page, SCOPE);
  const cut = await page.$$eval(
    `${SCOPE} .lanstage-widget__tourney *`,
    (els, [scope, nicks]) => {
      const stage = document.querySelector(`${scope} .lanstage-widget--tournament`).getBoundingClientRect(); // prettier-ignore
      return els
        .filter((el) => {
          const s = getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden") return false;
          if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== "")) return false; // prettier-ignore
          const r = el.getBoundingClientRect();
          // The winner slam's name steps down to fit whole (name-steps.ts, #1585): no nick's "…".
          const nick = !el.matches(".lanstage-widget__tr-slam [data-whole]") && nicks.some((c) => el.classList.contains(c)); // prettier-ignore
          const wide = el.scrollWidth > el.clientWidth + 1;
          return (!nick && wide) || r.bottom > stage.bottom + 1 || r.right > stage.right + 1;
        })
        .map((el) => `${el.className}: ${el.textContent.trim()}`);
    },
    [SCOPE, REVEAL_NICKS],
  );
  cut.push(...(await tallBody(page, SCOPE, "the frame")));
  if (cut.length > 0) throw new Error(`text cut on the reveal's frame: ${cut.join("; ")}`);
}

export const PVB_REVEAL_CHECKS = Object.fromEntries(Object.keys(PVB_REVEAL).map((view) => [view, revealFits])); // prettier-ignore

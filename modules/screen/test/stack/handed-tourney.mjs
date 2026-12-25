// The tournament on the whole stage (#948; plan-screen-phases.svg, sheets 24 and 27), handed to
// the main zone's Pulse as screens.mjs hands its other views: each phase as the claim
// src/compose/tourney.ts builds of the tournament's screens' read, here with demo names, between
// the header and the ticker as compose places it (`_full`, rows 2 to 11, both kept), over the
// game's art. The claim's content is written out, as the stack runs no TypeScript but types-only
// files; test/compose-tourney.test.ts and test/player-tourney.test.ts hold the same shapes.
import { keyArt } from "./handed.mjs";
import { WINNER_TEAM, bleedOwn } from "./reveal-fixtures.mjs";
import { hhmm, inZone, LIVE_PAGES, windowHead, windowHeadWhen, windowOwn } from "./handed-tourney-window.mjs"; // prettier-ignore

const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const MIN = 60_000;
const names = (...list) => list.map((name) => ({ name }));
const SESSION = {
  id: "ts_demo",
  name: "Demo Arena 5v5",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: inMs(-10 * MIN),
  team_size: 5,
  template: "single_elimination",
  is_final: false,
  tournament: { id: "t_demo", name: "Demo Game Cup" },
};
const FINAL = { ...SESSION, id: "ts_final", name: "The final", is_final: true };
const side = (name, won, score) => ({ name, won, score });
const COLUMNS = [
  { number: 1, label: "Round 1", matches: [
    { label: "Match 1", round: 1, state: "scored", live: false, winner: "Team Alpha", teams: [side("Team Alpha", "won", 13), side("Team Bravo", "lost", 9)] },
    { label: "Match 2", round: 1, state: "scored", live: false, winner: "Team Delta", teams: [side("Team Charlie", "lost", 11), side("Team Delta", "won", 13)] },
  ] },
  { number: 2, label: "Round 2", matches: [
    { label: "Match 3", round: 2, state: "playing", live: true, winner: null, teams: [side("Team Alpha", "open", 1), side("Team Delta", "open", 0)] },
    { label: "Match 4", round: 2, state: "playing", live: true, winner: null, teams: [side("Team Bravo", "open", null), side("Team Charlie", "open", null)] },
  ] },
]; // prettier-ignore
const STANDINGS = [
  { rank: 1, name: "Kestrel", points: 11 },
  { rank: 2, name: "Juno", points: 10 },
  { rank: 3, name: "Nova", points: 9 },
  { rank: 4, name: "Pike", points: 7 },
  { rank: 5, name: "Player Two", points: 6 },
];
// A 3:4 portrait drawn as the player's photo: the page takes data: images (player/src/tree.ts).
const PORTRAIT = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#f6c453"/><stop offset="1" stop-color="#7a3cff"/></linearGradient></defs><rect width="300" height="400" fill="url(#g)"/><circle cx="150" cy="150" r="70" fill="#fff" fill-opacity=".45"/><rect x="60" y="250" width="180" height="150" rx="70" fill="#fff" fill-opacity=".45"/></svg>`,
).toString("base64")}`;
const card = (name, points, badges, place = "1st") => ({
  name,
  initial: name[0],
  // The first three, as tourney.ts keeps a card's badges to one row.
  badges: badges.slice(0, 3).map((text) => ({ text })),
  points,
  best: { place, session: "Demo Arena 5v5 · Saturday evening" },
  photo_url: null,
});
const CARDS = [
  card("Nova", 14, ["MVP ×1", "5 podiums", "3-win streak", "First win"]),
  card("Kestrel", 12, ["2 podiums", "Clutch"], "2nd"),
  card("Juno", 11, ["Best play"], "1st"),
  card("Pike", 8, ["First win"], "3rd"),
];
const race = (rank, name, points, zone, bar) => ({ rank, name, points, zone, bar, initial: name[0], in_final: zone === "in" }); // prettier-ignore

/** Each phase's hype, its session and its own fields, as tourney.ts hands them to the template. */
function phases() {
  // From the hand's own time, so the last call shows the minutes it has left (never 00:00).
  const teamsAt = inMs(6 * MIN + 20_000);
  return {
    last_call: ["building", SESSION, { closes_at: inMs(7 * MIN + 30_000), registered_count: 14, places: 20, bar: 14, join_path: "/tournament/" }], // prettier-ignore
    lobby: ["live", { ...SESSION, starts_at: teamsAt }, { room: { name: "Tournament lobby" }, here: { count: 14, of: 20 }, bar: 14, teams_at: teamsAt, waiting: { count: 6 }, signed_up: null, missing: names("Pike", "Juno", "Player Nine", "Player Ten", "Player Twelve", "Player Fifteen") }], // prettier-ignore
    teams: ["live", SESSION, {}],
    called: ["live", SESSION, {}],
    live: ["live", SESSION, { mode: "bracket", bracket: true, round: 2, rounds: 3, steps: [{ state: "done" }, { state: "now" }, { state: "next" }], done_text: "2 of 5 matches done", columns: COLUMNS, final: { best_of: 3, at: inMs(70 * MIN), at_text: "21:10", teams: [] }, voice: null }], // prettier-ignore
    scoring: ["live", SESSION, { matches: [{ text: "Team Alpha vs Team Delta", state: "scoring" }, { text: "Team Bravo vs Team Charlie", state: "scoring" }], board: { rows: STANDINGS } }], // prettier-ignore
    // The reveal's run (#1090): the team match's winner frame, as reveal-fixtures.mjs writes it.
    reveal: ["after", SESSION, bleedOwn("winner", WINNER_TEAM)],
    race: ["building", FINAL, { final_size: 4, cut_label: "The cut · top 4", callout: "Player Nine needs 1 point to take 4th", rows: [
      race(1, "Player Five", 14, "in", 20),
      race(2, "Demo Player", 12, "in", 17),
      race(3, "Player Two", 11, "in", 16),
      race(4, "Player Seven", 8, "in", 11),
      race(5, "Player Nine", 7, "cut", 10),
      race(6, "Player Three", 6, "out", 9),
    ] }], // prettier-ignore
    finalists: ["building", FINAL, { cards: CARDS.map((c, i) => ({ ...c, index: i + 1, of: CARDS.length, next: i + 1 < CARDS.length ? CARDS.slice(i + 1).map((x) => x.name).join(", ") : null })) }], // prettier-ignore
    // As tourney-phase.ts writes the frame's lines (#1184, r5-06).
    champion: ["after", FINAL, { card: { ...CARDS[0], photo_url: PORTRAIT }, podium: [{ place: "2nd", name: "Kestrel", initial: "K" }, { place: "3rd", name: "Juno", initial: "J" }, { place: "4th", name: "Pike", initial: "P" }], cup_text: "Demo Game Cup · the final", won_text: `won the final · ${String(CARDS[0].points)} pts`, podium_text: "2nd Kestrel · 3rd Juno · 4th Pike", played_text: "16 played the cup", name_size: "xl" }], // prettier-ignore
  };
}
const KICKERS = {
  last_call: "Last call",
  lobby: "Lobby open",
  teams: "The teams",
  called: "Match called",
  live: "Live",
  scoring: "Match over",
  reveal: "Results",
  race: "Race to the final",
  finalists: "Finalist",
  champion: "Champion",
};
const KINDS = Object.keys(KICKERS);
/** The phases the window draws in the redesigned frames, with the shared head. */
export const WINDOW_KINDS = ["last_call", "lobby", "teams", "called", "live", "scoring"];
const viewOf = (kind) => `tourney-${kind.replace("_", "-")}`;
/** The scoring phase over the people's approved photo (#951; mockup 25, contracts/screen.md). */
const FOOTAGE_VIEW = "tourney-scoring-footage";
export const FOOTAGE_PATH = "/api/tournament/footage/ft_demo/file";
/** The live cycle's footage page (#1089, q7): the same photo, in its page. */
const LIVE_FOOTAGE = "tourney-live-footage";

const PAGE_VIEWS = Object.keys(LIVE_PAGES);
/**
 * The last call's takeover arc (#1184, decision 2; r5-09a–c): `tourney-last-call` is its opening,
 * full screen 30 s into its 90; then its hero box; then the final stretch a minute in. Each bar's
 * times are the shot's own, so it is never empty.
 */
/** The final stretch at 60 sign-ups (#1286): the smallest grid, capped, ending "+ 14 more". */
const SIXTY = "tourney-last-call-final-60";
const ARC_VIEWS = { "tourney-last-call": "opening", "tourney-last-call-box": "box", "tourney-last-call-final": "final", [SIXTY]: "final" }; // prettier-ignore
const ARC_ONLY = ["tourney-last-call-box", "tourney-last-call-final", SIXTY];
export const TOURNEY_VIEWS = [...KINDS.map(viewOf), ...ARC_ONLY, ...PAGE_VIEWS, FOOTAGE_VIEW];
/** A bar that has run `ran` ms and runs `left` ms more (src/compose/arc.ts, drainView). */
const drainFor = (ran, left) => ({ at: inMs(left), end: inMs(2 * left + ran), stage: "hold" });
const EVERYONE = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Player Six", "Ember", "Sable", "ThisNickIsExactlyThirtyTwoChars!", "Rook", "Wren"]; // prettier-ignore

/** What each view draws before its shot: the phase's own section on the whole stage. */
export const TOURNEY_DRAWN = Object.fromEntries([
  ...KINDS.map((kind) => [viewOf(kind), `.lanstage-region--_full .lanstage-widget__tourney--${kind.replace("_", "-")}`]), // prettier-ignore
  [
    FOOTAGE_VIEW,
    ".lanstage-region--_full .lanstage-widget__tw-footage .lanstage-widget__footage-media",
  ],
  ["tourney-last-call-box", ".lanstage-region--hero .lanstage-widget__tourney--last-call"],
  ["tourney-last-call-final", ".lanstage-region--_full .lanstage-widget__tw-everyone-names li"],
  [SIXTY, ".lanstage-region--_full .lanstage-widget__tw-everyone-more"],
  ...PAGE_VIEWS.map((view) => [view, ".lanstage-region--_full .lanstage-widget__tourney--live"]),
  [
    LIVE_FOOTAGE,
    ".lanstage-region--_full .lanstage-widget__tw-shot .lanstage-widget__footage-media",
  ],
]);

/**
 * The photo at the footage's path, a team photo after the match (a stack has no approved footage).
 * On the context: the player's service worker fetches media, which a page's route never sees.
 */
export const serveFootage = (page) =>
  page
    .context()
    .route(`**${FOOTAGE_PATH}`, (route) =>
      route.fulfill({ status: 200, contentType: "image/svg+xml", body: TEAM_PHOTO }),
    );
const TEAM_PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><defs><linearGradient id="w" x2="0" y2="1"><stop offset="0" stop-color="#2b3a67"/><stop offset="1" stop-color="#e07a5f"/></linearGradient></defs><rect width="1600" height="900" fill="url(#w)"/>${[260, 520, 800, 1080, 1340]
  .map((x, i) => `<circle cx="${x}" cy="${380 + (i % 2) * 30}" r="90" fill="#f4d6c4"/><rect x="${x - 140}" y="${490 + (i % 2) * 30}" width="280" height="420" rx="120" fill="${["#3ddcff", "#b98cff", "#f6c453", "#3ddcff", "#b98cff"][i]}"/>`)
  .join("")}</svg>`; // prettier-ignore

/** The photo has loaded: the shot never shows its box empty. */
async function footageLoaded(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector(".lanstage-widget__footage-media");
    return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
  });
}

/**
 * No name or line cut anywhere on the stage (the fix round's rule): no box whose text runs past
 * its edge, no ellipsis, no text past the stage's foot or under the next box (a phase too tall
 * for its stage), and no card's line past the card's own foot (four teams of five, #1098); long
 * names wrap, but a player's nick is one line cut with "…" (the fit rule; the product owner's
 * plan-vs-build, #1098). Run once the phase has come in.
 */
export const TOURNEY_CHECKS = {
  // Wrapped: the runner hands a check the theme second (screens.mjs), which noCutText would take for its scope.
  ...Object.fromEntries([...KINDS.map(viewOf), "tourney-last-call-final", SIXTY, ...PAGE_VIEWS].map((v) => [v, (page) => noCutText(page)])), // prettier-ignore
  "tourney-last-call-box": (page) => noCutText(page, ".lanstage-region--hero"),
  ...Object.fromEntries(
    [FOOTAGE_VIEW, LIVE_FOOTAGE].map((v) => [
      v,
      async (page) => {
        await footageLoaded(page);
        await noCutText(page);
      },
    ]),
  ),
};

/** The framed cards a phase draws: a team's, a called match's. */
const FRAMED = ".lanstage-widget__tw-team, .lanstage-widget__tw-match";
/** A nick: one line, its "…" on purpose; the reveal's names are nicks too (#1090). */
export const REVEAL_NICKS = ["tr-name", "tr-step-name", "tr-award-player", "tr-row-name", "tr-recap-award-who", "tr-stat-name"].map((c) => `lanstage-widget__${c}`); // prettier-ignore
/** The winner slam's name steps down until it fits (#1585): checked whole, never a nick's "…". */
export const SLAM_NAME = ".lanstage-widget__tr-slam .lanstage-widget__tr-name";
// The final stretch's names are nicks too: a long one ellipsised as elsewhere (#1184, r5-09c).
const NICKS = ["lanstage-widget__tw-nick", "lanstage-widget__tw-everyone-name", ...REVEAL_NICKS];

/**
 * The stage's own motion over (#1090): a frame's slam, a podium's rise or a card dealt 1.5 s after
 * the last moves its box, and a box mid-move overflows the stage it fits at rest. An endless one
 * (a medal's ripple) and a hold's long own motion (3 s or more) are part of the frame, as
 * `drawnWhole` (dashboard.mjs) says. A background's transition moves no box: the live cycle's
 * progress bar eases its fill every second (tourney-window-live.css), so it is never still.
 */
export async function stageStill(page, scope = ".lanstage-region--_full") {
  await page.waitForFunction(
    (scope) => {
      const stage = document.querySelector(`${scope} .lanstage-widget--tournament`);
      return (stage?.getAnimations({ subtree: true }) ?? []).every((a) => {
        const t = a.effect?.getTiming();
        return (
          a.playState !== "running" ||
          String(a.transitionProperty).startsWith("background") ||
          t?.iterations === Infinity ||
          !(Number(t?.duration) < 3000)
        );
      });
    },
    scope,
    { timeout: 10_000 },
  );
}

/**
 * What the stage's `body` draws past its foot, each part by its class and how many px: the boxes
 * of its parts and their lines of text, less what a part between them and the body clips. Taken
 * from what is laid out, never the body's `scrollHeight`: Chrome keeps a transform's scrollable
 * overflow until the next layout, so the last frames of a card's rise (`lanstage-tr-rise`, which
 * only move it) left the frame "taller than its stage" by a few px for seconds after the card had
 * come to rest (#1326). Runs in the page, so it closes over nothing.
 */
export function pastFoot(body) {
  const foot = body.getBoundingClientRect().bottom;
  const clipped = (el) => {
    for (let n = el.parentElement; n !== null && n !== body; n = n.parentElement)
      if (getComputedStyle(n).overflowY !== "visible") return true;
    return false;
  };
  const over = [];
  for (const el of body.querySelectorAll("*")) {
    if (clipped(el)) continue;
    const lines = [...el.childNodes]
      .filter((n) => n.nodeType === 3 && n.textContent.trim() !== "")
      .flatMap((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        return [...range.getClientRects()].map((r) => r.bottom);
      });
    const bottom = Math.max(el.getBoundingClientRect().bottom, ...lines);
    if (bottom > foot + 1) over.push(`${String(el.className)} ${String(Math.round(bottom - foot))}`); // prettier-ignore
  }
  return over;
}

/** The stage's body "taller than its stage" when it draws past its foot (pastFoot). */
export async function tallBody(page, scope, what) {
  const body = await page.$(`${scope} .lanstage-widget__tourney-body`);
  const over = body === null ? [] : await body.evaluate(pastFoot);
  return over.length > 0 ? [`${what}: taller than its stage (past its foot: ${over.slice(0, 4).join(", ")})`] : []; // prettier-ignore
}

export async function noCutText(page, scope = ".lanstage-region--_full") {
  await stageStill(page, scope);
  const tall = await tallBody(page, scope, "the phase");
  const cut = await page.$$eval(
    `${scope} .lanstage-widget__tourney *`,
    (els, [scope, FRAMED, NICKS, SLAM_NAME]) => {
      const stage = document.querySelector(`${scope} .lanstage-widget--tournament`);
      const foot = stage.getBoundingClientRect().bottom;
      return els
        .filter((el) => {
          const s = getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden" || el.closest("[hidden]"))
            return false;
          const text = [...el.childNodes].some(
            (n) => n.nodeType === 3 && n.textContent.trim() !== "",
          );
          if (!text) return false;
          // A card's line past the card's foot is drawn over the next card or the legend.
          const card = el.closest(FRAMED);
          const bottom = el.getBoundingClientRect().bottom;
          const whole = el.matches(SLAM_NAME);
          const nick = !whole && NICKS.some((c) => el.classList.contains(c));
          const wide = el.scrollWidth > el.clientWidth + 1;
          return (
            (!nick && !whole && s.textOverflow === "ellipsis") ||
            (!nick && wide) ||
            bottom > foot + 1 ||
            (card !== null && bottom > card.getBoundingClientRect().bottom + 1)
          );
        })
        .map((el) => `${el.className}: ${el.textContent.trim()}`);
    },
    [scope, FRAMED, NICKS, SLAM_NAME],
  );
  cut.push(...tall);
  if (cut.length > 0) throw new Error(`text cut on the tournament's stage: ${cut.join("; ")}`);
}

/** The names of the cascade frame's lists (r2-01-rules-b), the 32-character nick among them. */
export const LOBBY_NICKS = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember", "Sable", "Rook", "Wren", "Moth", "Quill", "Brine", "Cinder", "Drift", "Echo", "Flint", "Gale", "Bolt", "Kite", "Nyx", "Ash", "ThisNickIsExactlyThirtyTwoChars!"]; // prettier-ignore
/** Short nicks past the frame's own, as its 60 and 90 are: a syllable and an ending each. */
const MORE = ["Ka", "Ro", "Mi", "Ze", "Lu", "Ty", "No", "Va", "Si", "Bo"].flatMap((a) => ["rx", "n", "lo", "ve", "sh", "ko", "ra"].map((b) => a + b)); // prettier-ignore
const missing = (n) => [...LOBBY_NICKS, ...MORE].slice(0, n).map((name) => ({ name }));
/** The lobby's own with `n` still missing: an edit for `withTourney` (pvb-shots.mjs, the cascade). */
export const lobbyMissing = (n) => (own) => ({ ...own, here: { count: 20, of: 20 + n }, waiting: { count: n }, missing: missing(n) }); // prettier-ignore

/** The window at the hero's size (handed-tourney-hero.mjs): the claim in the layout's hero box. */
function heroHeld(regions, claim) {
  if (!regions.some((r) => r.id === "hero")) throw new Error("the zone's layout has no hero");
  return regions.map((r) => (r.id === "hero" ? { ...r, claim, widgets: [] } : r));
}

/**
 * 60 signed up of 64 places as compose writes them (tourney-window.ts, everyoneOf): the first 46
 * names in the smallest grid, then "+ 14 more"; the long nick among them. 64 places draw the bar,
 * not slots (SLOTS_MAX).
 */
function sixty(session) {
  const names = Array.from({ length: 46 }, (_, i) => EVERYONE[i] ?? `${MORE_NICKS[i % MORE_NICKS.length]}${String(i)}`); // prettier-ignore
  return {
    registered_count: 60,
    places: 64,
    bar: 19,
    slots: null,
    line: `5v5 bracket · up to 64 players · starts ${hhmm(session.starts_at)}`,
    left_text: "4 places left of 64",
    everyone: { count: 60, left_text: "4 places left of 64", size: "s", names: names.map((name) => ({ name, initial: name[0] })), more_text: "+ 14 more" }, // prettier-ignore
  };
}
const MORE_NICKS = ["Kite", "Nyx", "Ash", "Bolt", "Gale", "Flint", "Echo", "Drift", "Cinder", "Brine"]; // prettier-ignore

/** `view`'s phase, its own fields changed by `edit` (pvb-shots.mjs: the lobby's longer lists). */
export function withTourney(view, edit = (own) => own, phase = undefined, role = "full") {
  const footage = view === FOOTAGE_VIEW;
  const media = footage || view === LIVE_FOOTAGE;
  const paged = LIVE_PAGES[view];
  const stage = phase === undefined ? (ARC_VIEWS[view] ?? null) : null;
  const kind = phase ?? (footage ? "scoring" : paged ? "live" : stage !== null ? "last_call" : KINDS.find((k) => view === viewOf(k))); // prettier-ignore
  const window = WINDOW_KINDS.includes(kind);
  // The reveal's run, the champion and an arc's full-screen stage cover the header and the ticker.
  const bleed = kind === "reveal" || kind === "champion" || stage === "opening" || stage === "final"; // prettier-ignore
  const final = stage === "final";
  const arcEdit = (own) => (final ? { ...own, closes_at: inMs(4 * MIN + 50_000) } : own);
  const change = (s) => {
    inZone(s.tenant?.time_zone);
    const [hype, session, scored] = phases()[kind];
    const edited = arcEdit(edit(footage ? { ...scored, footage: { by: "Photo sent by Nova, with Kestrel and Juno" } } : scored)); // prettier-ignore
    const everyone = view === SIXTY ? sixty(session) : final ? { everyone: { count: EVERYONE.length, left_text: `${String(20 - EVERYONE.length)} places left of 20`, size: "m", names: EVERYONE.map((name) => ({ name, initial: name[0] })), more_text: null } } : {}; // prettier-ignore
    const own = { ...edited, ...(window ? windowOwn(kind, session, edited) : {}), ...(paged?.() ?? {}), ...everyone }; // prettier-ignore
    // Each full-screen view's own bar (decision 3) and the champion's effects, from the shot's time.
    const drain = stage === "opening" ? drainFor(30_000, 60_000) : final ? drainFor(10_000, 4 * MIN + 50_000) : kind === "champion" ? drainFor(2 * MIN, 8 * MIN) : null; // prettier-ignore
    // The last call's QR: the hub QR the server drew for the zone's venue rail stands in for the
    // sign-up page's, as the stack has no tournament to point at.
    const hub = s.regions.flatMap((r) => r.widgets).find((w) => w.widget === "qr")?.view;
    const content = {
      ...(window ? windowHead(session, "5v5 bracket") : {}),
      head_when: windowHeadWhen(kind),
      kind,
      look: kind.replace("_", "-"),
      hype,
      kicker: final ? "Last chance" : KICKERS[kind],
      ...(final ? { over_text: `${session.name} · Demo Game Cup` } : {}),
      stage,
      drain,
      head_clock: stage === "opening" || final ? true : null,
      ...(kind === "champion"
        ? { fx: { kinds: "confetti-fireworks-streamers-sparkles", from: inMs(-2 * MIN) } }
        : {}),
      title: session.name,
      game_name: "Demo Game",
      session,
      [kind]: own,
      qr: kind === "last_call" && hub ? { url: hub.url, label: "Scan to sign up", image_url: hub.image_url, hub: "Play" } : null, // prettier-ignore
      // The game's art under the server's veil (src/compose/stage.ts, Card backgrounds).
      card_art: { url: keyArt(), veil: 0.72 },
      // src/compose/tourney-phase.ts: the read's item, drawn by the player behind the scores.
      footage: media ? { kind: "photo", url: FOOTAGE_PATH, muted: true, volume: 0 } : null,
    };
    const claim = {
      override_id: `tournament:${session.id}:${kind}`,
      hidden: false,
      role: stage === "box" ? "hero" : role,
      // The window's rank over an announcement's (src/compose/tourney.ts); the race keeps its own.
      rank: window ? 85 : 50,
      template: "tournament",
      content,
      steps: null,
      sound: null,
      on_end: "resume",
      starts_at: session.starts_at,
      ends_at: null,
      expires_at: null,
      // Full bleed: neither kept, the whole screen (src/compose/tourney.ts).
      keep_ticker: !bleed,
      keep_header: !bleed,
    };
    // Between the header and the ticker, as compose keeps both (src/compose/zone-claims.ts).
    const top = Math.max(...s.regions.filter((r) => r.role === "header").map((r) => r.area.row + r.area.rows)); // prettier-ignore
    const foot = Math.min(...s.regions.filter((r) => r.role === "ticker").map((r) => r.area.row));
    const regions =
      role === "full" && stage !== "box"
        ? s.regions.map((r) => (r.role === "full" ? { ...r, claim, ...(bleed ? {} : { area: { ...r.area, row: top, rows: foot - top } }) } : r)) // prettier-ignore
        : heroHeld(s.regions, claim);
    return { ...s, regions };
  };
  return media ? Object.assign(change, { serve: serveFootage }) : change;
}

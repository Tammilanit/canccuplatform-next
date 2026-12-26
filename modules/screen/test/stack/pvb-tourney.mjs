// The lead's plan-vs-build shots of the tournament's window (#1089; s1-redesign png, FINAL.md):
// each frame's view with the frame's own data, as compose writes it (src/compose/tourney-window.ts),
// on the whole stage between the header and the ticker, or for the takeover (r2-01a) in the
// Pulse's hero beside an announcement in the rail. Registered in pvb-shots.mjs; named
// `pvb-tourney-<frame>`, so a change to a tourney file takes them (scripts/demo-stack-shots.mjs).
import { claim } from "./handed.mjs";
import { lobbyMissing, noCutText, withTourney } from "./handed-tourney.mjs";
import { hhmm, inZone, page, windowHeadWhen } from "./handed-tourney-window.mjs";

const MIN = 60_000;
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const initial = (name) => name[0].toUpperCase();
const CUP = { id: "t_demo", name: "Demo Game Cup" };
const solo = (name, number) => ({
  id: "ts_pvb", name, game: { id: "g_1", name: "Demo Game" }, starts_at: inMs(5 * MIN), team_size: 1,
  template: "heat", is_final: false, tournament: CUP, number, of: 6, places: 16,
}); // prettier-ignore
const arena = () => ({ ...solo("Demo Arena 2v2", 4), game: { id: "g_2", name: "Demo Arena" }, team_size: 2, template: "double_elimination", starts_at: inMs(-16 * MIN) }); // prettier-ignore
const over = (s, format) => `Demo Game Cup · Session ${String(s.number)} of 6 · ${format}`;

/** The window hand `view` (phase `kind`) with its head, session and own fields as the frame's. */
function frame(kind, session, format, own, role = "full", more = {}) {
  const view = `tourney-${kind.replace("_", "-")}`;
  const hand = withTourney(view, undefined, kind, role);
  return (s) => {
    const out = hand(s);
    const content = (c) => ({ ...c, session, title: session.name, game_name: session.game.name, over_text: over(session, format), heading: session.name, [kind]: { ...c[kind], ...own(c[kind]) }, ...(typeof more === "function" ? more(c) : more) }); // prettier-ignore
    return { ...out, regions: out.regions.map((r) => (r.claim?.template === "tournament" ? { ...r, claim: { ...r.claim, content: content(r.claim.content) } } : r)) }; // prettier-ignore
  };
}

/**
 * r2-02: a solo heat of 16, 9 signed up, sign-up closing in five minutes; no cover read, so the
 * player draws the game's generated art (game-art.ts).
 */
function lastCall() {
  const s = solo("Demo Game Warm-up", 3);
  const closes = inMs(4 * MIN + 49_000);
  const people = ["Nova", "Kestrel", "Juno", "Pike", "Player Five"];
  return frame("last_call", s, "Solo heat", () => ({
    closes_at: closes, closes_text: hhmm(closes), registered_count: 9, places: 16, bar: 11,
    line: `Solo heat · up to 16 players · starts ${hhmm(s.starts_at)}`,
    slots: Array.from({ length: 16 }, (_, i) => ({ state: i < 9 ? "filled" : "open" })),
    left_text: "7 places left of 16", points_text: "1st 3 · 2nd 2 · took part 1",
    already: { people: people.map((name) => ({ initial: initial(name) })), text: "Nova, Kestrel, Juno + 6" },
  }), "full", (c) => ({ card_art: null, qr: c.qr === null ? null : { ...c.qr, hub: "Play" } })); // prettier-ignore
}

/** r2-03a and r2-03c (and the takeover's r2-01a): `here` of `here + n` in, `n` still missing. */
function lobby(here, n, role = "full") {
  const s = { ...solo("Demo Game Warm-up", 3), places: null };
  const head = role === "full" ? over(s, "Solo heat") : "Demo Game Cup · Solo heat";
  const hand = frame(
    "lobby",
    s,
    "Solo heat",
    (own) => {
      const listed = lobbyMissing(n)(own).missing;
      return {
      here: { count: here, of: here + n }, bar: Math.max(1, Math.round((20 * here) / (here + n))),
      waiting: { count: n }, signed_up: null, teams_at: null, room: { name: "Demo Game lobby" },
      starts_text: hhmm(s.starts_at), missing: [...listed].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })),
    }; // prettier-ignore
    },
    role,
    { over_text: head },
  );
  return hand;
}

const member = (name, voice, standing) => ({ name, voice, standing });
/** r2-04's six teams of two, each player's cup standing and voice disc. */
const PAIRS = [
  ["Team Alpha", [member("Nova", "in", "1st · 16 pts"), member("Juno", "in", "5th · 11 pts")]],
  ["Team Bravo", [member("Pike", "out", "4th · 12 pts"), member("Player Seven", "in", "7th · 8 pts")]],
  ["Team Charlie", [member("Kestrel", "in", "3rd · 13 pts"), member("Player Six", "in", "6th · 10 pts")]],
  ["Team Delta", [member("Player Five", "in", "2nd · 14 pts"), member("ThisNickIsExactlyThirtyTwoChars!", "out", "11th · 3 pts")]],
  ["Team Echo", [member("Player Eight", "in", "8th · 6 pts"), member("Player Nine", "in", "9th · 4 pts")]],
  ["Team Foxtrot", [member("Player Ten", "out", "9th · 4 pts"), member("Player Eleven", "in", "11th · 3 pts")]],
].map(([name, members], i) => ({ name, room: name, members, color: (i % 6) + 1 })); // prettier-ignore
const team = (name) => PAIRS.find((t) => t.name === name);

function teams() {
  return frame("teams", arena(), "2v2 bracket", () => ({ teams: PAIRS, voice: null }));
}

/** 05: two 2v2 matches of the upper round 1 on one frame, the three steps. */
function called() {
  const side = (name, i, room) => ({ ...team(name), color: i + 1, room });
  const match = (n, a, b) => ({
    label: `Match ${String(n)} · Upper round 1 · Best of 1`,
    teams: [side(a, 0, `Match ${String(n)} · ${a.slice(5)}`), side(b, 1, `Match ${String(n)} · ${b.slice(5)}`)],
  }); // prettier-ignore
  const steps = [
    { n: 1, text: "Join your team's voice room", hint: "the room is on your match card" },
    // Compose splits the how-to-join line at its first " · ": the action, then its detail.
    { n: 2, text: "Open Demo Arena → Custom game", hint: "lobby CUP-1 or CUP-2 by match · password and rules in the hub" }, // prettier-ignore
    { n: 3, text: `Be in the lobby by ${windowHeadWhen("called").text}`, hint: "the crew starts the match" },
  ]; // prettier-ignore
  const own = () => ({ frames: [{ matches: [match(1, "Team Alpha", "Team Charlie"), match(2, "Team Echo", "Team Bravo")] }], steps, voice: null }); // prettier-ignore
  return frame("called", arena(), "2v2 bracket", own);
}

/** 06a: eight in the heat, 7:42 in, a 12-minute heat. */
function nowPlaying() {
  const s = { ...solo("Demo Game Warm-up", 3), starts_at: inMs(-8 * MIN) };
  const players = [["Nova", "2nd · 13 pts"], ["Kestrel", "3rd · 12 pts"], ["Juno", "4th · 10 pts"], ["Pike", "5th · 9 pts"], ["Player Six", "6th · 8 pts"], ["Player Seven", "7th · 7 pts"], ["Player Nine", "8th · 3 pts"], ["ThisNickIsExactlyThirtyTwoChars!", "9th · 2 pts"]]; // prettier-ignore
  const now = {
    heading: "Demo Game Warm-up", over_text: "Demo Game Cup · Solo heat · 8 racing",
    started_at: inMs(-7 * MIN - 42_000), ends_at: inMs(4 * MIN + 18_000), bar_span: "720s",
    ends_text: `about 12 min · ends ≈ ${hhmm(inMs(4 * MIN + 18_000))}`,
    stake_tail: "a win puts Nova top of the cup",
    players: players.map(([name, standing]) => ({ name, standing: standing && `cup ${standing}`, initial: initial(name) })),
    stake_text: "1st +3 · 2nd +2 · took part +1",
  }; // prettier-ignore
  return frame("live", s, "Solo heat", () => page("now", now));
}

/** 06d: the session's waiting matches, the final, the next session's last call, the cup final. */
function nextUp() {
  const r = (ms, approx, title, line, where, note, day = "") => ({ at_text: `${approx ? "≈ " : ""}${day}${hhmm(inMs(ms))}`, approx: approx ? "approx" : "set", title, line, where, note }); // prettier-ignore
  const rows = [
    r(11 * MIN, true, "Lower round 1", "Loser M1 vs Loser M2", "Demo Arena 2v2", "this session"),
    r(11 * MIN, true, "Upper semi-final 1", "Team Delta vs Winner M1", "Demo Arena 2v2", "this session"),
    r(61 * MIN, true, "The final · best of 3", "upper winner vs lower winner", "Demo Arena 2v2", "this session"),
    r(81 * MIN, false, "Last call", "Demo Kart Sprint · 9 of 16 signed up", "Demo Kart Sprint", "session 5 of 6"),
    r(13.5 * 60 * MIN, false, "The cup final", "top 4 of the standings", "Demo Game Cup", "the final", "Sat "),
  ]; // prettier-ignore
  return frame("live", arena(), "2v2 bracket", () =>
    page("next", { rows, over_text: "Demo Game Cup tonight" }),
  );
}

/** r4-06c: after 3 of 6 sessions, the top 4 to the final, Juno 2 points from 4th. */
function race() {
  const row = (rank, name, points, trend = null) => ({ rank, name, points, zone: rank <= 4 ? "in" : "out", bar: Math.round((20 * points) / 16), trend, initial: initial(name), in_final: rank <= 4 }); // prettier-ignore
  const up = { dir: "up", by: 1 };
  const down = { dir: "down", by: 1 };
  const data = {
    final_size: 4, cut_label: "The cut · top 4",
    in_rows: [row(1, "Nova", 16, up), row(2, "Player Five", 14, down), row(3, "Kestrel", 13), row(4, "Pike", 12, up)],
    out_rows: [row(5, "Juno", 11, down), row(6, "Player Six", 10), row(7, "Player Seven", 8), row(8, "Player Eight", 6)],
  }; // prettier-ignore
  return frame("live", arena(), "2v2 bracket", () =>
    page("race", {
      ...data,
      over_text: "Demo Game Cup · after 3 of 6 sessions · top 4 play the final",
      tip: {
        name: "Juno",
        points_text: "2 points",
        goal: "to take 4th back",
        left_text: "3 sessions left",
      },
    }),
  );
}

/** r2-01a: the lobby in the Pulse's hero once its hot minute is over, an announcement in the rail. */
function takeover() {
  const hand = lobby(6, 18, "hero");
  // As compose marks an announcement beside the story (compose/tourney.ts): the frame's card.
  const note = claim("rail", "announcement", { title: "Lost a black headset?", body: "It is at the info desk. Ask the night crew.", level: "info", beside_story: true, posted_text: `from the crew · ${hhmm(inMs(-2 * MIN))}` }); // prettier-ignore
  return (s) => {
    const out = hand(s);
    return { ...out, regions: out.regions.map((r) => (r.role === "rail" ? { ...r, claim: note } : r)) }; // prettier-ignore
  };
}

/**
 * A frame's hand built when the shot is taken, in the event's zone: its times (a countdown, "by
 * 23:24") hold however long after the import the shot runs.
 */
const lazy =
  (build, ...args) =>
  (s) => {
    inZone(s.tenant?.time_zone);
    return build(...args)(s);
  };

/** Each frame's view: its layout, its hand, the phase it draws. */
export const PVB_TOURNEY = {
  "pvb-tourney-r2-02-last-call": ["pulse", lazy(lastCall), "last-call"],
  "pvb-tourney-r2-03a-lobby-12": ["pulse", lazy(lobby, 8, 12), "lobby"],
  "pvb-tourney-r2-03c-lobby-60": ["pulse", lazy(lobby, 6, 60), "lobby"],
  "pvb-tourney-r2-04-teams-revealed": ["pulse", lazy(teams), "teams"],
  "pvb-tourney-05-match-called": ["pulse", lazy(called), "called"],
  "pvb-tourney-06a-live-now-playing": ["pulse", lazy(nowPlaying), "live"],
  "pvb-tourney-06d-live-next-up": ["pulse", lazy(nextUp), "live"],
  // Frame r4-06c-race-a-tip: no one-letter word in a shot's name, or a changed file named `a`
  // would take this shot alone (scripts/demo-stack-shots.mjs).
  "pvb-tourney-r4-06c-race-tip": ["pulse", lazy(race), "live"],
  "pvb-tourney-r2-01a-takeover": ["pulse", lazy(takeover), "lobby"],
};

const TAKEOVER = "pvb-tourney-r2-01a-takeover";
const SCOPE = (view) => (view === TAKEOVER ? ".lanstage-region:has(> .lanstage-widget--tournament)" : ".lanstage-region--_full"); // prettier-ignore
/** The phase's own section in its box, waited for before the shot. */
export const PVB_TOURNEY_DRAWN = Object.fromEntries(
  Object.entries(PVB_TOURNEY).map(([view, [, , look]]) => [view, `${SCOPE(view)} .lanstage-widget__tourney--${look}`]), // prettier-ignore
);
/** The same fit check as the window's other shots: no line cut, nothing past its box. */
export const PVB_TOURNEY_CHECKS = Object.fromEntries(
  Object.keys(PVB_TOURNEY).map((view) => [view, (p) => noCutText(p, SCOPE(view))]),
);

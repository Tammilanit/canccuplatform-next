// The tournament's window as the redesigned frames draw it (#1089; s1-redesign r2-02, r2-03,
// r2-04, 05, 06a–d, r4-06c, r2-07): each window phase's own words as src/compose/tourney-window.ts
// writes them, with demo names, for handed-tourney.mjs's whole-stage views; and the same phases at
// the hero's size, on the Pulse and on the Dashboard, as the takeover rule places them once the hot
// minute is over or with an announcement beside the story (src/compose/tourney.ts).
// test/compose-tourney-window.test.ts and test/player-tourney.test.ts hold the same shapes.

const MIN = 60_000;
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
/** A time of day in the event's zone, as compose writes it (the screen's clock is in it). */
let zone = "UTC";
export const hhmm = (iso) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)); // prettier-ignore
/** The event's time zone for the times written next (withTourney sets it from the zone's state). */
export const inZone = (tz) => {
  zone = tz ?? "UTC";
};
const initial = (name) => name[0].toUpperCase();
const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/** The head every window phase shares (windowHead): the cup line and the session's name. */
export const windowHead = (session, format) => ({
  over_text: `Demo Game Cup · Session 3 of 6 · ${format}`,
  heading: session.name,
});

/** The head's time top right, as tourney-window.ts `headWhen` writes it (r2-04, 05). */
export function windowHeadWhen(kind) {
  const at = inMs(4 * MIN);
  if (kind === "teams") return { label: "First match", text: hhmm(at), at: null };
  if (kind === "called") return { label: "Starts", text: hhmm(at), at };
  return null;
}

const POINTS = "1st 3 · 2nd 2 · took part 1";
const member = (name, voice, standing = null) => ({ name, voice, standing });
const TEAMS = [
  { name: "Team Alpha", room: "Team Alpha", members: [member("Nova", "in", "1st · 16 pts"), member("Pike", "out", "4th · 12 pts"), member("Player Two", "in"), member("Player Five", "in", "2nd · 14 pts"), member("Player One", "in")] }, // prettier-ignore
  { name: "Team Bravo", room: "Team Bravo", members: [member("Kestrel", "in", "3rd · 13 pts"), member("Player Three", "in"), member("Player Eight", "in"), member("Player Ten", "in"), member("Player Six", "in")] }, // prettier-ignore
  { name: "Team Charlie", room: "Team Charlie", members: [member("Juno", "out", "5th · 11 pts"), member("Player Four", "in"), member("Player Twelve", "in"), member("Player Fifteen", "in"), member("Player Sixteen", "in")] }, // prettier-ignore
  { name: "Team Delta", room: "Team Delta", members: [member("Player Seven", "in"), member("Player Nine", "in"), member("Player Thirteen", "in"), member("Player Fourteen", "in"), member("Player Eleven", "in")] }, // prettier-ignore
].map((t, i) => ({ ...t, color: (i % 6) + 1 }));

const STEPS = [
  { n: 1, text: "Join your team's voice room", hint: "the room is on your match card" },
  { n: 2, text: "Open Demo Game", hint: "rules in the hub" },
  { n: 3, text: "Be in the lobby now", hint: "the crew starts the match" },
];
/** Step 3 once the called matches' start is known (05). */
const by = () => STEPS.map((s) => (s.n === 3 ? { ...s, text: `Be in the lobby by ${windowHeadWhen("called").text}` } : s)); // prettier-ignore
const CALLED = {
  frames: [
    {
      matches: [
        { label: "Round 2 · Match 3", teams: [TEAMS[0], TEAMS[3]] },
        { label: "Round 2 · Match 4", teams: [TEAMS[1], TEAMS[2]] },
      ],
    },
  ],
  steps: STEPS,
  voice: null,
};

const row = (rank, name, points, zone, bar, trend = null) => ({ rank, name, points, zone, bar, trend, initial: initial(name), in_final: zone === "in" }); // prettier-ignore
const RACE = {
  final_size: 4,
  cut_label: "The cut · top 4",
  in_rows: [
    row(1, "Nova", 16, "in", 20, { dir: "up", by: 2 }),
    row(2, "Player Five", 14, "in", 18),
    row(3, "Kestrel", 13, "in", 16, { dir: "down", by: 1 }),
    row(4, "Pike", 12, "in", 15),
  ],
  out_rows: [row(5, "Juno", 11, "out", 14, { dir: "up", by: 3 }), row(6, "Player Six", 10, "out", 13)], // prettier-ignore
};

/** The live cycle's pages (06a–d) in order, with their names for the footer. */
const PAGES = [
  ["now", "Now playing"],
  ["bracket", "Bracket"],
  ["race", "Race to the final"],
  ["footage", "From the hall"],
  ["next", "Next up"],
];
/** A cycle holding the one page `kind`, its footer and dots as in the cycle of five. */
export function page(kind, data) {
  const i = PAGES.findIndex(([k]) => k === kind);
  return {
    breaking: null,
    cycle: [
      {
        kind,
        ...Object.fromEntries(PAGES.map(([k]) => [k, null])),
        [kind]: data,
        footer: `${String(i + 1)} / ${String(PAGES.length)} · ${PAGES[i][1]}`,
        dots: PAGES.map((_, j) => ({ state: j === i ? "on" : "off" })),
      },
    ],
  };
}

function nowPage() {
  const started = inMs(-7 * MIN - 12_000);
  const players = [["Nova", "1st · 16 pts"], ["Player Five", "2nd · 14 pts"], ["Kestrel", "3rd · 13 pts"], ["Pike", "4th · 12 pts"], ["Juno", "5th · 11 pts"], ["Player Six", "6th · 10 pts"], ["Player Seven", null], ["Player Nine", null]]; // prettier-ignore
  return {
    heading: "Demo Game Warm-up",
    over_text: `Demo Game Cup · Solo heat · ${String(players.length)} racing`,
    started_at: started,
    ends_at: inMs(5 * MIN),
    bar_span: "720s",
    ends_text: `about 12 min · ends ≈ ${hhmm(inMs(5 * MIN))}`,
    stake_tail: null,
    players: players.map(([name, standing]) => ({
      name,
      standing: standing && `cup ${standing}`,
      initial: initial(name),
    })),
    stake_text: "1st +3 · 2nd +2 · took part +1",
  };
}

function nextPage() {
  const r = (ms, approx, title, line, where, note) => ({ at_text: `${approx ? "≈ " : ""}${hhmm(inMs(ms))}`, approx: approx ? "approx" : "set", title, line, where, note }); // prettier-ignore
  return {
    rows: [
      r(18 * MIN, true, "Demo Arena 5v5 · Round 3", "the round's two matches", "Stage", "after this round"), // prettier-ignore
      r(75 * MIN, false, "Demo Sprint · Solo heat", "up to 16 players", "Stage", "sign-up opens 30 min before"), // prettier-ignore
      r(26 * 60 * MIN, false, "The final", "top 4 of the standings", "Demo Game Cup", "the final"), // prettier-ignore
    ],
  };
}

/** The window's own words per phase, merged over handed-tourney.mjs's own fields. */
export function windowOwn(kind, session, own) {
  switch (kind) {
    case "last_call": {
      const people = ["Nova", "Kestrel", "Juno", "Pike", "Player Two", "Player Five", "Player Six", "Player Seven"]; // prettier-ignore
      return {
        line: `5v5 bracket · up to 20 players · starts ${hhmm(session.starts_at)}`,
        closes_text: hhmm(own.closes_at),
        slots: Array.from({ length: 20 }, (_, i) => ({ state: i < 14 ? "filled" : "open" })),
        left_text: "6 places left of 20",
        already: { people: people.map((name) => ({ initial: initial(name) })), text: "Nova, Kestrel, Juno + 11" }, // prettier-ignore
        points_text: POINTS,
      };
    }
    case "lobby":
      return { starts_text: hhmm(session.starts_at), missing: [...own.missing].sort(byName) };
    case "teams":
      return { teams: TEAMS, voice: null };
    case "called":
      return { ...CALLED, steps: by() };
    case "live":
      return page("now", nowPage());
    case "scoring":
      return {
        states: [
          { label: "Match 3", text: "Team Alpha vs Team Delta", state: "scoring", state_text: "being scored" }, // prettier-ignore
          { label: "Match 4", text: "Team Bravo vs Team Charlie", state: "done", state_text: "done" }, // prettier-ignore
        ],
        standings: RACE,
      };
    default:
      return {};
  }
}

/** The live cycle's other pages, each a view of its own: the shot shows one page at a time. */
export const LIVE_PAGES = {
  "tourney-live-bracket": () => page("bracket", { bracket: true }),
  // Their own heads and the race's tip (r4-06c, 06d), as tourney-window.ts writes them.
  "tourney-live-race": () => page("race", { ...RACE, over_text: "Demo Game Cup · after 2 of 6 sessions · top 4 play the final", tip: { name: "Juno", points_text: "1 point", goal: "to take 4th", left_text: "4 sessions left" } }), // prettier-ignore
  "tourney-live-next": () => page("next", { ...nextPage(), over_text: "Demo Game Cup tonight" }),
  // The evening's footage going around the cycle (q7): handed-tourney.mjs serves its photo.
  "tourney-live-footage": () =>
    page("footage", { by: "Photo sent by Nova, with Kestrel and Juno" }),
};

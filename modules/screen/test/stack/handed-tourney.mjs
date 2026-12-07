// The tournament on the hero (#948; plan-screen-phases.svg, sheets 24 and 27), handed to the main
// zone's Pulse as screens.mjs hands its other views: each phase as the claim src/compose/tourney.ts
// builds of the tournament's screens' read, here with demo names. The claim's content is written
// out, as the stack runs no TypeScript but types-only files; test/player-tourney.test.ts draws
// the same template from tourney.ts's own output.

const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const names = (...list) => list.map((name) => ({ name }));
const SESSION = {
  id: "ts_demo",
  name: "Demo Arena 5v5",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: inMs(-600_000),
  is_final: false,
  tournament: { id: "t_demo", name: "Demo Game Cup" },
};
const FINAL = { ...SESSION, id: "ts_final", name: "The final", is_final: true };
const TEAMS = [
  { name: "Team Alpha", room: "Team Alpha", members: names("Nova", "Pike", "Player Two", "Player Five", "Player One") }, // prettier-ignore
  { name: "Team Bravo", room: "Team Bravo", members: names("Kestrel", "Player Three", "Player Eight", "Player Ten", "Player Six") }, // prettier-ignore
  { name: "Team Charlie", room: "Team Charlie", members: names("Juno", "Player Four", "Player Twelve", "Player Fifteen", "Player Sixteen") }, // prettier-ignore
  { name: "Team Delta", room: "Team Delta", members: names("Player Seven", "Player Nine", "Player Thirteen", "Player Fourteen", "Player Eleven") }, // prettier-ignore
];
const AWAY = {
  people: [
    { name: "Pike", team: "Team Alpha", room: "Team Alpha" },
    { name: "Juno", team: "Team Charlie", room: "Team Charlie" },
  ],
};
const side = (name, won) => ({ name, won });
const COLUMNS = [
  { number: 1, label: "Round 1", matches: [
    { label: "Match 1", round: 1, state: "scored", winner: "Team Alpha", teams: [side("Team Alpha", "won"), side("Team Bravo", "lost")] },
    { label: "Match 2", round: 1, state: "scored", winner: "Team Delta", teams: [side("Team Charlie", "lost"), side("Team Delta", "won")] },
  ] },
  { number: 2, label: "Round 2", matches: [
    { label: "Match 3", round: 2, state: "playing", winner: null, teams: [side("Team Alpha", "open"), side("Team Delta", "open")] },
    { label: "Match 4", round: 2, state: "playing", winner: null, teams: [side("Team Bravo", "open"), side("Team Charlie", "open")] },
  ] },
  { number: 3, label: "Round 3", matches: [{ label: "The final", round: 3, state: "waiting", winner: null, teams: [] }] },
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

/** Each phase's own fields and its hype step, as tourney.ts hands them to the template. */
const PHASES = {
  last_call: ["building", { closes_at: inMs(7 * 60_000 + 30_000), registered_count: 14, places: 20, join_path: "/tournament/" }], // prettier-ignore
  lobby: ["building", { room: { name: "Tournament lobby" }, here: { count: 14, of: 20 }, waiting: { count: 6 }, signed_up: null, missing: names("Pike", "Juno", "Player Nine", "Player Ten", "Player Twelve", "Player Fifteen") }], // prettier-ignore
  teams: ["building", { teams: TEAMS, voice: AWAY }],
  called: ["live", { matches: [{ label: "Demo Arena 5v5 · Match 1", teams: TEAMS.slice(0, 2) }], voice: AWAY }], // prettier-ignore
  live: ["live", { mode: "bracket", bracket: true, round: 2, rounds: 3, done_text: "2 of 5 matches done", columns: COLUMNS, voice: null }], // prettier-ignore
  scoring: ["live", { match: { label: "Team Alpha vs Team Delta", sides: names("Team Alpha", "Team Delta") }, board: { rows: STANDINGS } }], // prettier-ignore
  reveal: ["after", {
    winner: { rank: 1, name: "Team Alpha", points: 13 },
    results: [{ rank: 1, name: "Team Alpha", points: 13 }, { rank: 2, name: "Team Delta", points: 9 }],
    awards: [{ name: "Nova", award: "MVP", points: 1 }],
    moves: [{ name: "Nova", before: 3, after: 1, points: 12, move: "up" }, { name: "Kestrel", before: 1, after: 2, points: 11, move: "down" }],
  }], // prettier-ignore
  race: ["building", { final_size: 4, cut_points: 8, rows: [
    { rank: 1, name: "Player Five", points: 14, zone: "in" },
    { rank: 2, name: "Demo Player", points: 12, zone: "in" },
    { rank: 3, name: "Player Two", points: 11, zone: "in" },
    { rank: 4, name: "Player Seven", points: 8, zone: "in" },
    { rank: 5, name: "Player Nine", points: 7, zone: "cut", needs_text: "1 point from the final" },
    { rank: 6, name: "Player Three", points: 6, zone: "out", needs_text: "2 points from the final" },
  ] }], // prettier-ignore
  finalists: ["building", { cards: CARDS }],
  champion: ["after", { card: CARDS[0], photo_url: PORTRAIT }],
};
const KICKERS = {
  last_call: "Last call",
  lobby: "Lobby open",
  teams: "Teams revealed",
  called: "Match called",
  live: "Live now",
  scoring: "Scoring",
  reveal: "Results",
  race: "Race to the final",
  finalists: "The finalists",
  champion: "Champion",
};

export const TOURNEY_VIEWS = Object.keys(PHASES).map((kind) => `tourney-${kind.replace("_", "-")}`);

/** What each view draws before its shot: the phase's own section on the hero. */
export const TOURNEY_DRAWN = Object.fromEntries(
  Object.keys(PHASES).map((kind) => [
    `tourney-${kind.replace("_", "-")}`,
    `.canccu-region--hero .canccu-widget__tourney--${kind.replace("_", "-")}`,
  ]),
);

export function withTourney(view) {
  const kind = Object.keys(PHASES).find((k) => view === `tourney-${k.replace("_", "-")}`);
  const [hype, own] = PHASES[kind];
  return (s) => {
    // The last call's QR: the hub QR the server drew for the zone's venue rail stands in for the
    // sign-up page's, as the stack has no tournament to point at.
    const hub = s.regions.flatMap((r) => r.widgets).find((w) => w.widget === "qr")?.view;
    const session = kind === "finalists" || kind === "champion" ? FINAL : SESSION;
    const content = {
      kind,
      look: kind.replace("_", "-"),
      hype,
      kicker: KICKERS[kind],
      title: session.name,
      game_name: "Demo Game",
      session,
      [kind]: own,
      qr: kind === "last_call" && hub ? { url: hub.url, label: "Sign up", image_url: hub.image_url } : null, // prettier-ignore
    };
    const claim = {
      override_id: `tournament:${session.id}:${kind}`,
      hidden: false,
      role: "hero",
      rank: 50,
      template: "tournament",
      content,
      steps: null,
      sound: null,
      on_end: "resume",
      starts_at: session.starts_at,
      ends_at: null,
      expires_at: null,
    };
    const regions = s.regions.map((r) => (r.role === "hero" ? { ...r, claim } : r));
    return { ...s, regions };
  };
}

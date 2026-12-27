// The evening's stories (#950; sheet 24's Evening views, sheet 27's hype curve), handed to the main
// zone's Pulse as screens.mjs hands its other views: each story in the hero, as the hype curve
// draws it while a session is live or just over, and in the rail, the small box of the hours
// between. Each view puts two stories on the screen, one type per box (the player shows a type in
// one box only). The views are as src/compose/show.ts hands them, written out, as the stack runs no
// TypeScript, in English and in Finnish for the Finnish shots (#1648); test/compose-show-finnish.test.ts
// holds both equal to what compose hands from the tournament's read.

const entry = (widget, view) => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 3600,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

const card = (name, headline, points, badges, place, session, points_word) => ({
  name,
  initial: name[0],
  headline,
  badges: badges.map((text) => ({ text })),
  points,
  best: { place, session },
  photo_url: null,
  points_word,
});

export const STORIES = {
  player_spotlight: {
    title: "Spotlight",
    cards: [card("Kestrel", "3 podiums in a row", 14, ["Podium ×5", "First win", "Win streak ×2"], "1st", "Demo Racer", "season points")], // prettier-ignore
  },
  stat_highlight: {
    title: "Tonight's numbers",
    cards: [{ stat: "kills", title: "Most kills tonight", name: "Nova", initial: "N", value: 24, text: "24 kills", session: "Demo Arena 5v5", lead: "", unit: "kills" }], // prettier-ignore
  },
  rivalry: {
    title: "Rivalry",
    a: { name: "Kestrel", initial: "K", wins: 2 },
    b: { name: "Juno", initial: "J", wins: 2 },
    played: 4,
    text: "2–2 tonight",
  },
  climber: {
    title: "Biggest climber",
    name: "Player Nine",
    initial: "P",
    before: 9,
    after: 4,
    delta: 5,
    points: 9,
    text: "9th → 4th tonight",
  },
  session_recap: {
    title: "Recap",
    session: { id: "ts_demo", name: "Demo Arena 5v5" },
    winner: "Nova",
    podium: [
      { place: "1st", name: "Nova", initial: "N", points: 6 },
      { place: "2nd", name: "Kestrel", initial: "K", points: 4 },
      { place: "3rd", name: "Juno", initial: "J", points: 3 },
    ],
    awards: [{ text: "MVP · Nova +2" }],
    stat: { text: "Most kills: Nova · 24" },
  },
  best_moments: {
    title: "Best moments",
    photo_url: null,
    moments: [{ kind: "winner", kicker: "Demo Arena 5v5", headline: "Nova takes 1st", name: "Nova", initial: "N", winner: true }], // prettier-ignore
  },
};

/** The same in a Finnish event (#1648): Screen's catalog says each, the names stay. */
export const STORIES_FI = {
  player_spotlight: {
    title: "Valokeilassa",
    cards: [card("Kestrel", "3 palkintopallia putkeen", 14, ["Palkintopalli ×5", "Ensimmäinen voitto", "Voittoputki ×2"], "1.", "Demo Racer", "kauden pistettä")], // prettier-ignore
  },
  stat_highlight: {
    title: "Illan luvut",
    cards: [{ ...STORIES.stat_highlight.cards[0], title: "Illan eniten tappoja", text: "24 tappoa", unit: "tappoa" }], // prettier-ignore
  },
  rivalry: { ...STORIES.rivalry, title: "Rivaalit", text: "2–2 tänä iltana" },
  climber: { ...STORIES.climber, title: "Suurin nousija", text: "9. → 4. tänä iltana" },
  session_recap: {
    ...STORIES.session_recap,
    title: "Kooste",
    podium: STORIES.session_recap.podium.map((p, i) => ({ ...p, place: `${String(i + 1)}.` })),
    stat: { text: "Tapot: Nova · 24" },
  },
  best_moments: {
    ...STORIES.best_moments,
    title: "Parhaat hetket",
    moments: [{ ...STORIES.best_moments.moments[0], headline: "Nova voitti" }],
  },
};

/** Each view: the story in the hero, then the one in the rail. */
export const SHOW_HANDS = {
  "show-spotlight": ["player_spotlight", "stat_highlight"],
  "show-recap": ["session_recap", "rivalry"],
  "show-moments": ["best_moments", "climber"],
  "show-spotlight-rail": ["climber", "player_spotlight"],
};

export const SHOW_VIEWS = Object.keys(SHOW_HANDS);

/** What each view draws before its shot: the hero's story (the rail's: SHOW_CHECKS). */
export const SHOW_DRAWN = Object.fromEntries(
  SHOW_VIEWS.map((view) => [view, `.lanstage-region--hero > .lanstage-widget--${SHOW_HANDS[view][0]} .lanstage-widget__title`]), // prettier-ignore
);

/**
 * No word of a story cut or past its box: no text running past its element's edge, nothing below
 * the box's foot, and a dealt card on (tourney-motion.ts). Run once the stories are in.
 */
async function storiesWhole(page, rail) {
  await page.waitForSelector(`.lanstage-region--rail > .lanstage-widget--${rail} .lanstage-widget__title`); // prettier-ignore
  // A deck's card is dealt on the player's next second.
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".lanstage-widget__show-deck")].every((d) => d.querySelector(".lanstage-is-on")),
  ); // prettier-ignore
  const cut = await page.$$eval("[class*='lanstage-widget__show-'], [class*='lanstage-widget__tourney-']", (els) =>
    els
      .filter((el) => {
        const box = el.closest(".lanstage-region");
        if (box === null || el.closest("[hidden]")) return false;
        const s = getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden") return false;
        if (el.closest(".lanstage-widget__show-deal:not(.lanstage-is-on)")) return false;
        const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== "");
        if (!text) return false;
        return (
          el.scrollWidth > el.clientWidth + 1 ||
          el.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom + 1
        );
      })
      .map((el) => `${el.className}: ${el.textContent.trim()}`),
  ); // prettier-ignore
  if (cut.length > 0) throw new Error(`a story's text cut: ${cut.join("; ")}`);
}

/** What each view checks once it has settled, before its shot. */
export const SHOW_CHECKS = Object.fromEntries(
  SHOW_VIEWS.map((view) => [view, (page) => storiesWhole(page, SHOW_HANDS[view][1])]),
);

export function withShow(view, lang = "en") {
  const [hero, rail] = SHOW_HANDS[view];
  const stories = lang === "fi" ? STORIES_FI : STORIES;
  return (s) => ({
    ...s,
    regions: s.regions.map((r) => {
      const type = r.role === "hero" ? hero : r.role === "rail" ? rail : null;
      return type === null
        ? r
        : { ...r, claim: null, widgets: [entry(type, stories[type])], order: [0] };
    }),
  });
}

// The screens' Finnish views (#1606, its acceptance criteria): views of the English run taken again
// in a Finnish event (finnish-shots.mjs), each `[theme, view, size, how, layout]`, `how` naming the
// way the English run takes it (screens.mjs). No imports: the shot plan reads this in plain Node.
const HD = [1920, 1080];
const UPRIGHT = [1080, 1920];

export const FINNISH_VIEWS = [
  // Synthwave first, so the run ends on the default theme as its English part does.
  ...["synthwave", "default"].flatMap((theme) => [
    [theme, "pulse", HD, "pulse"],
    [theme, "dashboard", HD, "layout", "dashboard"],
    [theme, "hero", HD, "layout", "hero"],
    // Handed without the Finnish event's crew message, as the English one draws it (finnish-shots.mjs).
    [theme, "ambient", HD, "ambient"],
  ]),
  ["synthwave", "tourney-last-call-final", HD, "handed"],
  ["default", "pulse-tourney-hero-live", HD, "layout", "pulse"],
  // The solo final's winner on an upright screen, the one upright view.
  ["default", "pvb-tourney-08s1-reveal-final-winner", UPRIGHT, "layout", "pulse"],
  ["default", "claim-food-open-long", HD, "food"],
  ["default", "ann-important-hero", HD, "announce"],
  ["default", "pairing", HD, "pairing"],
  // The evening's stories (#1648), all six in three views, handed in Finnish as compose says them.
  ...["show-spotlight", "show-recap", "show-moments"].map((view) => [
    "default",
    view,
    HD,
    "handed",
  ]),
];

/** `theming-<theme>-screen-<view>-fi-<w>x<h>`: a view's Finnish shot beside its English one. */
export const finnishName = (name) => name.replace(/-(\d+x\d+)$/, "-fi-$1");

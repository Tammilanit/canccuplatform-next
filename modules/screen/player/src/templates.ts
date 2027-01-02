/**
 * The player's own template for every widget and claim template, in the same tree theming serves
 * (contracts/theming.md, The parsed tree), so a theme's template replaces one of them one for one
 * (plan S5). They read only the fields the screen contract documents for each type.
 */
import type { TreeNode } from "./tree.js";
import { ANNOUNCEMENT } from "./announce-template.js";
import { GAMES_TEMPLATES } from "./templates-games.js";
import { ACTIVITY_GRAPH, GRAPH } from "./templates-graphs.js";
import { LIVING_TEMPLATES, PAGES } from "./templates-living.js";
import { POP_TEMPLATES, PRINT } from "./templates-pops.js";
import { SHOW_TEMPLATES } from "./templates-show.js";
import { FINALS_TEMPLATES } from "./templates-finals.js";
import { FINALS_CARD_TEMPLATES } from "./templates-finals-card.js";
import { FINALS_CHAMPION_TEMPLATES } from "./templates-finals-champion.js";
import { TOURNEY_TEMPLATES } from "./templates-tourney.js";
import { THEME_BAND, el, f, img, not, sec, t, title, trend, w } from "./tree-build.js";
import type { ScreenKey } from "./words.js";

/** A QR widget's own code: the view-model is the QR itself. */
const OWN_QR: TreeNode[] = [
  el("figure", "qr", [img("image_url", "code"), el("figcaption", "caption", [f("label")])]),
];
/** The QR handoff any widget may carry (contracts/screen.md, QR handoff). */
const QR: TreeNode = sec("qr", ...OWN_QR);

// The tree has no `{{.}}` (theming's names are `a.b` only), so no template can show a list of plain
// strings: the `names` and `voice_channels` lists stay off the defaults.
// A row carries both its end and its start: the look shows the end on a now row and the start on a
// next or delayed row (rail.css), since a template cannot branch on a field's value.
const AGENDA_ROW = el(
  "li",
  null,
  [
    // The weekday over the first item of a new day (run-of-show.ts, the player's; frame r2-10c).
    sec("day_heading", el("span", "day", [f("day_heading")])),
    el("span", "state", [f("state_text")]),
    el("strong", "name", [f("name")]),
    sec("ends_text", el("span", "until", [w("agenda.until"), t(" "), f("ends_text")])),
    el("span", "starts", [f("starts_text")]),
    sec("location", el("span", "where", [f("location")])),
    el("span", null, [t("+"), f("delay_minutes"), t(" min")], {
      class: [t("lanstage-widget__delay lanstage-widget__delay--"), f("state")],
    }),
    // "in 12 min": left empty, the player counts it (widget.ts, fillCountdowns); only the run of
    // show's next-item card draws it (run-of-show.css).
    sec("starts_at", el("time", "in", [], { datetime: [f("starts_at")] })),
  ],
  { class: [t("lanstage-widget__row lanstage-widget__row--"), f("state")] },
);

/**
 * A number with its trend, its label under it and, where it has one, the day's peak under that,
 * as sheet 10's Right now draws it. An absent number draws nothing, not an empty label.
 */
const stat = (
  field: string,
  label: ScreenKey,
  peak?: string,
  mod?: string,
  mark?: TreeNode,
): TreeNode =>
  // prettier-ignore
  sec(
    field,
    el("li", mod === undefined ? "stat" : null, [
      el("strong", "big", [f(field), trend(`${field}_trend`)]),
      el("span", "meta", [w(label)]),
      ...(peak === undefined
        ? []
        : [sec(peak, el("span", "peak", [w("stats.peak"), t(" "), f("count"), t(" · "), f("time_text")]))]),
      ...(mark === undefined ? [] : [mark]),
    ], mod === undefined ? {} : { class: [t(`lanstage-widget__stat lanstage-widget__stat--${mod}`)] }), // prettier-ignore
  );

/** A photo with its caption, as a tile of the wall and as the pop over it. */
const PHOTO: TreeNode[] = [
  img("url", "image", [f("caption")]),
  el("figcaption", "caption", [f("caption"), sec("author_name", t(" · "), f("author_name"))]),
];

/**
 * A bar that fills as `field`'s time comes near, over the last `span` seconds (widget.ts,
 * fillCountdowns): a countdown's last hour. A template may hold no `data-` attribute (theming.md,
 * Widget templates), so the span travels in the class.
 */
const bar = (field: string, span: number): TreeNode =>
  el("time", null, [], {
    class: [t(`lanstage-widget__bar lanstage-widget__bar--${String(span)}s`)],
    datetime: [f(field)],
  });

/**
 * A check-in code's bar, over one rotation period. The period is an event setting (15–120 s,
 * notify.md, Settings) the view does not carry, but a code is valid for its own period and the
 * next (notify.openapi.yaml, CheckInCodeNow), so the bar holds `valid_until` in a child and the
 * span is `valid_until − rotates_at`.
 */
const CODE_BAR: TreeNode = sec(
  "rotates_at",
  sec(
    "valid_until",
    el("time", "bar", [el("time", "bar-end", [], { datetime: [f("valid_until")] })], {
      datetime: [f("rotates_at")],
    }),
  ),
);

/** One of "Today in numbers" (sheet 13): the number big, what it counts under it. */
const figure = (field: string, label: TreeNode[]): TreeNode =>
  el("li", "figure", [el("strong", "big", [f(field)]), el("span", "label", label)]);

/** A crew moment says it is from the crew and never who (Moments' spotlight, L15). */
const FROM_CREW: TreeNode = sec("from_crew", el("p", "kicker", [w("label.from_crew")]));

export const DEFAULT_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  // The header's schedule chips (#1088) before the date and time; header-chips.ts shows two.
  clock: [
    sec(
      "chips",
      el(
        "span",
        null,
        [
          el("span", "chip-label", [f("label")]),
          // Words that take turns in one chip (Finals' sign-up, #1730): header-chips.ts shows one.
          el("strong", "chip-text", [
            f("text"),
            // A turn's short form shows where the long one has no room (Join: /finals).
            sec("turns", el("span", "chip-turn", [el("span", "chip-long", [f("text")]), sec("short", el("span", "chip-short", [f("short")]))])), // prettier-ignore
          ]),
          sec("time", el("span", "chip-time", [f("time")])),
          sec("detail", el("span", "chip-detail", [t("· "), f("detail")])),
        ],
        // The kind as a class too: the tree draws no `data-` attribute (tree.ts ATTRS).
        { class: [t("lanstage-widget__chip lanstage-widget__chip--"), f("kind")], "data-kind": [f("kind")] }, // prettier-ignore
      ),
    ),
    el("p", "meta", [f("date")]),
    el("time", "big", [f("time")], { datetime: [f("iso")] }),
  ],
  // Each row is labelled (NOW, NEXT), so "Now and next" above them would say it twice. While no
  // row runs now, the box's heading says what it holds ("Coming next", the PO's of #918) and the
  // Dashboard's look drops each row's NEXT (dashboard.css); elsewhere the heading stays out.
  agenda_now: [
    // `__heading` is this template's own: a theme's template keeps its `__title` (rail.css).
    sec(
      "heading",
      el("p", "title", [f("heading")], {
        class: [t("lanstage-widget__title lanstage-widget__heading")],
      }),
    ),
    // `day` is the player's (run-of-show.ts): the short schedule after the next item's card, only
    // in a box with both pages.
    el("ul", "body", [sec("items", AGENDA_ROW), sec("day", AGENDA_ROW)]),
    QR,
    PAGES,
  ],
  // `starts_text`, `location` and `delay_minutes` are the player's (hero-rail.ts): the countdown's
  // view-model has only the target, so the player adds what the rail's row of the same item says.
  // `next_up` is the player's too (screen.ts, idleOf): only the idle `next` countdown is surely the
  // next item; a widget's countdown may count to any item, and a claim's to anything.
  // The Pulse hero (contracts/screen.md, The Pulse hero; sheets 9–10): a hero that holds a later
  // item than the next one (it has a `chip`) says "Tonight", the game's art is a band with its
  // name, and the chip counts down to what comes first, with the countdown's spotlight.
  countdown: [
    sec(
      "game",
      sec(
        "cover_url",
        el("div", "band", [img("cover_url", "band-image"), el("p", "band-name", [f("name")])]),
      ),
      not("cover_url", THEME_BAND),
    ),
    not("game", THEME_BAND),
    sec("chip", el("p", "kicker", [w("countdown.tonight")])),
    not("chip", sec("next_up", el("p", "kicker", [w("countdown.next_on_stage")]))),
    // Tonight's highlight (sheet 13) says so also when it is the next item.
    not("chip", not("next_up", sec("highlight", el("p", "kicker", [w("countdown.tonight")])))),
    // A session cancelled or postponed a moment ago, struck through over the next (#1495, E8).
    sec("struck", el("p", "struck", [el("span", "struck-name", [f("label")]), t(" · "), el("span", "struck-state", [f("state_text")])])), // prettier-ignore
    el("p", "headline", [f("label")]),
    el("p", "when", [
      sec("starts_text", el("span", "starts", [f("starts_text")])),
      sec("location", el("span", "where", [f("location")])),
      // The word one or many from compose (#1648); a view without it, the catalog's.
      sec("teams_left", el("span", "teams", [f("teams_left"), t(" "), sec("teams_left_word", f("teams_left_word")), not("teams_left_word", w("countdown.teams_left"))])), // prettier-ignore
      sec("players", el("span", "teams", [f("players"), t(" "), sec("players_word", f("players_word")), not("players_word", w("countdown.players"))])), // prettier-ignore
      sec(
        "delay_minutes",
        el("span", null, [t("+"), f("delay_minutes"), t(" min")], {
          class: [t("lanstage-widget__delay lanstage-widget__delay--delayed")],
        }),
      ),
    ]),
    sec("description", el("p", "description", [f("description")])),
    sec(
      "chip",
      el("p", "chip", [
        el("span", "chip-label", [f("label"), t(" "), w("countdown.chip_in")]),
        el("time", "chip-time", [], { datetime: [f("target_at")] }),
      ]),
    ),
    el("p", "count", [
      w("countdown.starts_in"),
      t(" "),
      el("time", "big", [], { datetime: [f("target_at")] }),
    ]),
    bar("target_at", 3600),
  ],
  bracket: [
    FROM_CREW,
    title("title"),
    sec("session", el("p", "meta", [f("game_name")])),
    el("ul", "body", [
      sec(
        "matches",
        el(
          "li",
          null,
          [
            el("span", "state", [f("label")]),
            sec("teams", el("strong", "name", [f("name")])),
            sec("results", el("span", "meta", [f("rank"), t(". "), f("points")])),
          ],
          { class: [t("lanstage-widget__row lanstage-widget__row--"), f("state")] },
        ),
      ),
    ]),
    QR,
  ],
  leaderboard: [
    FROM_CREW,
    title("title"),
    // A correction, quietly (#1495, E7): the kit's small chip for a minute beside the heading, or
    // a muted line under it (corrected-chip.ts); no story and no sound.
    sec("corrected", el("p", null, [w("leaderboard.corrected")], { class: [t("lanstage-widget__corrected lanstage-chip")] })), // prettier-ignore
    el("ol", "body", [
      sec(
        "rows",
        el("li", "row", [
          el("span", "state", [f("rank")]),
          el("strong", "name", [f("name")]),
          el("span", "meta", [f("points")]),
        ]),
      ),
    ]),
  ],
  // The wall (change 6): five tiles, the lead first (wall.css draws it large); a new photo pops
  // over the whole box while `featured`.
  photo: [
    FROM_CREW,
    el("div", "wall", [sec("tiles", el("figure", "tile", PHOTO))]),
    // A new photo pops as the frame's print over the whole wall (#1184, r5-05).
    sec("featured", el("figure", "pop", PRINT)),
  ],
  announcement: ANNOUNCEMENT,
  ticker: [
    el("p", "label", [
      sec("updated", w("label.updated")),
      // The span lets the look colour an urgent label (claims.css), as a template cannot test a value.
      not(
        "updated",
        sec("urgent", el("span", "urgent", [w("label.urgent")])),
        not("urgent", w("label.info")),
      ),
    ]),
    el("p", "line", [f("text")]),
  ],
  qr: OWN_QR,
  checkin_qr: [...OWN_QR, CODE_BAR],
  venue_info: [
    el("ul", "body", [
      sec(
        "wifi",
        el("li", "row", [
          el("span", "state", [t("Wi-Fi")]),
          el("strong", "name", [f("ssid")]),
          sec(
            "password",
            el("span", null, [f("password")], {
              class: [t("lanstage-widget__meta lanstage-widget__password")],
            }),
          ),
          not("password", el("span", "meta", [w("venue.password_on_hub")])),
          sec("note", el("span", "meta", [f("note")])),
        ]),
      ),
    ]),
    sec("has_floor_plan", el("p", "meta", [w("venue.floor_plan_on_hub")])),
    QR,
  ],
  today_numbers: [
    title("title"),
    el("p", "meta", [f("day_text"), t(", "), w("numbers.so_far")]),
    el("ul", "figures", [
      // The bot gives no 24-hour total, so the hours are the event's window, as they say (#1496).
      sec("hours_played", figure("hours_played", [w("numbers.hours_played")])),
      sec("online_peak", figure("count", [w("numbers.online_peak_at"), t(" "), f("time_text")])),
      sec("photos", figure("photos", [w("numbers.photos")])),
    ]),
    GRAPH,
  ],
  activity_graph: ACTIVITY_GRAPH,
  // Right now (sheet 10); `still` is Ambient's one line, "N still online" (wall.css).
  stats: [
    el("p", "title", [w("stats.title")]),
    el("ul", "stats", [
      // "+12 in 10 min" under the count it is about, in its peak's place (#1497, L6 B; live-marks.css).
      stat("online", "stats.online", "online_peak", undefined, sec("rush", el("span", "live-mark", [f("text")]))), // prettier-ignore
      stat("in_voice", "stats.in_voice", "in_voice_peak"),
      // Notify's count, never dimmed with the bot's late ones (screen.css, #1493).
      stat("checked_in", "stats.checked_in", undefined, "checked-in"),
    ]),
    sec(
      "online",
      el("p", "still", [f("online"), t(" "), w("stats.still_online"), trend("online_trend")]),
    ),
  ],
  match_called: [
    el("p", "title", [w("match.called")]),
    el("p", "big", [f("label")]),
    el("p", "meta", [f("game_name")]),
    el("ul", "body", [sec("teams", el("li", "row", [el("strong", "name", [f("name")])]))]),
  ],
  winner_card: [
    sec("image_url", img("image_url", "image")),
    el("p", "big", [f("title")]),
    // The word one or many from Screen (#1648); a claim composed before it, the old word.
    sec("points", el("p", "meta", [f("points"), t(" "), sec("points_word", f("points_word")), not("points_word", w("winner.points"))])), // prettier-ignore
  ],
  sting: [sec("image_url", img("image_url", "image")), el("p", "big", [f("text")])],
  // A storyboard's message card (SL3, #114): a big title, a subtitle, an image and a QR.
  title_card: [
    sec("image_url", img("image_url", "image")),
    title("title"),
    el("p", "body", [f("subtitle")]),
    QR,
  ],
  // The name is written out beside the image, so the image's `alt` stays empty.
  logo: [
    sec("url", img("url", "image")),
    el("p", "name", [f("name")]),
    sec("zone_name", el("p", "zone", [f("zone_name")])),
  ],
  ...GAMES_TEMPLATES,
  ...LIVING_TEMPLATES,
  ...POP_TEMPLATES,
  ...TOURNEY_TEMPLATES,
  ...SHOW_TEMPLATES,
  ...FINALS_TEMPLATES,
  ...FINALS_CARD_TEMPLATES,
  ...FINALS_CHAMPION_TEMPLATES,
};

interface ThemeTemplate {
  name: string;
  widget: string;
  tree: TreeNode[];
}

const isTemplate = (v: unknown): v is ThemeTemplate => {
  const x = v as Partial<ThemeTemplate> | null;
  return (
    typeof x === "object" &&
    x !== null &&
    typeof x.name === "string" &&
    typeof x.widget === "string" &&
    Array.isArray(x.tree)
  );
};

/**
 * The entry's template when the theme has it for this type, else the theme's template named as the
 * type (it replaces the default), else the default. A template made for another type is never used.
 */
export function templateFor(
  type: string,
  named: string | null,
  themes: unknown,
): readonly TreeNode[] {
  const list = Array.isArray(themes) ? themes.filter(isTemplate) : [];
  const find = (name: string | null) =>
    name === null ? undefined : list.find((x) => x.name === name && x.widget === type);
  return find(named)?.tree ?? find(type)?.tree ?? DEFAULT_TEMPLATES[type] ?? [];
}

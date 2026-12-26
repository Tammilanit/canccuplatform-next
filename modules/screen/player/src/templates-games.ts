/**
 * The boxes of games and voice in the player's default templates (templates.ts): now playing, the
 * top games (#917) and the voice rooms. The server sends up to twelve games; rows-fit.ts draws the
 * rows the box holds and folds the rest into "Other games".
 */
import type { TreeNode } from "./tree.js";
import { DRAIN } from "./templates-window.js";
import { el, f, img, not, sec, t, trend, w } from "./tree-build.js";

/** The QR handoff any widget may carry (contracts/screen.md, QR handoff). */
const QR: TreeNode = sec(
  "qr",
  el("figure", "qr", [img("image_url", "code"), el("figcaption", "caption", [f("label")])]),
);

/**
 * A row's place on its list (contracts/screen.md, Moves on a list; #1030): "new", or ▲ and ▼ with
 * the places; a flat move draws nothing, but Top games' "–" (games.css, #1108).
 */
const MOVE: readonly TreeNode[] = [
  sec(
    "tag",
    el("span", null, [f("tag_text")], {
      class: [t("lanstage-widget__tag lanstage-widget__tag--"), f("tag")],
    }),
  ),
  sec(
    "move",
    el("span", null, [f("moved")], {
      class: [t("lanstage-widget__move lanstage-widget__move--"), f("move")],
    }),
  ),
];

/** Who plays: the letter avatars, the first nicks and "+N" (playing-people.ts). */
const WHO: TreeNode = sec(
  "nicks",
  el("p", "hot-who", [
    el("span", "avatars", [sec("avatars", el("span", "avatar", [f("letter")]))]),
    el("span", "nicks", [f("nicks")]),
    sec("more", el("span", "more", [t("+"), f("more")])),
  ]),
);

/**
 * The hot game (#1265, frames r6-01 and r6-02, the product owner's OK of 2026-12-18): the gold
 * "Hot right now" chip and since when, the name (beside the game's small icon where its large
 * picture is not its ground), the players now with their rise, who plays, the bars of the last
 * 30 minutes, the "Follow it" QR to the game's hub page and the hold's draining bar. Its ground is
 * the card art (widget.ts): the large picture, or the generated art (game-art.ts). In a box too
 * small for the facts and the QR together they take turns as two views (hot-game.css, hot-fit.ts).
 */
const HOT_GAME: readonly TreeNode[] = [
  el("p", "hot-head", [
    el("span", "hot-chip", [w("hot.chip")]),
    // One run of text: two would be cut apart by the ellipsis in a narrow box.
    sec("since_line", el("span", "since", [f("since_line")])),
  ]),
  sec(
    "game",
    el("div", "hot-name", [
      sec("icon_url", img("icon_url", "game-icon")),
      el("p", "hot-title", [f("name")]),
    ]),
  ),
  el("div", "hot-body", [
    el("div", "hot-facts", [
      el("div", "hot-count", [
        el("span", "hot-players", [f("players")]),
        el("p", "hot-now", [
          el("span", "hot-meta", [w("hot.playing_now"), sec("rise", sec("by", el("span", "rise", [f("by")])))]), // prettier-ignore
          sec(
            "rise",
            el("span", "rise-from", [
              w("hot.up_from"),
              t(" "),
              f("from"),
              t(" "),
              w("hot.at"),
              t(" "),
              f("at_text"),
            ]),
          ),
        ]),
      ]),
      WHO,
      el("div", "hot-bars", [
        el("p", "bars-label", [w("hot.bars")]),
        el("p", "bars", [
          sec(
            "bars",
            el("span", null, [], {
              class: [t("lanstage-widget__hot-bar lanstage-widget__hot-bar--"), f("level"), sec("hot", t(" lanstage-widget__hot-bar--hot"))], // prettier-ignore
            }),
          ),
        ]),
      ]),
    ]),
    sec(
      "follow",
      el("figure", "follow", [
        img("image_url", "follow-code"),
        el("figcaption", "follow-label", [f("label")]),
        el("p", "follow-sub", [w("hot.follow_sub")]),
      ]),
    ),
  ]),
  DRAIN,
];

export const GAMES_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  hot_game: HOT_GAME,
  now_playing: [
    el("p", "title", [w("games.playing_title")]),
    // Beside the heading (frames r3-10a, r2-10c): a hero's "5 games · 16 players", a box's
    // "19 playing" (games-banner.css picks one); playing-people.ts words both.
    sec(
      "playing_text",
      el("p", "subtitle", [
        el("span", "total-games", [f("total_text")]),
        el("span", "total-playing", [f("playing_text")]),
      ]),
    ),
    el("ul", "body", [
      sec(
        "games",
        el("li", "row", [
          // The game's own art behind the row: its cover where Screen read one (stage.ts,
          // withGameArt), else the player's own (game-art.ts).
          sec("art_url", img("art_url", "cover")),
          // The hot game's row in gold with a flame (#1265, r6-01; games-banner.css).
          sec("hot", el("span", "hot-flame", [], { "aria-hidden": [t("true")] })),
          el("strong", "name", [f("name")]),
          // "playing" under the count of a banner grown into a hero (frame 10b; games-banner.css).
          // The hot row's rise beside its arrow, the hero's (r6-01's "9 ▲6"; hot-game-follow.css).
          el("span", "meta", [f("players"), trend("trend"), sec("rise_by", el("span", "rise-by", [f("rise_by")])), ...MOVE, el("span", "unit", [w("games.playing")])]), // prettier-ignore
          // Under the name: the grow step's facts, and who plays (playing-people.ts). Each only
          // where the view carries it; the facts draw only in a box with room (games-banner.css).
          sec("facts", el("p", "fact", [f("text")])),
          sec(
            "nicks",
            el("p", "who", [
              el("span", "avatars", [sec("avatars", el("span", "avatar", [f("letter")]))]),
              el("span", "nicks", [f("nicks")]),
              sec("more", el("span", "more", [t("+"), f("more")])),
              // Shown instead where the second nick has no room (who-fit.ts): the first and "+N".
              sec(
                "folded",
                el("span", "who-folded", [
                  el("span", "nicks", [f("nick")]),
                  el("span", "more", [t("+"), f("more")]),
                ]),
              ),
            ]),
          ),
        ]),
      ),
      // The games not listed and the activities that match no game: counted, never named.
      sec(
        "others",
        el(
          "li",
          null,
          [
            el("strong", "name", [w("games.other")]),
            el("span", "meta", [f("players")]),
            // Never drawn (games.css): the games it holds, for rows-fit.ts's "+N more games".
            sec("game_count", el("span", "unlisted", [f("game_count")])),
          ],
          { class: [t("lanstage-widget__row lanstage-widget__row--others")] },
        ),
      ),
    ]),
    // A box drawn while nobody plays says so under its title, never a title alone (#918).
    not("games", not("others", el("p", "empty", [w("games.nobody")]))),
    QR,
  ],
  // The most played games (docs/design/widgets.md; stage.html's Top games, #917): rank, name with
  // its "new" or "rising" tag, the hours with the move since its last place, the leader's art at
  // the box's right (frame r2-10c; games.css).
  top_games: [
    el("p", "title", [w("games.top_title")]),
    // The window beside the heading, at the type scale's meta step (#1030): each row says "h".
    el("p", "subtitle", [w("games.top_last"), t(" "), f("window_hours"), t(" h")]),
    el("ol", "body", [
      sec(
        "games",
        el("li", "row", [
          el("span", "rank", [f("rank")]),
          el("span", "game", [el("strong", "name", [f("name")])]),
          el("span", "meta", [
            f("hours"),
            t(" h"),
            // A game new on the list says so in the move column (#1030); "rising" is the ▲ itself.
            ...MOVE,
            // Hours × players (#987), as "peak: 4 players" (#1030): drawn only where the box has
            // room for it beside the name (data-roomy, fit.ts markWide; games.css).
            sec("peak_text", el("span", "peak", [f("peak_text")])),
          ]),
        ]),
      ),
      // Hours of games that do not fit and of activities never named (player/src/rows-fit.ts).
      sec(
        "others",
        el(
          "li",
          null,
          [el("strong", "name", [w("games.other")]), el("span", "meta", [f("hours"), t(" h")])],
          { class: [t("lanstage-widget__row lanstage-widget__row--others")] },
        ),
      ),
    ]),
  ],
  // Mockup 12's Voice rooms: the busy public rooms, by name with their count; BUSY before the
  // busiest room's count (#1497, L6 B; live-marks.css).
  voice_rooms: [
    el("p", "title", [w("games.voice_title")]),
    el("ul", "body", [
      sec(
        "rooms",
        el("li", "row", [
          el("strong", "name", [f("name")]),
          el("span", "meta", [sec("busy", el("span", "live-mark", [w("games.busy")])), f("member_count"), ...MOVE]), // prettier-ignore
        ]),
      ),
    ]),
  ],
};

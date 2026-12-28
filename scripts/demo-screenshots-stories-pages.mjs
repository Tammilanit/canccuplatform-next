// The page lists of the storyboards' shots (scripts/demo-screenshots-stories.mjs, which takes them):
// the preset picker and the builders, every preset's message step, Premiere, Fire and its inputs,
// On air, a crew photo spotlight and the rounds shot step by step (SEQUENCES), each with what its
// shot waits for, and the dry run's lines of them all.
import { DESK, PHONE } from "./demo-screenshots-shot.mjs";

const SCREEN_VIEW = { width: 1920, height: 1080 };
const SCREEN_4K = { width: 3840, height: 2160 };
const PORTRAIT = { width: 1080, height: 1920 };
export const FILM = new URL("../events/demo/media/demo-film.mp4", import.meta.url);

const shows =
  (text, timeout = 30_000) =>
  async (page) => {
    await page.getByText(text).first().waitFor({ timeout });
    await page.waitForTimeout(1500);
  };
const drawn =
  (selector, timeout = 30_000) =>
  async (page) => {
    await page.locator(selector).first().waitFor({ timeout });
    await page.waitForTimeout(1500);
  };
// The round's step drawn in the preview, as a claim: a step that is no sting or countdown (A match
// is called) otherwise waited on the Pulse's own countdown, which the zone's pool (#923) shows only
// on its turns.
const previewed = async (page) => {
  await page
    .frameLocator("iframe[data-story-preview]")
    .locator(
      ".lanstage-widget--sting, .lanstage-widget--countdown, .lanstage-widget.lanstage-is-claim",
    )
    .first()
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);
};

/** The builder on a phone at one of its tabs (step 4 polish sheet 06). */
const tab = (name) => async (page) => {
  await page.getByRole("tab", { name }).click();
  await page.waitForTimeout(800);
};

export const STORY_PAGES = [
  ["stories-list", "/moments/storyboards", DESK],
  ["stories-list-phone", "/moments/storyboards", PHONE, { touch: true }],
  // The catalogue's card grid at 1920 px: 5 columns (amendment 3, sheet 05).
  ["stories-list-1920", "/moments/storyboards", { width: 1920, height: 1080 }],
  [
    "stories-builder",
    "/moments/storyboards?edit=starting_soon",
    DESK,
    { ready: previewed },
  ],
  // Its triggers and Until in words, "A match is called" (#638, P14).
  [
    "stories-builder-match-called",
    "/moments/storyboards?edit=match_called",
    DESK,
    { ready: previewed },
  ],
  // Its step's "Fills with" in the test-fire's sample text (#668, R21).
  [
    "stories-builder-match-called-phone",
    "/moments/storyboards?edit=match_called&step=0",
    PHONE,
    { touch: true, ready: tab("Round") },
  ],
  [
    "stories-builder-phone",
    "/moments/storyboards?edit=starting_soon",
    PHONE,
    { touch: true },
  ],
  [
    "stories-builder-phone-round",
    "/moments/storyboards?edit=starting_soon&step=1",
    PHONE,
    { touch: true, ready: tab("Round") },
  ],
  [
    "stories-builder-phone-preview",
    "/moments/storyboards?edit=starting_soon",
    PHONE,
    { touch: true, ready: tab("Preview") },
  ],
  // A loop: Doors open plays its round every 10 minutes (sheet 05, 3).
  [
    "stories-builder-loop",
    "/moments/storyboards?edit=doors_open&step=1",
    DESK,
    { ready: previewed },
  ],
  [
    "stories-builder-loop-phone",
    "/moments/storyboards?edit=doors_open&step=1",
    PHONE,
    { touch: true, ready: tab("Round") },
  ],
];

/**
 * Each preset (Premiere apart, below), what shows its message step is up, and the run-of-show
 * item a test-fire takes: a kind of the fixture's (the next one), `quiet` (made here), or `any`.
 */
export const PRESET_SHOTS = [
  ["doors_open", shows("Welcome to"), "doors"],
  // The step's countdown, not the Pulse's own (the book's R21 caught the sting).
  [
    "starting_soon",
    drawn(".lanstage-widget--countdown.lanstage-is-claim"),
    "tournament",
  ],
  // A test-fire fills the match it lacks with sample text, never "Match called:" alone (#668, R21).
  ["match_called", shows("Semi-final 1")],
  ["champion", shows("Our champion")],
  // The card, not "Tonight on stage" on the Pulse (the book's R21).
  ["midnight", drawn(".lanstage-region--_full > .lanstage-widget--title_card")],
  ["meal_served", shows("is served"), "meal"],
  ["quiet_hours_soon", shows("Quiet hours from"), "quiet"],
  ["good_morning", shows("Today at"), "quiet"],
  ["checkin_open", shows("Check in for")],
  ["closing_time", shows("ends at")],
  ["arrival_checkin", drawn(".lanstage-widget--qr"), "doors"],
  ["hot_game", shows("is hot")],
  ["record_crowd", shows("of us online")],
  ["sponsor_thanks", shows("Thanks to our sponsors")],
  ["prize_draw", shows("Prize draw at"), "any"],
  ["group_photo", shows("Group photo"), "any"],
  ["venue_info", shows("Venue info")],
  ["stage_break", shows("Back at"), "tournament"],
  ["round_start", shows("starts now")],
  ["champion_replay", shows("Our champion")],
];
const screen = (name, ready) => [
  `stories-screen-${name.replace(/_/g, "-")}`,
  "/screen/zones/main",
  SCREEN_VIEW,
  { fullPage: false, ready, readable: true },
];
export const PRESET_PAGES = PRESET_SHOTS.map(([key, ready]) =>
  screen(key, ready),
);
/** Premiere (mockup 22): its builder, then the countdown, the film full screen and the after-card. */
export const PREMIERE_PAGES = [
  [
    "stories-builder-premiere",
    "/moments/storyboards?edit=premiere",
    DESK,
    { ready: previewed },
  ],
  screen("premiere_countdown", drawn(".lanstage-widget--countdown")),
  // After the 30 s countdown the film plays; the after-card follows its 12 s.
  screen("premiere_video", drawn(".lanstage-widget--video video", 45_000)),
  screen("premiere_after", shows("Thanks for watching", 40_000)),
];
/**
 * On air before and after Fire (#638; docs/design/moments-on-air.svg): the Fire… chooser open on
 * the desktop, the phone with crew actions first, then Starting soon fired from the page on its
 * picker's item (the next coming one), with the notice that says when it plays. The phone's
 * "after" opens the page Fire answered with, so it shows the same notice.
 */
export const chooserOpen = async (page) => {
  await page.locator(".moments-fire__chooser > summary").click();
  await page.waitForTimeout(300);
};
export const FIRE_PAGES = [
  ["stories-on-air", "/moments/on-air", DESK, { ready: chooserOpen }],
  ["stories-on-air-before-phone", "/moments/on-air", PHONE, { touch: true }],
  ["stories-on-air-fired", "/moments/on-air", DESK],
  ["stories-on-air-fired-phone", "/moments/on-air", PHONE, { touch: true }],
];
/** Fire with two of the event's own stories that both ask `{place}`: once for each (#646). */
export const INPUT_PAGES = [
  [
    "stories-on-air-fire-inputs",
    "/moments/on-air",
    DESK,
    { ready: chooserOpen },
  ],
];
export const LIVE_PAGES = [
  ["stories-on-air-phone", "/moments/on-air", PHONE, { touch: true }],
];

/** A frame: the selector it waits for, drawn and settled (the step's flash and fade, 600 ms). */
const frame =
  (selector, timeout = 30_000) =>
  async (page) => {
    await page.locator(selector).first().waitFor({ timeout });
    await page.waitForTimeout(900);
  };
const CLAIM = ".lanstage-is-claim";
const FULL = ".lanstage-region--_full >";

/**
 * The rounds shot step by step (#625): `[name, zone, viewport, story, item kind, frames]`. A
 * test round plays no finale, so a frame named `finale` stops it and fires the story by hand on an
 * item that has just started, which goes straight to the finale (R22). Each frame is judged for
 * readability.
 */
export const SEQUENCES = [
  ...[
    ["1080p", SCREEN_VIEW],
    ["4k", SCREEN_4K],
  ].flatMap(([size, viewport]) => [
    [
      `stories-seq-starting-soon-${size}`,
      "main",
      viewport,
      "starting_soon",
      "tournament",
      [
        ["1-sting", frame(`.lanstage-widget--sting${CLAIM}`)],
        ["2-countdown", frame(`.lanstage-widget--countdown${CLAIM}`)],
        [
          "3-finale",
          frame(`.lanstage-step--flash.lanstage-widget--title_card${CLAIM}`),
        ],
      ],
    ],
    [
      `stories-seq-doors-open-${size}`,
      "main",
      viewport,
      "doors_open",
      "doors",
      [
        ["1-sting", frame(`.lanstage-widget--sting${CLAIM}`)],
        // The event's name filled on the first fire (A5, R19).
        ["2-welcome", frame(`${CLAIM} :text("Welcome to Demo Event")`)],
        ["3-title", frame(`${CLAIM} :text("Wi-Fi and venue info")`, 40_000)],
        // The code drawn, not a white square (R20).
        [
          "4-qr",
          frame(
            `.lanstage-widget--qr${CLAIM} img[src^="data:image/svg"]`,
            40_000,
          ),
        ],
      ],
    ],
  ]),
  [
    "stories-seq-midnight-1080p",
    "main",
    SCREEN_VIEW,
    "midnight",
    undefined,
    [
      ["1-countdown", frame(`${FULL} .lanstage-widget--countdown`)],
      ["2-sting", frame(`${FULL} .lanstage-widget--sting`)],
      ["3-card", frame(`${FULL} .lanstage-widget--title_card`)],
    ],
  ],
  [
    "stories-seq-midnight-portrait",
    "entrance",
    PORTRAIT,
    "midnight",
    undefined,
    [
      ["1-countdown", frame(`${FULL} .lanstage-widget--countdown`)],
      ["2-sting", frame(`${FULL} .lanstage-widget--sting`)],
      ["3-card", frame(`${FULL} .lanstage-widget--title_card`)],
    ],
  ],
];

/** A crew photo spotlight on the main hall (R2; sheets 07 B, 08 1 and 10), at 1080p and 4K. */
export const PHOTO_PAGES = [
  ["1080p", SCREEN_VIEW],
  ["4k", SCREEN_4K],
].map(([size, viewport]) => [
  `stories-screen-crew-photo-${size}`,
  "/screen/zones/main",
  viewport,
  {
    fullPage: false,
    ready: frame(`.lanstage-widget--photo${CLAIM} img`),
    readable: true,
  },
]);

/** The dry run's lines. */
export function storiesListed(at) {
  return [
    [STORY_PAGES, "the preset picker and the builder"],
    [PRESET_PAGES, "a preset's message step, test-fired on the main hall"],
    [PREMIERE_PAGES, "Premiere on the demo event, its builder and its steps"],
    [FIRE_PAGES, "On air before and after Starting soon fired from the page"],
    [INPUT_PAGES, "Fire's inputs, each under the story that asks it"],
    [LIVE_PAGES, "a live loop with Stop loop"],
    [PHOTO_PAGES, "a crew photo spotlight"],
  ]
    .flatMap(([pages, how]) =>
      pages.map(
        ([name, path, { width, height }]) =>
          `  ${name}.png  ${at(path)}  (${width}×${height}, ${how})`,
      ),
    )
    .concat(
      SEQUENCES.flatMap(([name, zone, { width, height }, key, , frames]) =>
        frames.map(
          ([suffix]) =>
            `  ${name}-${suffix}.png  ${at(`/screen/zones/${zone}`)}  (${width}×${height}, ${key} test-fired, step by step)`,
        ),
      ),
    );
}

/** One round on the main hall, silent; Moments learns a new item from the agenda's event, so a
 * test-fire that names one is asked again for a few seconds until Moments knows it. */

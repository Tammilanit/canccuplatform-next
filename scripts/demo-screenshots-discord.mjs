// The Discord page's shots of the front pass (#765; scripts/demo-screenshots-front.mjs), beside
// mockups 02 to 04, 06, 13 and 15 of the step 6 brief, against the fake Discord: the setup on
// demo-two, which has no server; the archived event's page; then the demo event's tabs, bound by
// demo-screenshots-front.sql to the guild the run made, each change made through the page. Each
// state is shot at both widths (the step 6 screenshot book, #874), but the phone's tab menu. The
// step 6 gate's polish (#876) takes O1, O3, O4, O7, O8 and P1 of its book again.
const UNBOUND = "demo-two.localhost";
const SHARED_BOT = "100000000000000002"; // deploy/compose.ci.yml
// Add to Discord opens Discord's install page for the shared bot with a fresh state; the page is
// stood in for here, since a browser on the stack cannot open the fake's.
const addToDiscord = async (page) => {
  let asked = "";
  await page.route(/\/oauth2\/authorize\?/, (route) => {
    asked = route.request().url();
    return route.fulfill({ contentType: "text/html", body: "<p>Discord</p>" });
  });
  await Promise.all([
    page.waitForURL(/\/oauth2\/authorize\?/),
    page.click("text=Add to Discord"),
  ]);
  const query = new URL(asked).searchParams;
  if (query.get("client_id") !== SHARED_BOT || !query.get("state"))
    throw new Error("Add to Discord opened no install page of the shared bot");
  await page.goBack();
};
// A change through the contract's API, then the page with its answer.
// `asks`: the change asks on the page first (#1603), answered with its act button.
const change = (button, done, asks = false) => async (page) => {
  // Caught here so a failed click is the error reported, not a stray rejection.
  const went = page.waitForURL(new RegExp(`done=${done}`)).catch((err) => err);
  await page.click(`button:has-text("${button}")`);
  if (asks) await page.click('.lanstage-ask [data-ask-answer="act"]');
  const result = await went;
  if (result instanceof Error) throw result;
};
const openTabMenu = (page) => page.click(".bot-tabmenu summary");
// The demo stack is a dev host: its Overview lists who gets DMs (#1038). One id added there.
const addToDmAllowlist = async (page) => {
  await page.fill(".bot-dms__add input.lanstage-input", "100000000000000901");
  await Promise.all([
    page.waitForURL(/done=dms_listed/),
    page.click('.bot-dms__add button:has-text("Add")'),
  ]);
};

// Each pass starts the Finals tab unconnected, as the pass before found it (the API's DELETE).
const disconnectFinals = async (page) => {
  await page.evaluate(() => fetch("/api/bot/finals/connection", { method: "DELETE" }));
  await page.reload();
};
// Connects the demo's feed through the tab's own form: the test runs, then the first read.
const connectFinals = async (page) => {
  await page.fill('input[name="address"]', "https://finals.demo.test");
  await page.fill('input[name="key"]', "demo-finals-key");
  await Promise.all([page.waitForURL(/done=finals_saved/), page.click('button:has-text("Test and save")')]);
};

/** The shots, in the front pass's form; `DESK` and the rest are the pass's own. */
export const discordShots = ({ DESK, PHONE, ARCHIVED, EVENT_ADMIN }) => [
  [
    "discord-setup",
    "/bot/",
    DESK,
    { host: UNBOUND, text: "Which bot speaks for", act: addToDiscord },
  ],
  [
    "discord-setup-phone",
    "/bot/",
    PHONE,
    { host: UNBOUND, text: "Add it to your server" },
  ],
  [
    "discord-bind-refused",
    "/bot/?bind=manage_server_required",
    DESK,
    { host: UNBOUND, text: "You need Manage Server there" },
  ],
  [
    "discord-bind-refused-phone",
    "/bot/?bind=manage_server_required",
    PHONE,
    { host: UNBOUND, text: "You need Manage Server there" },
  ],
  // The one-token rule (#1071, ADR 0033): an own token another bot still runs on is refused.
  ...[DESK, PHONE].map((viewport) => [
    `discord-token-in-use${viewport === PHONE ? "-phone" : ""}`,
    "/bot/?error=token_in_use",
    viewport,
    { host: UNBOUND, text: "Another bot still runs on that token" },
  ]),
  // The archived event leads on to the next one (#876, O8): Clone into the next event.
  ...[DESK, PHONE].map((viewport) => [
    `discord-archived${viewport === PHONE ? "-phone" : ""}`,
    "/bot/",
    viewport,
    { host: ARCHIVED, text: "Clone into the next event" },
  ]),
  // An address no event holds: the page in words, not the kit's JSON (#888).
  ...[DESK, PHONE].map((viewport) => [
    `discord-no-event${viewport === PHONE ? "-phone" : ""}`,
    "/bot/",
    viewport,
    {
      cookie: null,
      host: "no-event.localhost",
      status: 404,
      text: "nothing at this address",
    },
  ]),
  // The Channels list (#876, item 9), both before Create the N missing makes them.
  ...[DESK, PHONE].map((viewport) => [
    `discord-channels-missing${viewport === PHONE ? "-phone" : ""}`,
    "/bot/channels?setup=1",
    viewport,
    { text: "pick one, or let the bot make them" },
  ]),
  // Without script a change cannot be sent (#1353): the page says so once, its controls inert.
  ...[DESK, PHONE].map((viewport) => [
    `discord-no-script${viewport === PHONE ? "-phone" : ""}`,
    "/bot/channels?setup=1",
    viewport,
    { script: false, text: "This page needs JavaScript to save changes." },
  ]),
  [
    "discord-channels",
    "/bot/channels",
    DESK,
    {
      text: "Everything is set",
      act: change("Create the", "made"),
    },
  ],
  ["discord-channels-phone", "/bot/channels", PHONE, { text: "Set" }],
  [
    "discord-check",
    "/bot/check",
    DESK,
    { text: "Checked again", act: change("Check again", "checked") },
  ],
  ["discord-check-phone", "/bot/check", PHONE, { text: "to fix" }],
  ...[DESK, PHONE].map((viewport) => [
    `discord-commands${viewport === PHONE ? "-phone" : ""}`,
    "/bot/commands",
    viewport,
    // Its feature switches take the tenants right the event admin holds.
    { cookie: EVENT_ADMIN, text: "Always on" },
  ]),
  ...[DESK, PHONE].map((viewport) => [
    `discord-overview${viewport === PHONE ? "-phone" : ""}`,
    "/bot/",
    viewport,
    { text: "What happened" },
  ]),
  [
    "discord-dm-allowlist",
    "/bot/",
    DESK,
    { text: "only the accounts listed get DMs", act: addToDmAllowlist },
  ],
  [
    "discord-dm-allowlist-phone",
    "/bot/",
    PHONE,
    { text: "Direct messages on this dev host" },
  ],
  [
    "discord-tab-menu-phone",
    "/bot/",
    PHONE,
    { text: "Six cards and what happened", act: openTabMenu },
  ],
  // The Finals tab (#1721; drawings conn-1280 and conn-390): not connected, connected through the
  // demo's feed (events/demo/finals-feed.json), and not answering (a dev stack's ?state=down).
  ...[DESK, PHONE].map((viewport) => [
    `discord-finals-unconnected${viewport === PHONE ? "-phone" : ""}`,
    "/bot/finals",
    viewport,
    { text: "Finals is the mini tourney", act: disconnectFinals },
  ]),
  ["discord-finals", "/bot/finals", DESK, { text: "Connected · checked", act: connectFinals }],
  ["discord-finals-phone", "/bot/finals", PHONE, { text: "Winter Cup" }],
  ...[DESK, PHONE].map((viewport) => [
    `discord-finals-down${viewport === PHONE ? "-phone" : ""}`,
    "/bot/finals?state=down",
    viewport,
    { text: "Not answering since" },
  ]),
  // An app without the players read the match messages need (#1733; a dev stack's ?state=update).
  ...[DESK, PHONE].map((viewport) => [
    `discord-finals-update${viewport === PHONE ? "-phone" : ""}`,
    "/bot/finals?state=update",
    viewport,
    { text: "needs an update before players get theirs" },
  ]),
  // Last: unbinding leaves the demo event as the passes after this one found it.
  [
    "discord-unbound",
    "/bot/",
    DESK,
    {
      text: "The server is disconnected",
      act: change("Disconnect Demo Community", "unbound", true),
    },
  ],
  [
    "discord-unbound-phone",
    "/bot/?done=unbound",
    PHONE,
    { text: "The server is disconnected" },
  ],
];

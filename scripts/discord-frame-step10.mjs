// Step 10's Discord scenes (#1303; scripts/discord-frame.mjs), beside mockup 04 of
// docs/briefs/step-10-admin-operations/: alerts in Discord, each state of frame 04 as the bot's
// own tests recorded it (modules/bot/tests/book_dump.py, run on test_alerts_discord.py and
// test_platform_status.py). Named `pvb-04-<state>`, so a reviewer holds each against its frame.
// The channel, the role's name and who used a command are the frame's labels; the clock is the
// tests' NOW (modules/bot/tests/conftest.py), so "2 minutes ago" reads as the test made it.
//   node scripts/discord-frame.mjs --dumps <dir> --out <dir> --scenes ./discord-frame-step10.mjs
const NOW = "2026-11-27T10:00:00Z";
const ROLES = { "100000000000000777": "Crew on duty" };
const USERS = { "100000000000000902": "Player Two" };
const CREW = "Crew One";

const T = {
  down: "test_a_down_incident_is_one_message_with_buttons_and_the_role",
  acked: "test_an_ack_and_the_recovery_edit_the_same_message",
  reminder: "test_a_reminder_is_a_reply_under_the_message",
  digest: "test_past_ten_new_messages_a_digest_stands_for_the_rest",
  eventStatus:
    "test_status_in_an_event_guild_is_the_event_s_view_for_the_asker_only",
  stackStatus: "test_status_in_the_platform_guild_is_the_stack_s_view",
};

/** The title of the message a reply answers, as the reply's "replying to" line names it. */
const replied = (dump, body) => {
  const id = body.message_reference?.message_id;
  if (!id) return undefined;
  for (const channel of Object.values(dump.json.channels))
    for (const m of channel.messages)
      if (m.id === id) return m.embeds?.[0]?.title ?? m.content ?? "a message";
  throw new Error(`a reply to ${id}, which the record does not hold`);
};

/** The `crew-alerts` channel's versions, each labelled with when it shows. */
const alerts = (dump) =>
  dump.versions("crew-alerts").map(({ body, edit }) => ({
    body,
    time: edit ? "edited in place" : "posted",
    reply: replied(dump, body),
  }));

const scene = (name, tests, steps, channel = "crew-alerts") => ({
  name,
  channel,
  tests,
  now: NOW,
  roles: ROLES,
  users: USERS,
  steps,
});

export const SCENES = [
  // Frame A, Down: the role mentioned, Acknowledge, Mute 1 h and Open in admin.
  scene("pvb-04-down", [T.down], (d) => alerts(d[T.down])),
  // Frame A, Acked and Recovered: the one message, edited in place.
  scene("pvb-04-acked", [T.acked], (d) => alerts(d[T.acked]).slice(0, 2)),
  scene("pvb-04-back", [T.acked], (d) => {
    const all = alerts(d[T.acked]);
    return [all[0], all.at(-1)];
  }),
  // Frame B: a reminder replies under its incident.
  scene("pvb-04-reminder", [T.reminder], (d) => alerts(d[T.reminder])),
  // The cap (O3; frame 04's foot): the tenth new message, then one digest for the rest.
  scene("pvb-04-digest", [T.digest], (d) => {
    const all = alerts(d[T.digest]);
    const digests = all.filter((v) =>
      v.body.embeds?.[0]?.title?.startsWith("More alerts"),
    );
    return [all[9], digests.at(-1)];
  }),
  // Frame D: /platform status, the event's view (private) and the stack's.
  scene(
    "pvb-04-status-event",
    [T.eventStatus],
    (d) => {
      const { body, private: only } = d[T.eventStatus].answer(0);
      return [
        {
          body,
          private: only,
          used: { by: CREW, command: "/platform status" },
        },
      ];
    },
    "crew",
  ),
  scene(
    "pvb-04-status-platform",
    [T.stackStatus],
    (d) => {
      const { body, private: only } = d[T.stackStatus].answer(0);
      return [
        {
          body,
          private: only,
          used: { by: "A superadmin", command: "/platform status" },
        },
      ];
    },
    "platform-alerts",
  ),
];

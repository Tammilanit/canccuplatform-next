// The step 6 screenshot book's Discord scenes (#874; scripts/discord-frame.mjs), beside mockups
// 07 to 10 of docs/briefs/step-6-bot/. Each takes the payloads one bot test recorded
// (modules/bot/tests/book_dump.py); the names, channels and typed values are the frame's labels,
// taken from the mockups and the tests' own inputs.
const CREW = "Crew One";
const PLAYER = "Demo Player";
const used = (by, command) => ({ by, command });
/**
 * The `n`th interaction's answer (its edit `at`), under "<by> used <command>"; a button's answer
 * edits the message it sits on, so it has no such line, and `time` says which state it shows.
 */
const answer = (dump, n, by, command, { at = -1, time } = {}) => {
  const { body, private: shown } = dump.answer(n, at);
  return {
    body,
    private: shown,
    time,
    used: command ? used(by, command) : undefined,
  };
};

const T = {
  food: "test_food_shows_the_open_orders_and_links_to_the_page",
  now: "test_now_shows_now_and_next_and_the_run_of_show",
  hub: "test_hub_and_privacy_point_to_their_page-hub",
  privacy: "test_hub_and_privacy_point_to_their_page-privacy",
  unbound: "test_an_interaction_in_an_unbound_guild_gets_a_private_answer",
  off: "test_food_is_not_on_when_its_feature_is_off",
  signIn: "test_someone_without_an_account_is_asked_to_sign_in",
  noRight: "test_someone_without_the_right_is_told_in_words",
  slow: "test_a_slow_module_says_nothing_was_sent",
  send: "test_send_now_sends_through_moments_once_with_the_level",
  post: "test_the_post_is_edited_and_then_marked_withdrawn",
  set: "test_set_puts_the_line_until_the_time_in_the_events_zone",
  status: "test_status_shows_the_line_and_the_windows",
  window: "test_schedule_add_takes_days_and_times",
  keep: "test_stop_now_and_keep_until",
  photo: "test_the_remove_button_and_the_menu_take_it_off_the_wall",
  photoRight: "test_without_the_photos_right_the_menu_says_which",
  board: "test_the_board_through_an_evening",
  order: "test_order_2_is_one_message_from_open_to_here",
  reminder: "test_a_reminder_posts_at_the_shortest_lead_once",
  dm: "test_a_dm_is_an_embed_with_a_link_button_to_the_page",
  // The framework's test command shaped like `/finals` (tests/trial.py): `/finals` is the
  // Finals track's, so step 6 has none.
  trial: "test_a_button_and_its_confirm_work_after_a_restart",
  trialForm: "test_a_form_opens_at_once_and_its_values_reach_the_handler",
  trialLink: "test_a_provider_link_expires_with_the_providers_time",
  trialOld: "test_an_old_component_is_refused",
};

/** Every version of a channel's messages, each as its own message, `label`led. */
const versions = (
  dump,
  channel,
  label = (edit) => ({ time: edit ? "edited in place" : "posted" }),
) =>
  dump
    .versions(channel)
    .map(({ body, edit }, i) => ({ body, ...label(edit, i) }));

export const SCENES = [
  {
    name: "d01-attendee-commands",
    channel: "food",
    tests: [T.food, T.now, T.hub, T.privacy],
    steps: (d) => [
      answer(d[T.food], 0, PLAYER, "/food"),
      answer(d[T.now], 0, PLAYER, "/now"),
      answer(d[T.hub], 0, PLAYER, "/hub"),
      answer(d[T.privacy], 0, PLAYER, "/privacy"),
    ],
  },
  {
    name: "d02-kind-refusals",
    channel: "general",
    tests: [T.unbound, T.off, T.signIn, T.noRight, T.slow],
    steps: (d) => [
      answer(d[T.unbound], 0, PLAYER, "/food"),
      answer(d[T.off], 0, PLAYER, "/food"),
      answer(d[T.signIn], 0, PLAYER, "/food"),
      answer(d[T.noRight], 1, PLAYER, "/announce"),
      answer(d[T.slow], 0, PLAYER, "/food"),
    ],
  },
  {
    name: "d03-announce",
    channel: "crew",
    tests: [T.send],
    steps: (d) => [
      { form: d[T.send].form(), typed: TYPED, used: used(CREW, "/announce") },
      answer(d[T.send], 1, CREW, null, { at: 0, time: "after Submit" }),
      answer(d[T.send], 2, CREW, null, { time: "after Urgent" }),
      answer(d[T.send], 3, CREW, null, { time: "after Send now" }),
    ],
  },
  {
    name: "d04-announcement-post",
    channel: "announcements",
    tests: [T.post],
    steps: (d) =>
      versions(d[T.post], "announcements", (_, i) => ({
        time: POST_TIMES[i],
      })),
  },
  {
    name: "d05-ticker",
    channel: "crew",
    tests: [T.set, T.status, T.window, T.keep],
    steps: (d) => [
      answer(d[T.set], 0, CREW, "/ticker set"),
      { form: d[T.keep].form(), typed: { until: "22:30" } },
      answer(d[T.keep], 2, CREW, null, { time: "after Keep until … 22:30" }),
      answer(d[T.status], 0, CREW, "/ticker status"),
      answer(d[T.window], 0, CREW, "/ticker schedule add"),
    ],
  },
  {
    name: "d06-photos",
    channel: "photos",
    tests: [T.photo, T.photoRight],
    steps: (d) => [
      {
        author: "Player Two",
        body: { content: "Our team after match 2!" },
        picture: true,
      },
      answer(d[T.photo], 0, CREW, "Send to the screen"),
      answer(d[T.photo], 1, CREW, null, { time: "after Remove" }),
      answer(d[T.photoRight], 0, PLAYER, "Send to the screen"),
    ],
  },
  {
    name: "d07-board",
    channel: "now-and-next",
    tests: [T.board],
    steps: (d) =>
      versions(d[T.board], "now-and-next", (edit) => ({
        pinned: true,
        time: edit ? "edited in place" : "posted",
      })),
  },
  {
    name: "d08-food-order",
    channel: "food",
    tests: [T.order],
    steps: (d) => versions(d[T.order], "food"),
  },
  {
    name: "d09-reminder-and-dm",
    channel: "announcements · then a direct message",
    tests: [T.reminder, T.dm],
    steps: (d) => [
      ...versions(d[T.reminder], "announcements"),
      ...versions(d[T.dm], "dm"),
    ],
  },
  {
    name: "d10-trial-like-finals",
    channel: "general",
    tests: [T.trial, T.trialForm, T.trialLink, T.trialOld],
    steps: (d) => [
      answer(d[T.trial], 0, PLAYER, "/trial"),
      answer(d[T.trial], 1, PLAYER, null, { time: "after Register" }),
      answer(d[T.trial], 2, PLAYER, null, { time: "after No" }),
      { form: d[T.trialForm].form(), typed: { name: "Champion" } },
      answer(d[T.trialForm], 2, PLAYER, null, {
        time: "after Another name, then Submit",
      }),
      answer(d[T.trialLink], 0, PLAYER, null, {
        time: "once the link ran out",
      }),
      answer(d[T.trialOld], 1, PLAYER, null, { time: "an old button pressed" }),
    ],
  },
];

/** What the test typed into the form (test_announce.py, `values`). */
const TYPED = {
  title: "Match 3 starts at 20:30",
  body: "Teams to the stage, please.",
};
/** When the post was sent, edited and withdrawn (test_posts.py; mockup 08 B). */
const POST_TIMES = [
  "20:14 · sent",
  "20:16 · edited in the composer",
  "20:18 · withdrawn",
];

# Event catalog

The cross-module events in one place, so a consumer finds what it can subscribe to without reading every contract. Naming, transport and the envelope: [admin.md](admin.md#events); the envelope is not repeated here. Each event's full `data` is in the contract of the module that emits it, linked per section. Modules whose contract is not written yet have provisional outlines here instead ([Provisional events](#provisional-events-version-1)).

- Events are per event (tenant): each goes to the tenant's stream `t:<tenant>:events:<module>` and carries the envelope's `tenant` field ([0013](../docs/decisions/0013-multi-tenant-core.md), item 7; [tenants.md](tenants.md)). The few platform events are the exception (see below).
- Adding an event or a field is additive. Removing or renaming one is breaking ([README.md](README.md#changing-a-contract)).
- **Audience:** each event says whom it concerns: event-wide (with a visibility), personal (it names the platform `user_id`) or system (for modules only; it never reaches people). Notify maps events to notification topics by this, without asking the emitting module ([notify.md](notify.md#topics-and-sources)).

## Tenant in the envelope
The envelope ([admin.md](admin.md#envelope)) gains one field, an additive change: consumers already ignore fields they do not know.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `tenant` | string | for tenant events | The id of the tenant (event) the event concerns, as in [tenants.md](tenants.md#tenants) |

- A **tenant event** concerns one event. It goes to `t:<tenant>:events:<module>`, and `tenant` names the same tenant as the stream. A consumer sets the tenant from `tenant` for each message (0013 item 7) and drops a message whose `tenant` does not match its stream.
- A **platform event** concerns no single event: the creation or deletion of a tenant, hostnames, venues, a user's privacy flags or deletion. It goes to the platform stream `events:<module>` and has no `tenant`. Two modules emit platform events: the tenants module, and admin for the platform's own incidents (`admin.alert.*` about a part of the stack, [admin.md](admin.md#alerts-and-incidents)); another module needs its contract to say so.
- Consumers learn of a new tenant's streams from `tenants.tenant.created` and start reading them without a restart, from the start of the stream (`0`), not from `$`, so events written before the consumer arrived (such as the first `tenants.admin.added`) are not missed.

```json
{"id": "01928f3e-7a2b-7c4d-9e8f-0a1b2c3d4e5f", "type": "admin.settings.changed", "version": 1,
 "time": "2026-01-01T12:00:00Z", "source": "admin", "tenant": "demo",
 "data": {"module": "screen", "keys": ["rotation_seconds"], "settings_version": 4, "actor_user_id": "u_123"}}
```

## Admin
Payloads: [admin.md](admin.md#admin-events-version-1).

| Type | Meaning | Consumers |
|---|---|---|
| `admin.settings.changed` | A module's settings were written | The module whose settings changed, and every module that reads admin's `language` |
| `admin.profile.loaded` | A profile was imported and applied | All modules |
| `admin.profile.saved` | A profile was exported | None required |
| `admin.rights.changed` | A user's rights changed | Every module that caches rights |
| `admin.look.changed` | A person picked their own look for organiser pages | Every module that caches sessions (the kit) |
| `admin.alert.opened`, `admin.alert.changed`, `admin.alert.reminded`, `admin.alert.acked`, `admin.alert.muted`, `admin.alert.recovered` | An incident opened, changed, was reminded, acked, muted or unmuted, or is back. Audience: system. An event's on the tenant's stream; the platform's on the platform stream `events:admin`, without `tenant`. `deliver` says whether to tell the crew (inside the alert window) | bot (step 10's delivery), notify |
| `admin.ready.reminded` | A reminder before the doors open: what is left of the event's ready list, a week, the day or two hours before its doors (#1602). Audience: system. On the tenant's stream | bot (posts it in the `alerts` channel) |

## Agenda
Emitter: `agenda`. Audience: event-wide, by the item's `visibility`. Payloads: [agenda.md](agenda.md#events-version-1).

| Type | Meaning | Consumers |
|---|---|---|
| `agenda.item.added` | An item was added | screen, notify (quiet hours), moments (scenes), bot (the now-and-next board, #852) |
| `agenda.item.changed` | An item was edited or moved | screen, notify (quiet hours), moments (scenes), bot (the now-and-next board, #852) |
| `agenda.item.delayed` | An item was delayed or brought forward | screen, notify, tournament (moves the session of a delayed session item, [agenda.md](agenda.md#tournament-sessions)), moments (scenes), bot (the now-and-next board, #852) |
| `agenda.item.cancelled` | An item was cancelled | screen, notify, moments (scenes), bot (the now-and-next board, #852) |
| `agenda.item.removed` | An item was removed | screen, notify (quiet hours), moments (scenes), bot (the now-and-next board, #852) |
| `agenda.item.announced` | An organiser announced an item now, with an optional message | notify (`schedule`), bot (a post in the event's channel, on `discord_channel`) |
| `agenda.item.started` | An item's start was reached | screen, moments, bot (the now-and-next board, #852) |
| `agenda.item.ended` | An item's end was reached | screen, bot (the now-and-next board, #852) |
| `agenda.reminder.triggered` | A lead time before an item's start was reached | bot, screen, notify |
| `agenda.items.cloned` | The agenda was cloned from another event | screen, notify (quiet hours), moments (scenes), bot (the now-and-next board, #852) |
| `agenda.kind.saved` | A kind of the event's kind list was added or changed. Audience: event-wide, `public` | screen, bot, notify (re-read items whose defaults changed) |
| `agenda.kind.removed` | A kind was removed. Audience: event-wide, `public` | screen, bot |

Every item in these events carries `notify_channels`, the channels the organiser chose for it ([agenda.md](agenda.md#notification-channels)); each consumer announces only on its own. `agenda.item.changed` and `agenda.item.delayed` also carry `announce`: on `false` no consumer announces the change ([agenda.md](agenda.md#notification-channels)).

## Bot connections
Emitter: `bot`. Audience: system. Payloads: [bot.md](bot.md#events-version-1). Its counted events are adopted by bot.md too ([Bot](#bot) below); the voice-channel events are still provisional.

| Type | Meaning | Consumers |
|---|---|---|
| `bot.connection.changed` | The event's Discord application or a credential changed (never the value) | admin |
| `bot.client.changed` | The event's Discord client changed status (ready, rate limited, paused, failed) | admin, notify (whether a DM can go out) |
| `bot.guild.bound` | A Discord guild was bound to the event | admin, notify |
| `bot.guild.unbound` | The event's guild binding ended | admin, notify |
| `bot.purposes.changed` | The event's guild purposes were picked, cleared or created | — (the bot's own posts follow them, #122) |

## Games
Emitter: `games`. Audience: event-wide, `public`. Payloads: [games.md](games.md#events-version-1).

| Type | Meaning | Consumers |
|---|---|---|
| `games.game.added` | A game of Discord's list entered the event's catalogue | screen |
| `games.game.changed` | A game was edited, hidden or shown again | screen |
| `games.game.merged` | A game was merged into another | notify (moves the follows), screen |
| `games.game.ignored` | A game was ignored: left out of every count, list and surge (additive, #1262) | screen |
| `games.game.unignored` | An ignored game was un-ignored (additive, #1262) | screen |
| `games.surge.started` | Players on one game reached the event's threshold | notify (`game` topic), screen (hot-game banner), bot |
| `games.surge.ended` | A surge ended | screen |

Games consumes `bot.activities.counted`, outlined under [Bot](#bot) ([games.md](games.md#surges)).

## Matches
Emitter: `matches`. Audience: system: the owner of a run's purpose turns them into its own events (the tournament its `tournament.*`, [design, section 12](../docs/briefs/step-7-tournament/decisions.md#12-calls-the-lead-made-after-the-builder-check-for-the-po-to-check)), and rosters are presence data. Payloads: [matches.md](matches.md#events-version-1). Consumers apply a run's events by its `revision` (E12).

| Type | Meaning | Consumers |
|---|---|---|
| `matches.run.created`, `.changed`, `.teams_changed`, `.locked`, `.delayed`, `.cancelled`, `.settled` | A run was created, changed, its teams changed, it was locked, delayed, cancelled, or its score is ready | tournament (#127) |
| `matches.run.step_taken`, `.step_undone`, `.runner_changed` | A timeline step was taken or undone; someone runs the run or a match now | tournament (#127) |
| `matches.run.roster_captured` | A roster snapshot of the lobby or at Lock | tournament (scoring, #128) |
| `matches.round.opened` | A round's matches were drawn or filled | tournament (#127) |
| `matches.match.started`, `.scoring_started`, `.game_recorded`, `.scored`, `.restarted` | A match's step or game | tournament (#127, #128) |
| `matches.run.rooms_requested`, `.moves_requested`, `.roster_requested`, `.messages_requested`, `.rooms_released` | The Discord work a button asks for ([matches.md](matches.md#the-discord-work)) | bot (#129); `.messages_requested` and the urgent message of `.moves_requested`: notify (#948) |

## Notify
Emitter: `notify`. Audience: personal. Payloads: [notify.md](notify.md#events-version-1).

| Type | Meaning | Consumers |
|---|---|---|
| `notify.dm.requested` | A notification should reach a user as a Discord DM: the person chose DMs for its topic, or no push reached them | bot |
| `notify.checkin.recorded` | A signed-in attendee checked in by the rotating QR | The module named in `purpose` (tournament for match check-in), admin, screen (re-reads the count of arrival check-ins), moments (scenes, arrival only) |

## Screen
Emitter: `screen`. Audience: system, except where noted. Payloads: [screen.md](screen.md#events-version-1).

| Type | Meaning | Consumers |
|---|---|---|
| `screen.device.paired`, `screen.device.moved`, `screen.device.released`, `screen.device.assigned`, `screen.device.revoked` | A device was paired, given to or taken from the event, assigned to a zone or mirror, or revoked | admin |
| `screen.device.online`, `screen.device.offline`, `screen.device.playing_changed` | Device health for admin | admin |
| `screen.zone.saved`, `screen.zone.removed` | A zone was added, changed or removed | admin, moments (zone targets), agenda (zone keys) |
| `screen.pin.changed` | The event's pinned screen bundle or theme revision changed | theming (keeps the pinned revision and the one a timed pin restores) |
| `screen.content.pushed`, `screen.content.cleared` | Content was pushed to zones, or a push ended | admin |
| `screen.ticker.changed` | The ticker text changed. Audience: event-wide, `public` | bot (`/ticker status`), voices |
| `screen.photo.added`, `screen.photo.removed` | A photo of the photo wall was added or removed. Audience: event-wide, `public` | moments |
| `screen.claims.changed` | Where Moments' claims are placed on a zone, and which are unplaced or hidden | moments |
| `screen.render.queued`, `.started`, `.succeeded`, `.failed`, `.cancelled` | A render job (PPTX or PDF deck) moved | admin |

## Tenants
Emitter: `tenants`. Audience: system, except where noted. Payloads: [tenants.md](tenants.md#events-version-1).

On the tenant's stream:

| Type | Meaning | Consumers |
|---|---|---|
| `tenants.tenant.changed` | The event's fields changed (name, time zone, dates, access, venue, series) | All modules (the kit's tenant cache) |
| `tenants.status.changed` | The event went live or was archived | All modules (archived is read-only); notify (deletes its subscriptions and notifications at archiving) |
| `tenants.tenant.cloned` | The tenants part of a clone ran | admin (runs each module's clone), moments (copies its settings) |
| `tenants.flags.changed` | Feature flags were set | All modules; bot (re-registers slash commands) |
| `tenants.venue_info.changed` | The event's venue info changed (also when copied in for a new venue). Audience: event-wide, `public` | screen, notify |
| `tenants.venue_ip_check.changed` | The venue IP check was switched off or on | screen (the kit's tenant cache) |
| `tenants.admin.added`, `tenants.admin.removed` | A user became or stopped being an event admin | Every module that caches rights |
| `tenants.member.joined`, `tenants.member.left` | A user joined or left the event. Audience: personal | notify (members-only delivery), every module that caches membership |
| `tenants.support.opened`, `tenants.support.closed` | A superadmin's support window opened or closed | admin |
| `tenants.retention.reached` | A retention date was reached (`presence`: 30 days after archiving; `personal`: 12 months after archiving) | Every module holding presence or personal data |

On the platform stream `events:tenants`, without `tenant`:

| Type | Meaning | Consumers |
|---|---|---|
| `tenants.tenant.created` | A tenant was created | All modules (start reading its streams) |
| `tenants.tenant.deleted` | A tenant was deleted | All modules (delete its data) |
| `tenants.hostname.changed` | A hostname was added, verified, made primary, held or released | The kit's tenant cache |
| `tenants.venue.changed` | A venue was created, edited or deleted | screen, the kit's tenant cache |
| `tenants.privacy.changed` | A user's privacy flags changed (`user_id`, `memories_opt_in`). Audience: personal | moments |
| `tenants.user.deleted` | A user was deleted. Audience: personal | All modules (delete their data) |

## Theming
Emitter: `theming`. Audience: event-wide, `public`. Payloads: [theming.md](theming.md#events-version-1).

| Type | Meaning | Consumers |
|---|---|---|
| `theming.theme.published` | A theme revision became current: publish, rollback or clone | screen (re-renders by push), the phone hub, bot (embed colour), admin |

## Provisional events (version 1)
The events the first ports need before their modules have a contract: pizza, tournament, bot, and the screen overrides. Each outline gives the name, a one-line meaning, the audience, the expected consumers and the `data` fields, so consumers built earlier (the bot's tournament side in step 6, Screen and Moments, Notify's topics) use the names the module will emit ([roadmap](../docs/roadmap.md), OC8).

- **Provisional:** every event here is `version: 1` and provisional until its module's contract adopts it. That contract (`<module>.md`, plus `<module>.openapi.yaml` if the module has an HTTP API) comes at the start of the module's port, written from the real legacy API, in the same PR as the module code that first uses it ([README.md](README.md#changing-a-contract)). It takes over these names and fields and may add events and fields; adding stays additive. Changing or dropping a name or field listed here is done in this catalog first, in its own PR, so nothing built against an outline breaks unseen.
- **Counts** (`pizza_count`, `registered_count`, …) come with the order's or session's revision (`revision`, or `order_revision` / `session_revision` on item and player events). Delivery is at least once ([admin.md](admin.md#transport)), so a consumer ignores counts older than the newest revision it has seen.
- **Fields** are `snake_case`. Ids are strings; times are strings in RFC 3339, UTC (`2026-01-01T18:00:00Z`); Discord ids are strings, since a snowflake does not fit a JavaScript number. A field marked "or null" is always present. `actor_user_id` (string or null) is the user who made the change, `null` when the module's own scheduler did; consumers never show it to people.
- **Shapes** used by several events (Person, Order, Session, Match, Override) are defined once in their section; `data` lists name the shape in the type.
- **Audience** is as above: event-wide with a visibility (`public`, `attendees` or `crew`, as for [agenda items](agenda.md)), personal, or system.
- Examples use the demo event (tenant `demo`, [events/demo](../events/demo/README.md)) and placeholder names and ids; no event, venue, pizzeria, team or Discord id of a real event appears here.

### People in events
A person in a payload is a **Person**:

| Field | Type | Meaning |
|---|---|---|
| `user_id` | string or null | The platform user ([tenants.md](tenants.md#users-roles-and-membership)); `null` for a Discord member who has not signed in to the platform |
| `discord_user_id` | string or null | Their Discord user id, so the bot can mention or DM them; `null` only when the emitter does not know it |
| `name` | string | The name the module shows for them |

At least one of `user_id` and `discord_user_id` is set. The phone hub's people fit this shape as they are:

| Who | `user_id` | `discord_user_id` | Personal events |
|---|---|---|---|
| A signed-in user (every account is a Discord account while `discord` is the only sign-in provider, [tenants.md](tenants.md#sign-in-identities)) | set | set | Yes: Notify (push, inbox, Discord DM) and the bot |
| A Discord member who has not signed in to the platform | `null` | set | Only through the bot (a mention or a channel post); Notify cannot reach them |
| A guest: the hub with an anonymous push subscription and no account | — | — | Never: a guest is not a Person and no event names them. Guests get event-wide notifications only ([notify.md](notify.md#who-can-do-what)) |

- **The link between a user and their Discord id** is the user's `discord` identity in the tenants module, the one place it is kept ([tenants.md](tenants.md#sign-in-identities)). An emitter fills `discord_user_id` from it when it emits (the kit's user cache or `GET /internal/tenants/users/{user_id}`); an event already emitted is never corrected.
- A personal event names the users it concerns at the top of `data`: `user_id` (string, or null for a person without a platform account) for one person, or `user_ids` (list of string, users without a platform account left out) for several. Notify's topic triggers read these as their `recipients` ([notify.md](notify.md#topic-types)), and **Notify resolves everything from them alone**: it never reads a Person, a name or a Discord id from a payload, and takes a user's Discord id for a DM from the tenants module at delivery. The Person objects alongside are for the bot (mentions) and for screens (names).
- An event-wide event may name a person too (the holder of a pizza order); its audience then says who may see that name. User ids and Discord ids are for modules: no consumer shows them to people.
- Presence data ([tenants.md](tenants.md#privacy-and-retention)): counts carry everyone (bots aside); nobody is left out of them. Lists that show people's names are built by the bot's read API ([bot.md](bot.md#who-plays-what)), never the bus. `bot.voice_roster.captured` (below) carries everyone too: it answers the tournament's scoring and is not a list shown as who plays what.
- **Who plays what is never on the bus.** An event-wide event reaches every consumer of the event's stream, also logs and the screens of other zones, so presence goes on the bus as counts only (`bot.activities.counted`, `bot.presence.counted`, `games.surge.started`). The names behind them (who plays which game, who is in which voice channel) are served by the bot's read API to callers allowed to see them ([bot.md](bot.md#who-plays-what)). The one exception is `bot.voice_roster.captured`, a system event that answers the tournament's own scoring request.

### Pizza
Emitter: `pizza` (roadmap step 5). **Adopted by [pizza.md](pizza.md#events-version-1)**, which adds the fields and events marked below; payloads and rules are there. The legacy group order, kept and fixed at its edges ([the step 5 plan](../docs/briefs/step-5-pizza.md#plan)): one open order at a time per pizzeria, several pizzerias at once (D1); people add their pizzas; a holder claims the order, closes it and phones it in. New is `arrived`: the holder marks the pizzas arrived, which feeds the personal part of Notify's `food` topic; and `done`, when everyone has theirs. Menus, prices, totals, amounts and phone numbers never travel in events: they stay in the pizza API and the event's own data.

An **Order**:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The order |
| `seq` | integer | Its number of the day, for people ("order 2") |
| `state` | string | `open` (pizzas can be added), `closed` (no more pizzas; the holder calls), `placed` (phoned in), `arrived`, `done` (added: everyone got theirs, D3), `cancelled` |
| `pizzeria` | object | `id` (string), `name` (string): the pizzeria the order goes to |
| `target_at` | string, time | When the holder means to call: the close time, as `closes_at` |
| `closes_at` | string, time | Added: the close time, a promise (U3) |
| `estimate_at`, `pickup` | string or null | Added: the pizzeria's estimate at call-in (U8); where to collect it |
| `holder` | Person or null | Who holds the order |
| `pizza_count`, `people_count` | integer | Pizzas in the order, and people with at least one |
| `opened_at`, `closed_at`, `placed_at`, `arrived_at`, `done_at` | string, time, or null | When it reached each state (`done_at` added) |
| `revision` | integer | Grows with every change, including each pizza added or removed; a consumer keeps the highest it has seen |

| Type | Meaning | Audience | Consumers | `data` |
|---|---|---|---|---|
| `pizza.order.opened` | A group order opened: people can add pizzas | event-wide, `public` | notify (`food`), screen, moments, bot (channel post) | `order` (Order), `actor_user_id` |
| `pizza.order.closing` | The open order closes soon: the last call. Once per order, the pizza setting `last_call_minutes` (5 by default) before `closes_at`; not sent for an order closed earlier. Added for Moments' Pizza last call story (#602); the pizza module emits it from step 5 | event-wide, `public` | moments, bot (the food order's message, #852) | `order` (Order), `closes_at` (string, time): when the order is due to close |
| `pizza.order.claimed` | Someone became the holder (a claim, or a take-over of an order nobody held) | event-wide, `public` | screen, bot | `order` (Order), `previous_holder` (Person or null), `actor_user_id` |
| `pizza.order.released` | The holder let go of the order, an admin released it, or it timed out | event-wide, `public` | screen, bot | `order` (Order), `previous_holder` (Person), `reason` (string: `released`, `forced`, `timeout`), `actor_user_id` |
| `pizza.order.closed` | No more pizzas: the holder calls the pizzeria | event-wide, `public` | notify (`food`), screen, moments, bot | `order` (Order), `actor_user_id` |
| `pizza.order.reopened` | A closed order took pizzas again | event-wide, `public` | screen, bot | `order` (Order), `actor_user_id` |
| `pizza.order.placed` | The holder phoned the order in | event-wide, `public`; added: personal (`user_ids`, `people`) | screen, moments, bot, notify (`food`, personal part) | `order` (Order), `actor_user_id`; added: `user_ids` (list of string), `people` (list of Person): everyone with a pizza in the order |
| `pizza.order.reverted` | A step was undone: placed back to closed, or arrived back to placed | event-wide, `public` | screen, bot | `order` (Order), `from_state` (string), `actor_user_id` |
| `pizza.order.arrived` | The holder marked the pizzas arrived | personal (`user_ids`); `order` itself is event-wide, `public` | notify (`food`, personal part), screen, moments, bot | `order` (Order), `user_ids` (list of string), `people` (list of Person): everyone with a pizza in the order |
| `pizza.order.cancelled` | The order was cancelled, also a stale one from an earlier day | event-wide, `public` (`order`); personal (`user_ids`, `people`): everyone with a pizza in it | screen, bot | `order` (Order), `reason` (string: `cancelled`, `stale`), `user_ids` (list of string), `people` (list of Person): everyone with a pizza in it, `actor_user_id` |
| `pizza.item.added` | A person added a pizza to the open order | personal (`user_id`) | screen (counts), bot (the order's pizza count, #852) | `order_id` (string), `order_revision` (integer), `item_id` (string), `user_id` (string: adding a pizza needs sign-in), `person` (Person), `pizza_count` (integer), `people_count` (integer), `actor_user_id`; added: `order_seq` (integer), `by_owner` (boolean: the person did it themselves) |
| `pizza.item.removed` | A pizza was taken out of the order, by its owner or the holder | personal (`user_id`) | screen (counts), notify (`food`: when someone else removed it), bot (the order's pizza count, #852) | `order_id` (string), `order_revision` (integer), `item_id` (string), `user_id` (string: adding a pizza needs sign-in), `person` (Person), `pizza_count` (integer), `people_count` (integer), `actor_user_id`; added: `order_seq` (integer), `by_owner` (boolean: the person did it themselves) |
| `pizza.order.done` | Added (D3): everyone got theirs, the holder's Done, or the timer | event-wide, `public` | screen, moments, bot (the food order's message, #852) | `order` (Order), `reason` (string: `handed_out`, `holder`, `timer`), `actor_user_id` |
| `pizza.order.changed` | Added: the close time, note, pizzeria, estimate, call-in time or pickup was edited, or a privacy delete took the holder or the payer away (`changed`: `holder`, `payer`; actor null) | event-wide, `public` | screen, bot (the food order's message, #852) | `order` (Order), `changed` (list of field names), `actor_user_id` |
| `pizza.item.changed` | Added: someone else changed a person's pizza (U14) | personal (`user_id`) | notify (`food`) | as `pizza.item.added` |
| `pizza.share.ready` | Added (#703): the people in an order can settle their share; no amounts | personal (`user_ids`); `order` event-wide | notify (`food`) | `order` (Order), `user_ids` (list of string), `settle_to` (string: `payer`, `organiser`), `payer` (Person or null), `actor_user_id` |
| `pizza.share.changed` | Added (#703): after that, amounts moved or whom or how they pay changed; no amounts or details | personal (`user_ids`); `order` event-wide | notify (`food`) | as `pizza.share.ready`, and `reason` (string: `amount`, `pay_to`) |
| `pizza.share.paid` | Added (#703): the payer marked a person paid | personal (`user_id`); `order` event-wide | notify (`food`) | `order` (Order), `user_id` (string), `payer` (Person or null), `actor_user_id` |
| `pizza.reader.stopped` | Added (#789): the AI reader stopped on a refused key (once per key) or an account out of credit (once per event day) | personal (`user_ids`) | notify (`food`) | `reason` (string: `key_rejected`, `out_of_credit`), `user_ids` (list of string: the crew) |
| `pizza.amount.changed` | Added: a money change after the order closed changed these people's amounts (U14); no amounts | personal (`user_ids`) | notify | `order_id` (string), `user_ids` (list of string), `actor_user_id` |
| `pizza.reminder.triggered` | An order is overdue: open past `target_at`, or closed but not placed, for `minutes`. Added: one per person who hears it, also "has it arrived?", the crew told of a release, and the hand-out nudge (D12) | `order` event-wide, `public`, like every order event that names the holder; added: personal (`user_id`) | bot (posts in the event's channel, mentioning the holder; never `not_collected` or `not_paid`, which are personal only), notify (`food`, personal part) | `order` (Order), `kind` (string: `open_past_target`, `closed_not_placed`; added: `not_arrived`, `released`, `not_collected`, `not_paid`), `minutes` (integer); added: `user_id` (string: who hears it), `role` (string: `holder`, `crew`, `member`, `payer`), `count` (integer, `not_paid` only) |

```json
{"id": "01928f3e-7a2b-7c4d-9e8f-0a1b2c3d4e70", "type": "pizza.order.opened", "version": 1,
 "time": "2026-01-01T17:00:00Z", "source": "pizza", "tenant": "demo",
 "data": {"order": {"id": "po_1", "seq": 1, "state": "open",
   "pizzeria": {"id": "pz_1", "name": "Demo Pizzeria"}, "target_at": "2026-01-01T18:00:00Z",
   "holder": {"user_id": "u_123", "discord_user_id": "100000000000000001", "name": "Demo Player"},
   "pizza_count": 0, "people_count": 0, "opened_at": "2026-01-01T17:00:00Z",
   "closed_at": null, "placed_at": null, "arrived_at": null, "revision": 1},
  "actor_user_id": "u_123"}}
```

### Tournament
Emitter: `tournament` (roadmap step 7; the bot's side is built in step 6 against these outlines). Its contract is [tournament.md](tournament.md): the Session, Match and Result below carry its additive fields there (the session's `name`, `tournament`, `teams_left`, `places`, `last_call`, the reopening; the match's `round`, `voice_channels`, `where`, `lobby_id`; the result's `name`, `points_placing`, `awards`, `no_show`, `players`), and since step 7 check-in is presence (the lobby or the score screenshot, D6), so `checkin_enabled` is `false` and no `tournament.checkin.*` event is sent. A **session** is one scheduled game of one of the event's tournaments (a tournament "event" in the legacy code); registration is per session. A **match** is one game played in a session.

- **Scoring is manual** (screenshots and who stayed in the match's Discord voice channels), so the tournament asks nothing of players that scoring does not need. Check-in and matches are both optional.
- **Check-in is optional,** off by default. It is set per tournament (the tournament's `checkin` setting) and may be switched per session; `checkin_enabled` is the value in effect. With it off, the session never reaches `checkin_open`, no `tournament.checkin.*` or `tournament.player.checked_in` event is emitted, `checked_in_count` stays 0, and nobody is a no-show: every registered player plays. With it on, only registrants with a platform account can check in by the QR (it needs sign-in); an admin marks the others present. Check-in can be switched until the session is `running`. Switching it off while the session is `checkin_open` closes check-in with nobody a no-show: the module emits `tournament.checkin.closed` with an empty `no_show_user_ids`, the session goes back to `registration_closed`, and the screen drops the QR on that event as usual.
- **Matches are optional:** by default a session is one game, and the module keeps exactly one match for it, labelled with the game's name, with all its players, so the match events below work the same either way. When a tournament is set up, an organiser may give a session several matches (heats, rounds), session by session, and change them later (while none of them has started); `matches` lists them in play order, and a change emits `tournament.session.changed` with `matches` in `changed`.
- **Sessions feed the run-of-show:** the agenda module follows `tournament.session.added`, `.changed`, `.cancelled` and `.removed` and keeps one item of kind `tournament` per session, so adding, moving or cancelling a session adds, moves or cancels its item and the event's schedule always shows it ([agenda.md](agenda.md#tournament-sessions)). The tournament module never calls the agenda; it moves a session when the agenda delays its item (same section).

A **Session**:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The session |
| `tournament_id` | string | The tournament it belongs to (the id the agenda's `links.tournament_id` names) |
| `game` | object | `id` (string or null: the game in the games catalogue, [games.md](games.md)), `name` (string) |
| `starts_at`, `registration_closes_at` | string, time | Planned start; end of registration |
| `ends_at` | string, time, or null | Planned end, when the organiser set one |
| `status` | string | `scheduled`, `registration_open`, `registration_closed`, `checkin_open` (only with check-in on), `running`, `finished`, `cancelled` |
| `is_final` | boolean | The tournament's final |
| `checkin_enabled` | boolean | Check-in is on for this session: the session's own choice, else the tournament's `checkin` setting (default `false`) |
| `matches` | list of object | `id` (string), `label` (string): the session's matches in play order; exactly one unless the organiser gave it more |
| `voice_plan` | string | `none`, `solo` (one voice channel per player) or `team` (one per team): what the bot creates when a match is called |
| `registered_count`, `checked_in_count` | integer | Players registered, and checked in (0 while check-in is off) |
| `revision` | integer | Grows with every change, including each registration and check-in |

A **Match**:

| Field | Type | Meaning |
|---|---|---|
| `id`, `session_id` | string | The match and its session |
| `label` | string | For people ("Heat 1", "Final") |
| `round_side`, `round_place`, `match_number` | string, string or integer, integer; each or null | Additive (#1606), in `tournament.match.called`, `.started` and `.finished`: the match's spot in parts beside its English `label`, so a screen or Moments words it in the event's language: a bracket's side (`single`, `upper`, `lower`, `third`, `final`) or a heat's `heat`, its place in it (`final`, `semi-final`, a round number, or `second`) and its number in its round; all null for a match the run's format does not know ([tournament.md](tournament.md#the-screens-read), the spot's parts) |
| `teams` | list of object | `team_id` (string or null for solo play), `name` (string or null), `user_ids` (list of string), `people` (list of Person) |
| `called_at`, `started_at`, `finished_at` | string, time, or null | When it reached each step |

A **Result** is one placement: `rank` (integer), `team_id` (string or null), `user_ids` (list of string), `people` (list of Person), `points` (integer).

| Type | Meaning | Audience | Consumers | `data` |
|---|---|---|---|---|
| `tournament.session.added` | A session was added to the schedule | event-wide, `public` | screen, bot, agenda (adds the session's item) | `session` (Session), `actor_user_id` |
| `tournament.session.changed` | A session was edited, postponed or reopened, or its matches or check-in changed, or a player said "I can't make it" after the close or took their place back (`changed` `registrations`, additive) | event-wide, `public` | screen, bot, agenda (moves the session's item) | `session` (Session), `changed` (list of string: field names), `actor_user_id` |
| `tournament.session.cancelled` | A session was cancelled (`session.status` `cancelled`) or ended early (another status) | event-wide, `public` (`session`); personal (`user_ids`, `people`): its registered players | screen, bot (removes its voice channels, tells its players), agenda (cancels the session's item, or ends it for a session that ended early) | `session` (Session), `user_ids` (list of string), `people` (list of Person): its registered players, `actor_user_id` |
| `tournament.session.removed` | A session was deleted | event-wide, `public` | screen, bot, agenda (removes the session's item) | `session_id` (string), `actor_user_id` |
| `tournament.registration.opened` | Players can register for a session | event-wide, `public` | notify (`tournament`), screen, bot | `session` (Session), `actor_user_id` |
| `tournament.registration.closed` | Registration for a session closed | event-wide, `public` | screen, bot | `session` (Session), `actor_user_id` |
| `tournament.registration.reopened` | The crew opened sign-up again for a while ([tournament.md](tournament.md#sign-up-solo-members-only)) | event-wide, `public` | notify (`tournament`), screen, bot | `session` (Session), `until` (string, time), `actor_user_id` |
| `tournament.registration.last_call` | Sign-up closes soon: the last call, once per opening | `session` event-wide, `public`; personal (`user_ids`, `people`): who asked to be reminded and has not joined | notify (`tournament`), screen, bot | `session` (Session), `closes_at` (string, time), `user_ids` (list of string), `people` (list of Person) |
| `tournament.join_request.created` | Someone asked to join a session after the close | crew | the crew page | `session_id` (string), `request_id` (string), `person` (Person) |
| `tournament.player.registered` | A person registered for a session, or an admin added them | personal (`user_id`) | screen (counts), bot | `session_id` (string), `user_id` (string or null), `person` (Person), `session_revision` (integer), `registered_count` (integer), `actor_user_id` |
| `tournament.player.unregistered` | A person left a session, or an admin removed them | personal (`user_id`) | screen (counts), bot | `session_id` (string), `user_id` (string or null), `person` (Person), `session_revision` (integer), `registered_count` (integer), `actor_user_id` |
| `tournament.player.where_to_go` | (additive, #948) A registered player was not in voice at Announce or Lock, or the crew re-sent the run's messages: their team and room ([tournament.md](tournament.md#events-version-1)) | personal (`user_ids`) | notify (`tournament`, urgent) | `session` (Session), `reason` (string: `announce`, `lock` or `resend`), `match_id` (string or null), `user_ids` (list of string: the one player), `person` (Person), `team` (string or null), `room` (object or null: `room_key` (string), `name` (string); null when the bot knows no room for the key, additive) |
| `tournament.checkin.opened` | Only with `checkin_enabled`. Check-in for a session opened: its players check in by the rotating QR (purpose `tournament:<session id>`, [notify.md](notify.md#check-in-by-the-rotating-qr)) | personal (`user_ids`, `people`: each registered player); `session` is event-wide, `public` | notify (`tournament`), screen (shows the QR with `session` only), moments, bot | `session` (Session), `closes_at` (string, time), `user_ids` (list of string), `people` (list of Person) |
| `tournament.player.checked_in` | Only with `checkin_enabled`. A registered player checked in | personal (`user_id`) | screen (counts) | `session_id` (string), `user_id` (string), `person` (Person), `session_revision` (integer), `checked_in_count` (integer) |
| `tournament.checkin.closed` | Only with `checkin_enabled`, or when it was just switched off during check-in (then nobody is a no-show). Check-in closed; who did not check in is a no-show | event-wide, `public` | screen, moments, bot | `session` (Session), `checked_in_user_ids` (list of string), `no_show_user_ids` (list of string) |
| `tournament.match.called` | A match's players are called to play now | personal (`user_ids`: each player of the match), urgent in Notify; `session` and `match`, with the players' names, are event-wide, `public`, as the schedule and results are | notify (`tournament`), bot (creates voice channels by `voice_plan`), moments (screen pin), screen | `session` (Session), `match` (Match), `user_ids` (list of string) |
| `tournament.match.started` | A match started | event-wide, `public` | screen, moments | `session` (Session), `match` (Match), `actor_user_id` |
| `tournament.round.started` | A round of a session started: the session's matches of one round begin together (heats played in rounds). Added for Moments' Round start story (#602); the tournament module sends it when the run opens a round (`matches.round.opened`, [tournament.md](tournament.md)) | event-wide, `public` | moments | `session` (Session), `round` (object: `number` (integer, from 1), `match_ids` (list of string): the round's matches), `actor_user_id` |
| `tournament.scoring.started` | An admin started scoring a match; the bot answers with the voice roster | system | bot | `session_id` (string), `match_id` (string), `voice_channel_ids` (list of string) |
| `tournament.match.finished` | A match's results were recorded | event-wide, `public` | screen, moments (finals card when `session.is_final`), bot (posts results, removes the voice channels) | `session` (Session), `match` (Match), `results` (list of Result), `actor_user_id` |
| `tournament.result.corrected` | A recorded result was corrected; the module keeps the audit trail | event-wide, `public` | screen, moments, bot | `session_id` (string), `match_id` (string), `results` (list of Result: the whole new list), `reason` (string), `actor_user_id`, `version` (integer, additive: the result's version, 1 being Score ready) |
| `tournament.result.revealed` | Score ready: the reveal on the hall screen, after a session's Score ready or a bracket match's ([tournament.md](tournament.md#scoring)) | event-wide, `public` | screen, moments | `session` (Session), `match_id` (string, or null for a bracket session's end), `results` (list of Result), `awards` (list of object: `person` (Person), `name` (string), `points` (integer)), `moves` (list of object: `person` (Person), `before` (integer or null), `after` (integer), `points` (integer): how the standings moved, empty for a bracket match and the final), `leaderboard_version` (integer) |
| `tournament.leaderboard.changed` | The tournament leaderboard changed | event-wide, `public` | screen, moments | `tournament_id` (string: an event may hold several tournaments), `leaderboard_version` (integer), `top` (list of object: `rank` (integer), `person` (Person), `points` (integer), `is_finalist` (boolean)): the first 10; additive (#1495): `corrected` (boolean: true when a result was corrected or a new points table recalculated the standings; screens and Moments take it quietly) |

```json
{"id": "01928f3e-7a2b-7c4d-9e8f-0a1b2c3d4e80", "type": "tournament.match.called", "version": 1,
 "time": "2026-01-01T19:45:00Z", "source": "tournament", "tenant": "demo",
 "data": {"session": {"id": "ts_1", "tournament_id": "tn_1", "game": {"id": "g_1", "name": "Demo Game"},
   "starts_at": "2026-01-01T19:30:00Z", "registration_closes_at": "2026-01-01T19:00:00Z",
   "ends_at": "2026-01-01T21:00:00Z", "status": "running", "is_final": false,
   "checkin_enabled": false, "matches": [{"id": "tm_1", "label": "Heat 1"}, {"id": "tm_2", "label": "Heat 2"}],
   "voice_plan": "solo", "registered_count": 2, "checked_in_count": 0, "revision": 6},
  "match": {"id": "tm_1", "session_id": "ts_1", "label": "Heat 1",
   "teams": [{"team_id": null, "name": null, "user_ids": ["u_123"],
              "people": [{"user_id": "u_123", "discord_user_id": "100000000000000001", "name": "Demo Player"}]},
             {"team_id": null, "name": null, "user_ids": ["u_124"],
              "people": [{"user_id": "u_124", "discord_user_id": "100000000000000002", "name": "Demo Player 2"}]}],
   "called_at": "2026-01-01T19:45:00Z", "started_at": null, "finished_at": null},
  "user_ids": ["u_123", "u_124"]}}
```

### Bot
Emitter: `bot` (roadmap step 6). Bot events report what the bot sees on Discord, for the event's bound guild. A bot command that changes another module's data (`/screen announce`, `/ticker set`, tournament admin) is a call to that module's API with the person's rights, not an event: the person gets the answer, and the owning module emits the event. The bot consumes `notify.dm.requested`, `games.surge.started`, the pizza and tournament events above and the matches module's Discord requests ([matches.md](matches.md#the-discord-work)). Its events carry counts, never who: who plays which game and who is in which voice channel are read from the bot's API ([bot.md](bot.md#who-plays-what)). When it answers an event, it sets the envelope's `correlation_id` to that event's `id`.

| Type | Meaning | Audience | Consumers | `data` |
|---|---|---|---|---|
| `bot.activities.counted` | The guild members' "playing" activities, counted every minute: counts only, never who, and listed games only, never an ignored one ([games.md](games.md#surges)). **Adopted by [bot.md](bot.md#counts)** | system | games (surges) | `counted_at` (string, time), `interval_seconds` (integer), `activities` (list of object: `application_id` (string or null), `name` (string), `players` (integer)) |
| `bot.presence.counted` | Members online and in voice, counted every minute. **Adopted by [bot.md](bot.md#counts)** | event-wide, `public` (counts only) | screen (stats), moments | `counted_at` (string, time), `interval_seconds` (integer), `members` (integer), `online` (integer), `idle` (integer), `dnd` (integer), `in_voice` (integer) |
| `bot.voice.counted` | The public voice rooms with people in them, counted every minute: counts only, never who. **Added by [bot.md](bot.md#counts)** | event-wide, `public` (counts only) | screen (`voice_rooms`) | `counted_at` (string, time), `interval_seconds` (integer), `rooms` (list of object: `channel_id` (string), `name` (string), `member_count` (integer)) |
| `bot.messages.counted` | The messages of one hour in the channels everyone can read, once the hour ends: a count only, never who or what. **Added by [bot.md](bot.md#counts)** | event-wide, `public` (counts only) | screen (chat activity) | `counted_at` (string, time: the hour's start), `interval_seconds` (integer, 3600), `messages` (integer) |
| `bot.voice_channels.created` | The bot created the voice channels a match asked for (once per match). **Adopted by [bot.md](bot.md#match-voice)** for the matches module's requests | system | tournament (keeps the ids), screen (shows the channel names), matches (answers its `matches.run.rooms_requested`, with `ref.module` `matches` and `ref.id` the request id) | `ref` (object: `module` (string), `id` (string): `tournament` and the match id), `channels` (list of object: `channel_id` (string), `name` (string), `team_id` (string or null)) |
| `bot.voice_channels.removed` | The bot disconnected everyone and deleted the channels: the acknowledgement of cleanup. **Adopted by [bot.md](bot.md#match-voice)**: a backstop's `ref` names the run (`id` the run id) | system | tournament, matches (answers `matches.run.rooms_released`) | `ref` (object), `channel_ids` (list of string), `reason` (string: `finished`, `cancelled`, `backstop`) |
| `bot.voice_roster.captured` | Who stayed in a match's voice channels and for how long, answering `tournament.scoring.started` (presence data). **Adopted by [bot.md](bot.md#match-voice)** | system | tournament (fills in placements), matches (answers `matches.run.roster_requested`: a roster snapshot) | `ref` (object), `captured_at` (string, time), `channels` (list of object: `channel_id` (string), `team_id` (string or null), `members` (list of Person, each with `dwell_seconds` (integer))) |
| `bot.voice_members.moved` | The bot moved the people a run asked it to, and says who was not in voice. **Added for [matches.md](matches.md#the-discord-work)**, built by #129 ([bot.md](bot.md#match-voice)) | system | matches (answers `matches.run.moves_requested`) | `ref` (object: `module` `matches`, `id` the request id), `moved` (list of Person), `not_in_voice` (list of Person), `not_moved` (list of Person: in voice but not moved; additive, #129); each entry also with `team` (string or null) and `room` (object or null: `room_key`, `channel_id`, `name`; additive, #129) |
| `bot.finals.signup_opened`, `.teams_drawn`, `.round_started`, `.match_decided`, `.final_known`, `.champions`, `.cancelled`, `.result_undone` (additive, #1729) | The event's mini tourney's news, each told once by the bot's reader; `result_undone`: a told result undone in the app ([finals.md](finals.md#a-corrected-result)). **Added by [bot.md](bot.md#events-version-1)**, #1721 ([finals.md](finals.md#events)) | event-wide, `public` | Notify (`signup_opened` and `champions`, its `finals` topic, #1729), and Moments with the Finals track's screen work | `season` (`id`, `name`, `format`, `mode`), and per type: `capacity` and `signed_up`; `teams`; `round` and `matches`; `round` and `match`; `teams`; `champions` and `places`; nothing more; `result_undone`: `round` and `match` without its result. Never a lobby code, a Discord id, the left-out names during sign-up or a link |
| `bot.finals.match_ready` (additive, #1733) | A Finals player's match is ready, for one player with an account here ([bot.md](bot.md#finals-match-messages)). **Added by [bot.md](bot.md#events-version-1)** | personal | Notify (the `finals` topic's personal part) | `user_id`, `season`, `round`, `match` (`id`, `number` or null for a series), `team` (`id`, `name`), `players` and `against` (names joined with ", "), additively (#1731) `room` (`name`, `link`: the team's voice room, or null). Never a Discord id |

### Screen overrides
Emitter: `moments` (roadmap step 4; [moments.md](moments.md)). A screen override (a takeover, a block or an overlay) is a `moments.*` event, not a `screen.*` one: Moments ranks the overrides and owns their timing and revert ([0010](../docs/decisions/0010-scope.md)), and an event's first part is its emitter, so the module that decides emits. Step 4 therefore needs no rename.

- **Input:** Moments turns domain events into overrides by its own trigger settings (`pizza.order.placed`, `tournament.match.called`, `games.surge.started`, …), and takes explicit ones through its API (the bot's `/screen announce` and `clear`, and the one announce action of step 4). No other module emits override events.
- **Output:** any number of overrides of each kind may be active on a zone at once (standings in the hero and an announcement in the rail are both `block`). Screen shows what these events say and ranks nothing: it places them by the `rank` Moments gave them, as the screen contract says ([screen.md](screen.md#moments-drive-it-claims), Placement). When an override leaves only some of its zones (a higher rank takes one of them), Moments first emits `moments.override.changed` with `zones` narrowed to the explicit list it still holds, then `moments.override.ended` with just the zones it left and `final: false`; it stays active on the rest (the narrowing rule, [moments.md](moments.md#the-overrides-it-emits)). Whether a preempted override comes back afterwards is for the Moments contract. Screen's own events are listed under [Screen](#screen).

An **Override**:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The override |
| `kind` | string | `takeover` (the whole screen), `block` (one region of the layout) or `overlay` (on top, such as a banner) |
| `zones` | list of string | The zones it shows on; empty for every zone of the event |
| `rank` | integer | Higher wins |
| `source` | object | `module` (string), `event_id` (string or null: the domain event that caused it), `ref` (string or null: what it is about, such as a match id) |
| `template` | string | How Screen draws it (`announcement`, `pizza_placed`, `match_called`, `hot_game`, …); the set is fixed by the Moments contract |
| `content` | object | The template's fields (`title`, `body`, `media_url`, `sound`, …) |
| `starts_at`, `ends_at` | string, time; `ends_at` or null | Start and planned end; `null` until someone clears it |

The screen contract adds these optional fields ([screen.md](screen.md#moments-drive-it-claims)), an additive change; Screen handles an Override without them as before.

| Field | Type | Meaning |
|---|---|---|
| `regions` | list of string | Region roles it may claim, in order of preference (the degrade chain, e.g. `["hero", "rail", "ticker"]`); without it derived from `kind` |
| `ttl_seconds` | integer or null | First lifetime: `expires_at` defaults to `starts_at` plus this |
| `expires_at` | string, time, or null | Screen ends it at this time; Moments renews by sending a later one in `.changed`, and `starts_at` never moves |
| `sound` | object or null | `cue`, `url`, `volume` (0–1), `play` (`once`, `loop`) |
| `steps` | list of object or null | A sequence: each `template`, `content`, `duration_ms`, optional `sound`, and (additive, #114) optional `transition` and `effect` ([screen.md](screen.md#moments-drive-it-claims)) |
| `on_end` | string | What the region shows after it: `resume` (default) or `next` |
| `effect` | object or null | A cue's picture for the claim's box (additive, #113): `name`, `hold_seconds`, `fade_seconds` ([moments.md](moments.md#the-picture)) |
| `hero_min_share` | number (0–1) or null | The grow rule (additive, #780): the hero role counts only where the hero holds at least this share of the screen, grown or not ([screen.md](screen.md#moments-drive-it-claims)) |
| `keep_ticker` | boolean | The ticker keeps running under it at full screen (additive, #780; default `false`) |
| `origin` | string or null | Moments' origin of the moment (additive, #745): `emergency` for the emergency and its "All clear", which Screen keeps while Moments or Screen is off ([screen.md](screen.md#feature-flags)) |

| Type | Meaning | Audience | Consumers | `data` |
|---|---|---|---|---|
| `moments.override.started` | An override became active on its zones | event-wide, `public` | screen, voices (may speak it) | `override` (Override), `actor_user_id` |
| `moments.override.changed` | An active override's content or end changed (extended, a live score) | event-wide, `public` | screen | `override` (Override), `changed` (list of string: field names), `actor_user_id` |
| `moments.override.ended` | An override stopped: it expired, a person cleared it, a higher rank took its place, or its source ended | event-wide, `public` | screen, voices | `override_id` (string), `zones` (list of string: the zones it left; empty: everywhere), `reason` (string: `expired`, `cleared`, `preempted`, `source_ended`, and additive (#777) `stale`: it waited longer than its class's `stale_after`), `final` (boolean, additive: `true` only when the override is gone everywhere), `actor_user_id` |
| `moments.scene.changed` | A zone's scene, its heartbeat or its hype changed ([moments.md](moments.md#scenes-design-sheet-12-d5-d6-e7-l10-l14-o7)) | event-wide, `public` | screen (composes it into the zone's `display`, layout and hero) | `zone_key` (string), `scene` (object or null: `key`, `name`, `motion`, `layout`, `stage_mood`, `palette`, `sound`, `quiet`, `hero_off`, `blend_seconds`), `since` (string, time), `why` (string), `heartbeat_bpm` (integer), `hype` (object, additive, #787: `level` (number, 0 to 1), `phase` (`quiet`, `building`, `live`, `after`), `item` (object or null: `id`, `title`, `kind`, `starts_at`, `ends_at`)), `actor_user_id` |
| `moments.announcement.sent` | An announcement went out on its channels: now, or when its time or its run-of-show item came (additive, #115; [moments.md](moments.md#announcements-115)) | event-wide, `public` | notify (the `announcements` topic), bot (its Discord post, step 6) | `id` (string), `level` (`info`, `urgent`; additive, #780: `important`), `urgent` (boolean), `full_screen` (boolean), `placement` (additive, #780: `rail`, `hero`, `full`), `title`, `body` (strings, filled), `channels` (object: `screen`, `ticker`, `discord`, `push`, booleans), `zones` (list of string; empty: every zone), `visibility` (`public`), `item_id` (string or null), `sent_at`, `expires_at` (times), `actor_user_id` |
| `moments.announcement.changed` | A live announcement was edited in place (additive, #115) | event-wide, `public` | bot (edits its post, step 6) | the fields of `.sent`, plus `changed` (list of string: field names) |
| `moments.announcement.withdrawn` | A live announcement was withdrawn: by a person, or because its run-of-show item was cancelled or removed (additive, #115) | event-wide, `public` | bot (marks its post withdrawn, step 6) | `id` (string), `reason` (`withdrawn`, `item_cancelled`, `item_removed`, `ended_on_air`), `why` (string), `actor_user_id` |
| `moments.prefetch.changed` | The storyboards were saved or reset: the files their video steps need ahead (additive, #114) | event-wide, `public` | screen (adds them to the zones' `prefetch`) | `files` (list of object: `url` (a Screen file path), `zones` (list of string; empty: every zone)); [moments.md](moments.md#the-video-step-pv1) |
| `moments.sound.played` | Moments decided a sound for a zone's screens (additive, #113) | event-wide, `public` | screen | `zone_key` (string), `sound` (object: `id`, `cue`, `category`, `url`, `voice_url` (string or null), `volume` (0–1), `play_at`, `catch_up_until` (times), `interrupts` (boolean); [moments.md](moments.md#how-a-sound-is-decided-mockup-13)) |

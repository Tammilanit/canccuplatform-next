# Notify contract

Notifications to attendees' phones, and the API of the phone hub (a PWA, no store app) that shows them ([0022](../docs/decisions/0022-product-vision.md), the App track). The `notify` module owns both: it serves the hub under `/notify/`, keeps Web Push subscriptions, turns domain events into notifications and delivers them. Notify consumes events; other modules never know about phones, subscriptions or push.

**Machine-readable API: [notify.openapi.yaml](notify.openapi.yaml)** (OpenAPI 3.1). It is the source for paths, fields and status codes; this file explains them and adds the rules and events. Conventions (field names, times, error body): [README.md](README.md#conventions).

## Tenancy
- Every subscription, preference, notification and check-in belongs to one event, which is one tenant ([0013](../docs/decisions/0013-multi-tenant-core.md)). The tenant comes from the request's hostname; a subscription made on one event's hostname never receives another event's notifications.
- Every row carries `tenant_id` under row-level security; the topic registry itself is global (one set of topic types for the platform), while each event's configuration, custom topics, choices and follows carry `tenant_id`. Notify consumes each tenant's streams with the tenant set per message (0013 item 7). Its schedulers (quiet hours, caps, check-in codes) are keyed by tenant.
- Users are global (0013 item 30); a user's subscriptions and preferences are per event.
- **When the event is archived** (`tenants.status.changed` with `to: archived`, [tenants.md](tenants.md#lifecycle)), Notify deletes all of its subscriptions, subscription tokens, preferences, channel choices, follows and notifications at once, and stops delivering. Check-ins are presence data and are deleted 30 days after the archive (0022), on `tenants.retention.reached` with `data_class: "presence"` ([tenants.md](tenants.md#privacy-and-retention)).

## Who can do what
| | Guest (no account, or not signed in) | Signed-in attendee (a member of the event, [tenants.md](tenants.md#joining-the-event)) |
|---|---|---|
| Subscribe to push | Event-wide topics | Event-wide and personal topics |
| Choose channels (push, Discord DM) and follow entities such as games | No | Yes |
| Manage the subscription | With its subscription token | With the session, or the token |
| Read notifications | Event-wide ones with `public` audience | Also `attendees` ones and their own personal ones |
| Check in by the rotating QR | No | Yes |
| Privacy: export, delete | Delete the subscription | Export and delete everything Notify holds on them |

Personal topics need sign-in: a guest asking for one gets 401 `sign_in_required`. A guest who signs in later claims the subscription, which then belongs to the user.

- **A guest** is an anonymous push subscription: no user, no Person and never named by an event ([events.md](events.md#people-in-events)), so a guest gets event-wide notifications only.
- **A signed-in attendee** is a user who is a member of the event. Every account is a Discord account ([tenants.md](tenants.md#users-roles-and-membership)), so every signed-in attendee can choose Discord DMs; a person without an account stays a guest.
- **Attendee-only notifications** (audience `attendees`) go to members only. Membership needs the venue or the event's own link ([tenants.md](tenants.md#joining-the-event)), so signing in from anywhere else gets none of them.

## Topics and sources
A topic is what an attendee opts into ("Schedule", "Games you follow"). Notify knows no topic in its code: every topic is a **topic type** in the registry below, registered by the module that owns its source events, and Notify turns events into notifications by the registration alone. Adding a topic of any kind is therefore a registration, never a change to Notify.

Each topic type has an event-wide part, a personal part, or both. An attendee opts in per topic and part, per channel ([Per-person channels and follows](#per-person-channels-and-follows)), and on each phone per subscription; the defaults are what a new subscription or a new member gets. Everything is optional per event: an event offers a topic only while it is enabled there (see Per-event configuration).

**The built-in topic types**, each written as a registration (the fields are explained under Topic registry). Event names marked provisional are fixed by the event catalog and each module's contract when they are written; the registrations follow those names, additively.

| Topic | Owner | Part: scope (push, DM by default) | Trigger event | Recipients | Filter, dedupe | Urgent |
|---|---|---|---|---|---|---|
| `schedule` | agenda | event: event (on, off) | `agenda.reminder.triggered` | `data.item.visibility` | kind not `quiet_hours`; `data.lead_minutes` `nearest_in` `data.leads_minutes` to param `lead_minutes` (default 10; on a tie the larger), so an item with leads `[15]` is still announced, at 15, and one with `[]` never | no |
| | | | `agenda.item.delayed`, `agenda.item.cancelled` | `data.item.visibility` | kind not `quiet_hours`; `data.item.starts_at` `within_minutes` 120; a delay only when `data.announce` is `true` (a quiet shift is never announced, [agenda.md](agenda.md#notification-channels)); dedupe by `correlation_id` and `audience`, so a delay with `following` gives one notification per audience, for the earliest shifted item it may see | no |
| | | | `agenda.item.announced` | `data.item.visibility` | kind not `quiet_hours`; one notification per announcement (dedupe by the event's `id`); title the item's, body the organiser's `data.message` (empty when none was given) | no |
| | | personal: entity `agenda_item` (on, off) (additive, #1556) | `agenda.reminder.triggered`, `agenda.item.delayed`, `agenda.item.cancelled` | followers of `data.item.id` among current members, in the item's audience | kind not `quiet_hours`; the reminder at the same lead as the event part's; a delay only when `data.announce` is `true`, a delay and a cancellation at any distance from the start (the follower asked for this item); the key adds the item's id, so it never takes the event part's; a follower who also gets the event part's notification of the same source event gets this one only (Delivery rules); a removed item's follows go (`agenda.item.removed`) | no |
| `announcements` | moments | event: event (on, off) | `moments.announcement.sent` | `public` | only when `data.channels.push` is `true` (the composer's "Push to phones", [moments.md](moments.md#announcements-115)) | `data.urgent` |
| `food` | pizza | event: event (off, off); personal: user (on, off) | `pizza.order.opened`, `pizza.order.closing` (the last call), `pizza.order.closed` | event: `public` | — | no |
| | | | `pizza.order.placed`, `pizza.order.arrived`, `pizza.order.cancelled` | personal: `data.user_ids` (each person with a pizza in the order) | `placed`: one text with the estimate, one without; `arrived`: one with the pickup place, one without | no |
| | | | `pizza.item.changed`, `pizza.item.removed` (someone else changed or removed a person's pizza) | personal: `data.user_id` | `removed`: only when `data.by_owner` is `false` | no |
| | | | `pizza.share.ready`, `pizza.share.changed`, `pizza.share.paid` (a person's share of the order's money, #703; never an amount) | personal: `data.user_ids`, or `data.user_id` for `paid` (never the payer) | by `data.settle_to` and `data.reason` | no |
| | | | `pizza.reminder.triggered` (a stalled order's holder and the crew; the hand-out nudge, D12; the payment reminder, #703) | personal: `data.user_id` (the one person it is for) | one trigger per `data.kind` (and `data.role` for `not_paid`) | no |
| | | | `pizza.reader.stopped` (the AI reader stopped on a refused key or an empty account, #789) | personal: `data.user_ids` (the crew) | one trigger per `data.reason` | no |
| `tournament` | tournament | event: event (off, off); personal: user (on, off) | `tournament.registration.opened`, `tournament.registration.reopened` (additive, #948) | event: `public` | — | no |
| | | | `tournament.registration.last_call` (additive, #948) | event: `public`; personal: `data.user_ids` (who asked to be reminded) | two triggers, `audience` in `dedupe_by`, so both are sent | no |
| | | | `tournament.match.called` | personal: `data.user_ids` (each player of the match) | additive (#1648): one trigger per spot of the match (the spot's parts, [tournament.md](tournament.md#the-screens-read)), its Finnish text naming the spot ("Yläkaavion välierä · Ottelu 2"), then one without `where`, the matches module's label, for a match without parts; all share the event's key, so the first that matches is sent | yes |
| | | | `tournament.player.where_to_go` (additive, #948, D11) | personal: `data.user_ids` (the one player not in voice) | one text with the team, one without (solo), each naming the room, or none when `data.room` is null; expires after 60 minutes | yes |
| | | | (`tournament.checkin.opened` is not registered: check-in is presence in the tournament, D6) | | | |
| `finals` | bot | event: event (off, off) (additive, #1729) | `bot.finals.signup_opened`, `bot.finals.champions` ([finals.md](finals.md#events)) | event: `public` | — | no |
| | | personal: user (on, off) (additive, #1733) | `bot.finals.match_ready` ([bot.md](bot.md#finals-match-messages)) | personal: `data.user_id` (the one player it is for) | one text for a numbered match, one for a series; expires after 60 minutes | no |
| `play` | games | personal: user (on, off) | `games.session.invited` (provisional) | `data.user_id` | — | no |
| `game` | games | personal: entity `game` (on, off) | `games.surge.started` (#1263) | followers of `data.game.id` among current members (audience `attendees`, narrower than the event's `public`), also of a game nobody has played at the event | "<game> is hot", text only; expires when the surge ends (`games.surge.ended`, `expires_on`) or after 30 minutes; when a game surges is the games module's rule and settings ([games.md](games.md#surges)); registration in full below | no |
| | | | `games.lfg.opened` (provisional, once LFG exists) | followers of `data.game.id` among current members | — | no |

Every channel list above is `push` and `discord_dm`. A member follows any number of run-of-show items (D7 A of [the App track's plan](../docs/briefs/track-app.md#what-the-answers-decide), in place of the one item decided on #160), from Schedule's star (The hub) or this API's follows. Every trigger of `schedule` also carries `channels_field: data.item.notify_channels`, so the organiser's per-item and per-kind channel choice applies ([agenda.md](agenda.md#notification-channels)). The `game` topic follows merges of catalogue entries through `games.game.merged`.

The `schedule` registration in full, as the agenda module sends it:

```json
{"key": "schedule", "owner": "agenda", "title": "Schedule",
 "description": "Reminders, delays, cancellations and announcements of the run-of-show",
 "parts": {"event": {"scope": "event", "channels": ["push", "discord_dm"],
                     "defaults": {"push": true, "discord_dm": false}},
           "personal": {"scope": "entity", "channels": ["push", "discord_dm"],
                        "defaults": {"push": true, "discord_dm": false},
                        "entity": {"type": "agenda_item",
                                   "removed": {"event": "agenda.item.removed", "id": "data.item_id"}}}},
 "params": [{"key": "lead_minutes", "type": "integer", "min": 1, "max": 1440, "default": 10,
             "description": "The reminder lead time that becomes a notification"}],
 "triggers": [
  {"event": "agenda.reminder.triggered", "part": "event", "audience": {"field": "data.item.visibility"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"},
             {"field": "data.lead_minutes", "op": "nearest_in", "list": "data.leads_minutes", "param": "lead_minutes"}],
   "title": "{data.item.title} at {data.item.starts_at|time}", "body": "Starts in {data.lead_minutes} min",
   "fi": {"title": "{data.item.title} klo {data.item.starts_at|time}", "body": "Alkaa {data.lead_minutes} min päästä"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.starts_at"},
  {"event": "agenda.item.delayed", "part": "event", "audience": {"field": "data.item.visibility"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"},
             {"field": "data.item.starts_at", "op": "within_minutes", "value": 120},
             {"field": "data.announce", "op": "eq", "value": true}],
   "dedupe_by": ["correlation_id", "audience"],
   "title": "{data.item.title} moved", "body": "Now at {data.item.starts_at|time} ({data.minutes|signed} min)",
   "fi": {"title": "{data.item.title} siirtyi", "body": "Nyt klo {data.item.starts_at|time} ({data.minutes|signed} min)"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.starts_at"},
  {"event": "agenda.item.cancelled", "part": "event", "audience": {"field": "data.item.visibility"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"},
             {"field": "data.item.starts_at", "op": "within_minutes", "value": 120}],
   "title": "{data.item.title} cancelled", "body": "Planned for {data.item.planned_starts_at|time}",
   "fi": {"title": "{data.item.title} peruttu", "body": "Piti olla klo {data.item.planned_starts_at|time}"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.starts_at"},
  {"event": "agenda.item.announced", "part": "event", "audience": {"field": "data.item.visibility"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"}],
   "title": "{data.item.title}", "body": "{data.message}",
   "fi": {"title": "{data.item.title}", "body": "{data.message}"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.ends_at", "expires_after_minutes": 60},
  {"event": "agenda.reminder.triggered", "part": "personal", "audience": {"field": "data.item.visibility"},
   "recipients": {"entity_field": "data.item.id"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"},
             {"field": "data.lead_minutes", "op": "nearest_in", "list": "data.leads_minutes", "param": "lead_minutes"}],
   "dedupe_by": ["id", "data.item.id"],
   "title": "{data.item.title} at {data.item.starts_at|time}", "body": "Starts in {data.lead_minutes} min",
   "fi": {"title": "{data.item.title} klo {data.item.starts_at|time}", "body": "Alkaa {data.lead_minutes} min päästä"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.starts_at"},
  {"event": "agenda.item.delayed", "part": "personal", "audience": {"field": "data.item.visibility"},
   "recipients": {"entity_field": "data.item.id"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"},
             {"field": "data.announce", "op": "eq", "value": true}],
   "dedupe_by": ["id", "data.item.id"],
   "title": "{data.item.title} moved", "body": "Now at {data.item.starts_at|time} ({data.minutes|signed} min)",
   "fi": {"title": "{data.item.title} siirtyi", "body": "Nyt klo {data.item.starts_at|time} ({data.minutes|signed} min)"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.starts_at"},
  {"event": "agenda.item.cancelled", "part": "personal", "audience": {"field": "data.item.visibility"},
   "recipients": {"entity_field": "data.item.id"},
   "channels_field": "data.item.notify_channels",
   "where": [{"field": "data.item.kind", "op": "ne", "value": "quiet_hours"}],
   "dedupe_by": ["id", "data.item.id"],
   "title": "{data.item.title} cancelled", "body": "Planned for {data.item.planned_starts_at|time}",
   "fi": {"title": "{data.item.title} peruttu", "body": "Piti olla klo {data.item.planned_starts_at|time}"},
   "url": "/notify/schedule/{data.item.id}", "expires_at": "data.item.starts_at"}]}
```

The `announcements` registration in full, as the moments module sends it (D20; the sender holds `moments.announce`, so the urgent exception relies on that right):

```json
{"key": "announcements", "owner": "moments", "title": "Announcements",
 "description": "What the organisers announce to everyone at the event",
 "parts": {"event": {"scope": "event", "channels": ["push", "discord_dm"],
                     "defaults": {"push": true, "discord_dm": false}}},
 "triggers": [
  {"event": "moments.announcement.sent", "part": "event", "audience": {"value": "public"},
   "where": [{"field": "data.channels.push", "op": "eq", "value": true}],
   "urgent": {"field": "data.urgent"},
   "title": "{data.title}", "body": "{data.body}",
   "url": "/notify/", "expires_at": "data.expires_at"}]}
```

The `food` registration in full, as the pizza module sends it (step 5, D12; [pizza.md](pizza.md#events-version-1)). Its pages are pizza's: the attendee's order (`/pizza/orders/…`) and, for a reminder to the holder or the crew, the holder's page (`/pizza/hold/…`), which the crew may open too:

```json
{"key": "food", "owner": "pizza", "title": "Food",
 "description": "Group food orders: when one opens and closes, and the news of your own",
 "parts": {"event": {"scope": "event", "channels": ["push", "discord_dm"],
                     "defaults": {"push": false, "discord_dm": false}},
           "personal": {"scope": "user", "channels": ["push", "discord_dm"],
                        "defaults": {"push": true, "discord_dm": false}}},
 "triggers": [
  {"event": "pizza.order.opened", "part": "event", "audience": {"value": "public"},
   "title": "Pizza order open: {data.order.pizzeria.name}", "body": "Order {data.order.seq} closes at {data.order.closes_at|time}",
   "fi": {"title": "Pizzatilaus auki: {data.order.pizzeria.name}", "body": "Tilaus {data.order.seq} sulkeutuu klo {data.order.closes_at|time}"},
   "url": "/pizza/orders/{data.order.id}", "expires_at": "data.order.closes_at"},
  {"event": "pizza.order.closing", "part": "event", "audience": {"value": "public"},
   "title": "Order {data.order.seq} is closing at {data.closes_at|time}", "body": "Last call: add your pizza now",
   "fi": {"title": "Tilaus {data.order.seq} sulkeutuu klo {data.closes_at|time}", "body": "Viimeinen tilaisuus: lisää pizzasi nyt"},
   "url": "/pizza/orders/{data.order.id}/add", "expires_at": "data.closes_at"},
  {"event": "pizza.order.closed", "part": "event", "audience": {"value": "public"},
   "title": "Order {data.order.seq} closed", "body": "{data.order.pizzeria.name}: {data.order.pizza_count} pizzas",
   "fi": {"title": "Tilaus {data.order.seq} suljettu", "body": "{data.order.pizzeria.name}: {data.order.pizza_count} pizzaa"},
   "url": "/pizza/orders/{data.order.id}", "expires_after_minutes": 60},
  {"event": "pizza.order.arrived", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.order.pickup", "op": "exists"}],
   "title": "Pizza is here: order {data.order.seq}", "body": "Collect at {data.order.pickup}",
   "fi": {"title": "Pizza on täällä: tilaus {data.order.seq}", "body": "Nouda: {data.order.pickup}"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.order.arrived", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.order.pickup", "op": "eq", "value": null}],
   "title": "Pizza is here: order {data.order.seq}", "body": "{data.order.pizzeria.name}: come and get it",
   "fi": {"title": "Pizza on täällä: tilaus {data.order.seq}", "body": "{data.order.pizzeria.name}: tule noutamaan"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.order.cancelled", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "title": "Order {data.order.seq} was cancelled", "body": "{data.order.pizzeria.name}: your pizza was not ordered",
   "fi": {"title": "Tilaus {data.order.seq} peruttiin", "body": "{data.order.pizzeria.name}: pizzaasi ei tilattu"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.order.placed", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.order.estimate_at", "op": "exists"}],
   "title": "Order {data.order.seq} is called in", "body": "{data.order.pizzeria.name}: expected at {data.order.estimate_at|time}",
   "fi": {"title": "Tilaus {data.order.seq} on soitettu", "body": "{data.order.pizzeria.name}: odotetaan klo {data.order.estimate_at|time}"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.order.placed", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.order.estimate_at", "op": "eq", "value": null}],
   "title": "Order {data.order.seq} is called in", "body": "{data.order.pizzeria.name}: you will hear when it is here",
   "fi": {"title": "Tilaus {data.order.seq} on soitettu", "body": "{data.order.pizzeria.name}: kerromme, kun se on täällä"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.item.changed", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "title": "Your pizza in order {data.order_seq} was changed", "body": "The holder or the crew changed it: check it here",
   "fi": {"title": "Pizzaasi tilauksessa {data.order_seq} muutettiin", "body": "Tilauksen hoitaja tai tiimi muutti sitä: tarkista se tästä"},
   "url": "/pizza/orders/{data.order_id}"},
  {"event": "pizza.item.removed", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.by_owner", "op": "eq", "value": false}],
   "title": "Your pizza was taken out of order {data.order_seq}", "body": "The holder or the crew removed it",
   "fi": {"title": "Pizzasi poistettiin tilauksesta {data.order_seq}", "body": "Tilauksen hoitaja tai tiimi poisti sen"},
   "url": "/pizza/orders/{data.order_id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "open_past_target"}],
   "title": "Order {data.order.seq} is past its close time", "body": "Close it and call it in, or move the time",
   "fi": {"title": "Tilaus {data.order.seq} on yli sulkemisajan", "body": "Sulje ja soita se, tai siirrä aikaa"},
   "url": "/pizza/hold/{data.order.id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "closed_not_placed"}],
   "title": "Order {data.order.seq} is not called in yet", "body": "Closed {data.minutes} min ago: call {data.order.pizzeria.name}",
   "fi": {"title": "Tilausta {data.order.seq} ei ole vielä soitettu", "body": "Suljettu {data.minutes} min sitten: soita pizzeriaan {data.order.pizzeria.name}"},
   "url": "/pizza/hold/{data.order.id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "not_arrived"}],
   "title": "Has order {data.order.seq} arrived?", "body": "Mark it here when it comes",
   "fi": {"title": "Onko tilaus {data.order.seq} perillä?", "body": "Merkitse se tähän, kun se tulee"},
   "url": "/pizza/hold/{data.order.id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "released"}],
   "title": "Nobody holds order {data.order.seq}", "body": "Take it over and call it in",
   "fi": {"title": "Tilauksella {data.order.seq} ei ole hoitajaa", "body": "Ota se vastuullesi ja soita se"},
   "url": "/pizza/hold/{data.order.id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "not_collected"}],
   "title": "Your pizza is waiting", "body": "Order {data.order.seq} is here: come and get it",
   "fi": {"title": "Pizzasi odottaa", "body": "Tilaus {data.order.seq} on täällä: tule noutamaan"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.share.ready", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.settle_to", "op": "eq", "value": "payer"}],
   "title": "Order {data.order.seq}: pay {data.payer.name} your share", "body": "Your amount and how to pay are on your order",
   "fi": {"title": "Tilaus {data.order.seq}: maksa osuutesi henkilölle {data.payer.name}", "body": "Summasi ja maksutapa ovat tilauksessasi"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.share.ready", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.settle_to", "op": "eq", "value": "organiser"}],
   "title": "Order {data.order.seq}: your share is ready", "body": "Paid to the organiser after the event: your amount is on your order",
   "fi": {"title": "Tilaus {data.order.seq}: osuutesi on valmis", "body": "Maksetaan järjestäjälle tapahtuman jälkeen: summasi on tilauksessasi"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.share.changed", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.reason", "op": "eq", "value": "amount"}],
   "title": "Order {data.order.seq}: your share changed", "body": "See your new amount on your order",
   "fi": {"title": "Tilaus {data.order.seq}: osuutesi muuttui", "body": "Uusi summasi on tilauksessasi"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.share.changed", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.reason", "op": "eq", "value": "pay_to"}, {"field": "data.settle_to", "op": "eq", "value": "payer"}],
   "title": "Order {data.order.seq}: pay {data.payer.name}", "body": "How to pay changed: the details are on your order",
   "fi": {"title": "Tilaus {data.order.seq}: maksa henkilölle {data.payer.name}", "body": "Maksutapa muuttui: tiedot ovat tilauksessasi"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.share.changed", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.reason", "op": "eq", "value": "pay_to"}, {"field": "data.settle_to", "op": "eq", "value": "organiser"}],
   "title": "Order {data.order.seq}: pay the organiser", "body": "Your share is paid to the organiser after the event",
   "fi": {"title": "Tilaus {data.order.seq}: maksa järjestäjälle", "body": "Osuutesi maksetaan järjestäjälle tapahtuman jälkeen"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.share.paid", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "title": "Order {data.order.seq}: marked paid", "body": "{data.payer.name} has your payment marked",
   "fi": {"title": "Tilaus {data.order.seq}: merkitty maksetuksi", "body": "{data.payer.name} merkitsi maksusi"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "not_paid"}, {"field": "data.role", "op": "eq", "value": "member"}],
   "title": "Order {data.order.seq}: not marked paid yet", "body": "Your share and how to pay are on your order",
   "fi": {"title": "Tilaus {data.order.seq}: ei vielä merkitty maksetuksi", "body": "Osuutesi ja maksutapa ovat tilauksessasi"},
   "url": "/pizza/orders/{data.order.id}"},
  {"event": "pizza.reminder.triggered", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.kind", "op": "eq", "value": "not_paid"}, {"field": "data.role", "op": "eq", "value": "payer"}],
   "title": "Order {data.order.seq}: {data.count} not marked paid", "body": "See who still owes you",
   "fi": {"title": "Tilaus {data.order.seq}: {data.count} merkitsemättä maksetuksi", "body": "Katso, kuka on vielä velkaa"},
   "url": "/pizza/hold/{data.order.id}/money"},
  {"event": "pizza.reader.stopped", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.reason", "op": "eq", "value": "key_rejected"}],
   "title": "The AI reader stopped: its key was refused", "body": "Receipts are typed by hand until an admin sets a new key",
   "url": "/pizza/crew/settings"},
  {"event": "pizza.reader.stopped", "part": "personal", "recipients": {"user_field": "data.user_ids"},
   "where": [{"field": "data.reason", "op": "eq", "value": "out_of_credit"}],
   "title": "The AI reader stopped: out of credit", "body": "Add credit or raise the limit in the provider's Console; receipts are typed meanwhile",
   "url": "/pizza/crew/settings"}]}
```

The `tournament` registration in full, as the tournament module sends it (D11, #948; [tournament.md](tournament.md#events-version-1)). Its pages are the tournament's My sessions (`/tournament/`) and the hub's Play tab (`/notify/play`). The last call's two triggers carry `audience` in `dedupe_by`, so its event-wide and personal notifications are kept apart; the called match has one trigger per spot, its Finnish text naming the spot from the match's parts, before the one that keeps the label (#1648); where to go is urgent, one text for a team and one for a solo player:

```json
{"key": "tournament", "owner": "tournament", "title": "Tournament",
 "description": "Sign-ups, last calls, your matches and where to go",
 "parts": {"event": {"scope": "event", "channels": ["push", "discord_dm"], "defaults": {"push": false, "discord_dm": false}}, "personal": {"scope": "user", "channels": ["push", "discord_dm"], "defaults": {"push": true, "discord_dm": false}}},
 "triggers": [
  {"event": "tournament.registration.opened", "part": "event", "audience": {"value": "public"}, "title": "Sign-up open: {data.session.name}", "body": "Starts at {data.session.starts_at|time}", "fi": {"title": "Ilmoittautuminen auki: {data.session.name}", "body": "Alkaa klo {data.session.starts_at|time}"}, "url": "/tournament/", "expires_at": "data.session.registration_closes_at"},
  {"event": "tournament.registration.reopened", "part": "event", "audience": {"value": "public"}, "title": "Sign-up reopened: {data.session.name}", "body": "Open until {data.until|time}", "fi": {"title": "Ilmoittautuminen avattiin uudelleen: {data.session.name}", "body": "Auki klo {data.until|time} asti"}, "url": "/tournament/", "expires_at": "data.until"},
  {"event": "tournament.registration.last_call", "part": "event", "audience": {"value": "public"}, "dedupe_by": ["id", "audience"], "title": "Last call: {data.session.name}", "body": "Sign-up closes at {data.closes_at|time}", "fi": {"title": "Viimeinen tilaisuus: {data.session.name}", "body": "Ilmoittautuminen sulkeutuu klo {data.closes_at|time}"}, "url": "/tournament/", "expires_at": "data.closes_at"},
  {"event": "tournament.registration.last_call", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "dedupe_by": ["id", "audience"], "title": "Last call: {data.session.name}", "body": "You asked to be reminded: sign-up closes at {data.closes_at|time}", "fi": {"title": "Viimeinen tilaisuus: {data.session.name}", "body": "Pyysit muistutusta: ilmoittautuminen sulkeutuu klo {data.closes_at|time}"}, "url": "/tournament/", "expires_at": "data.closes_at"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "heat"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Erä", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "third"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Pronssiottelu", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "final"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Suurfinaali", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "final"}, {"field": "data.match.round_place", "op": "eq", "value": "second"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Uusintafinaali", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "single"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Finaali", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "single"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Finaali · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "single"}, {"field": "data.match.round_place", "op": "eq", "value": "semi-final"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Välierä", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "single"}, {"field": "data.match.round_place", "op": "eq", "value": "semi-final"}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Välierä · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "single"}, {"field": "data.match.round_place", "op": "exists"}, {"field": "data.match.round_place", "op": "not_in", "value": ["final", "semi-final", "second"]}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Kierros {data.match.round_place}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "single"}, {"field": "data.match.round_place", "op": "exists"}, {"field": "data.match.round_place", "op": "not_in", "value": ["final", "semi-final", "second"]}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Kierros {data.match.round_place} · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "upper"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Yläkaavion finaali", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "upper"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Yläkaavion finaali · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "upper"}, {"field": "data.match.round_place", "op": "eq", "value": "semi-final"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Yläkaavion välierä", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "upper"}, {"field": "data.match.round_place", "op": "eq", "value": "semi-final"}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Yläkaavion välierä · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "upper"}, {"field": "data.match.round_place", "op": "exists"}, {"field": "data.match.round_place", "op": "not_in", "value": ["final", "semi-final", "second"]}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Yläkaavion kierros {data.match.round_place}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "upper"}, {"field": "data.match.round_place", "op": "exists"}, {"field": "data.match.round_place", "op": "not_in", "value": ["final", "semi-final", "second"]}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Yläkaavion kierros {data.match.round_place} · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "lower"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Alakaavion finaali", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "lower"}, {"field": "data.match.round_place", "op": "eq", "value": "final"}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Alakaavion finaali · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "lower"}, {"field": "data.match.round_place", "op": "exists"}, {"field": "data.match.round_place", "op": "not_in", "value": ["final", "semi-final", "second"]}, {"field": "data.match.match_number", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Alakaavion kierros {data.match.round_place}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.match.round_side", "op": "eq", "value": "lower"}, {"field": "data.match.round_place", "op": "exists"}, {"field": "data.match.round_place", "op": "not_in", "value": ["final", "semi-final", "second"]}, {"field": "data.match.match_number", "op": "exists"}], "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: Alakaavion kierros {data.match.round_place} · Ottelu {data.match.match_number}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.match.called", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "urgent": true, "title": "Your match is called: {data.match.label}", "body": "{data.session.name}: join your room now", "fi": {"title": "Ottelusi kutsutaan: {data.match.label}", "body": "{data.session.name}: liity puhekanavallesi nyt"}, "url": "/notify/play"},
  {"event": "tournament.player.where_to_go", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.team", "op": "exists"}, {"field": "data.room", "op": "exists"}], "urgent": true, "title": "Go to {data.room.name} now", "body": "{data.session.name}: you play for {data.team}", "fi": {"title": "Mene nyt puhekanavalle {data.room.name}", "body": "{data.session.name}: pelaat joukkueessa {data.team}"}, "url": "/notify/play", "expires_after_minutes": 60},
  {"event": "tournament.player.where_to_go", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.team", "op": "eq", "value": null}, {"field": "data.room", "op": "exists"}], "urgent": true, "title": "Go to {data.room.name} now", "body": "{data.session.name} is starting: join the room", "fi": {"title": "Mene nyt puhekanavalle {data.room.name}", "body": "{data.session.name} alkaa: liity puhekanavalle"}, "url": "/notify/play", "expires_after_minutes": 60},
  {"event": "tournament.player.where_to_go", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.team", "op": "exists"}, {"field": "data.room", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: join your team's room", "body": "{data.session.name}: you play for {data.team}", "fi": {"title": "Ottelusi kutsutaan: liity joukkueesi puhekanavalle", "body": "{data.session.name}: pelaat joukkueessa {data.team}"}, "url": "/notify/play", "expires_after_minutes": 60},
  {"event": "tournament.player.where_to_go", "part": "personal", "recipients": {"user_field": "data.user_ids"}, "where": [{"field": "data.team", "op": "eq", "value": null}, {"field": "data.room", "op": "eq", "value": null}], "urgent": true, "title": "Your match is called: join the room", "body": "{data.session.name} is starting", "fi": {"title": "Ottelusi kutsutaan: liity puhekanavalle", "body": "{data.session.name} alkaa"}, "url": "/notify/play", "expires_after_minutes": 60}
]}
```

The `game` registration in full, as the games module sends it (D11, U5, U6, L4, #1263; [games.md](games.md#surges)). The push is text: Notify shows no images. Its link is the game's page in the hub (`/games/{id}`, served by the Games pages). It expires after 30 minutes, or at once when the surge ends (`expires_on`), so a push held back by quiet hours or the cap never says "is hot" about a game that went cold:

```json
{"key": "game", "owner": "games", "title": "Games you follow",
 "description": "When a game you follow gets hot at the event",
 "parts": {"personal": {"scope": "entity", "channels": ["push", "discord_dm"],
                        "defaults": {"push": true, "discord_dm": false},
                        "entity": {"type": "game",
                                   "merged": {"event": "games.game.merged", "from": "data.game_id", "into": "data.into_game_id"}}}},
 "triggers": [
  {"event": "games.surge.started", "part": "personal", "audience": {"value": "attendees"},
   "recipients": {"entity_field": "data.game.id"},
   "title": "{data.game.name} is hot", "body": "{data.players} playing right now. Join them?",
   "fi": {"title": "{data.game.name} on nyt kuuma", "body": "{data.players} pelaa juuri nyt. Mukaan?"},
   "url": "/games/{data.game.id}", "expires_after_minutes": 30,
   "expires_on": {"event": "games.surge.ended", "entity_field": "data.game.id"}}]}
```

The `finals` registration in full, as the bot module sends it (additive, #1729; U9 A of [the Finals brief](../docs/briefs/track-finals.md#plan); [finals.md](finals.md#events)). The bot tells the mini tourney's news as its own `bot.finals.*` events, so it owns the topic. The event-wide part is off for everybody until they pick it; no link (the news points to `/finals` in Discord). A push held back by quiet hours or the cap is dropped after 12 hours. Additive (#1733): the personal part, on by default (the person signed up for the tourney themselves), is the message that their match is ready, `bot.finals.match_ready` for one person with an account here ([bot.md](bot.md#finals-match-messages)); one text for a match with a number, one for a series, which has none; additively (#1731), each with the team's voice room named with its Discord link when the bot made one (`data.room`, else null: the one link in the topic). The bot holds it through quiet hours itself and sends it only while the match is open, so it is not urgent and is dropped after an hour:

```json
{"key": "finals", "owner": "bot", "title": "Finals",
 "description": "When a Finals mini tourney opens for sign-up, and its champions",
 "parts": {"event": {"scope": "event", "channels": ["push", "discord_dm"],
                     "defaults": {"push": false, "discord_dm": false}},
           "personal": {"scope": "user", "channels": ["push", "discord_dm"],
                        "defaults": {"push": true, "discord_dm": false}}},
 "triggers": [
  {"event": "bot.finals.signup_opened", "part": "event", "audience": {"value": "public"},
   "title": "Finals sign-up is open: {data.season.name}",
   "body": "Sign up with /finals in Discord. No team needed: we draw them.",
   "fi": {"title": "Finals-ilmoittautuminen auki: {data.season.name}",
          "body": "Ilmoittaudu Discordissa komennolla /finals. Joukkuetta ei tarvita: arvomme joukkueet."},
   "expires_after_minutes": 720},
  {"event": "bot.finals.champions", "part": "event", "audience": {"value": "public"},
   "title": "{data.season.name}: the champions",
   "body": "{data.champions.name} won the Finals mini tourney.",
   "fi": {"title": "{data.season.name}: mestarit",
          "body": "{data.champions.name} voitti Finals-miniturnauksen."},
   "expires_after_minutes": 720},
  {"event": "bot.finals.match_ready", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.match.number", "op": "exists"},
             {"field": "data.room", "op": "eq", "value": null}],
   "title": "Your match is ready: {data.round.name}, match {data.match.number}",
   "body": "You are in {data.team.name}: {data.players}. Against {data.against}. The lobby code: /finals in Discord.",
   "fi": {"title": "Ottelusi on valmis: {data.round.name}, ottelu {data.match.number}",
          "body": "Olet joukkueessa {data.team.name}: {data.players}. Vastassa {data.against}. Aulan koodi: /finals Discordissa."},
   "expires_after_minutes": 60},
  {"event": "bot.finals.match_ready", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.match.number", "op": "exists"},
             {"field": "data.room", "op": "exists"}],
   "title": "Your match is ready: {data.round.name}, match {data.match.number}",
   "body": "You are in {data.team.name}: {data.players}. Against {data.against}. The lobby code: /finals in Discord. Your voice room: {data.room.name} {data.room.link}",
   "fi": {"title": "Ottelusi on valmis: {data.round.name}, ottelu {data.match.number}",
          "body": "Olet joukkueessa {data.team.name}: {data.players}. Vastassa {data.against}. Aulan koodi: /finals Discordissa. Puhekanavasi: {data.room.name} {data.room.link}"},
   "expires_after_minutes": 60},
  {"event": "bot.finals.match_ready", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.match.number", "op": "eq", "value": null},
             {"field": "data.room", "op": "eq", "value": null}],
   "title": "Your match is ready: {data.round.name}",
   "body": "You are in {data.team.name}: {data.players}. Against {data.against}. The lobby code: /finals in Discord.",
   "fi": {"title": "Ottelusi on valmis: {data.round.name}",
          "body": "Olet joukkueessa {data.team.name}: {data.players}. Vastassa {data.against}. Aulan koodi: /finals Discordissa."},
   "expires_after_minutes": 60},
  {"event": "bot.finals.match_ready", "part": "personal", "recipients": {"user_field": "data.user_id"},
   "where": [{"field": "data.match.number", "op": "eq", "value": null},
             {"field": "data.room", "op": "exists"}],
   "title": "Your match is ready: {data.round.name}",
   "body": "You are in {data.team.name}: {data.players}. Against {data.against}. The lobby code: /finals in Discord. Your voice room: {data.room.name} {data.room.link}",
   "fi": {"title": "Ottelusi on valmis: {data.round.name}",
          "body": "Olet joukkueessa {data.team.name}: {data.players}. Vastassa {data.against}. Aulan koodi: /finals Discordissa. Puhekanavasi: {data.room.name} {data.room.link}"},
   "expires_after_minutes": 60}]}
```

**Quiet hours** are not a topic: Notify follows `agenda.item.added`, `.changed`, `.delayed`, `.cancelled` and `.removed` of `quiet_hours` items, and `agenda.items.cloned`, to time them (Delivery rules), whether or not the change was announced (`data.announce`).

## Topic registry
### Topic types
A topic type (`TopicType` in the OpenAPI file) is a registration:

| Field | Meaning |
|---|---|
| `key` | Lowercase `snake_case`, 1–32 characters. Module keys have no prefix; an event's own topics start with `custom_` (see Custom topics) |
| `owner` | The module that registered it |
| `title`, `description` | Text for people; the hub shows them on the preferences page |
| `parts` | `event` and/or `personal`. Each part has a `scope`, the `channels` a person may pick from (`push`, `discord_dm`) and their `defaults`. The event part's scope is always `event`. The personal part's scope is `user` (the trigger event names its recipients) or `entity` (its recipients are the people who follow one entity, for example one game; see Follows) |
| `parts.personal.entity` | For scope `entity`: the entity `type` (e.g. `game`), and optionally `merged` and `removed`: the events that tell Notify an entity was merged into another (`event`, the paths `from` and `into`) or is gone (`event`, the path `id`), so Notify moves or deletes the follows |
| `params` | Parameters an event admin sets per event (`key`, `type`: `integer`, `boolean` or `string`, `default`, and `min` and `max` for integers, `description`). Triggers refer to them as `param` |
| `triggers` | The domain events that create notifications (below) |

Each **trigger** maps one event type to one part:

| Field | Meaning |
|---|---|
| `event` | The event type, as in the event catalog ([events.md](events.md)) |
| `part` | `event` or `personal` |
| `audience` | Event part: `{"field": "<path>"}` naming the event's visibility, or `{"value": "public"}` or `{"value": "attendees"}`. It must be the event's audience as the catalog lists it, or narrower (`attendees` for a `public` event). `crew` and system events never reach phones: Notify drops them before anything else, so they never take a dedupe key either |
| `recipients` | Personal part, scope `user`: `{"user_field": "<path>"}`, a path to a user id or a list of user ids. Recipients resolve from these user ids alone: `null` and unknown ids are dropped, and Notify never reads a Person, a name or a Discord id from the event ([events.md](events.md#people-in-events)); everything else about a recipient (subscriptions, choices, the Discord id for a DM) is looked up by the user id. Scope `entity`: `{"entity_field": "<path>"}`, a path to the entity id, plus `audience` as for the event part: only followers in that audience get it |
| `where` | Conditions that must all hold (below); optional |
| `channels_field` | Optional path to a list of channels in the event (such as the agenda's `notify_channels`). Notify then delivers only on channels in that list |
| `dedupe_by` | Paths whose values make one notification; default the event's `id`. `audience` stands for the audience the notification goes to. Missing values count as the event's `id`. The key is always scoped to the topic (see Dedupe under Delivery rules) |
| `urgent` | `true`, `false` (default) or `{"field": "<path>"}` to a boolean |
| `title`, `body`, `url` | Templates (below). `url` is a page of the hub, relative to the event's hostname |
| `expires_on` | Personal part, scope `entity` only (additive, #1263): `{"event", "entity_field"}`, an event the owner emits and the path to the entity's id in it. When it arrives, the topic's notifications for that entity that have not expired expire at once, its custom topics' too, so what is still held back (quiet hours, the cap) is never sent and the inbox drops it. The `game` topic expires "<game> is hot" when the surge ends |
| `expires_at` or `expires_after_minutes` | A path to a time in the event, or minutes after creation. Default: 12 hours for a personal notification; an event-wide trigger names one. A trigger may name both: the path's time wins, and the minutes apply when its value is missing or `null` (an announced agenda item with no `ends_at` expires 60 minutes after the announcement) |

- **Paths** are dot paths into the envelope: `data.item.kind`, `correlation_id`. A path that is missing makes a condition false and a template value empty; a `null` value also fills a template with nothing.
- **Conditions:** `{"field", "op", ...}` with `op` one of `eq`, `ne`, `in`, `not_in` (against `value`, or `param`), `exists`, `within_minutes` (the time at `field` is at most `value` minutes from now, and not past), `nearest_in` (the number at `field` is the element of the list at `list` nearest to `param`, on a tie the larger).
- **Templates** put values into text with `{<path>}` or `{param.<key>}`, with an optional formatter: `|time` (hours and minutes in the event's time zone), `|date`, `|signed` (+15, −5). Templates are English and are filled in by Notify, so payload rules still hold (Web Push): no text travels through the push service. A trigger may also write its `title` and `body` in Finnish, as `"fi": {"title": …, "body": …}` (both, the same rules; additive, #1601): the formatters then write Finnish (`|time` 20.30, `|date` 14.11.2026), and each reader reads a notification in their language (The hub, Language): its details, the inbox, the bell page and a Discord DM. A trigger without it, or a custom topic, reads as written in every language.
- A registration is checked on write: an unknown `op`, formatter, channel or part, a trigger whose part the type lacks, or a template longer than the notification fields allow is 400 `invalid_request`. Notify does not check event names or paths against other contracts; the owner's contract and its review do.

### Registering
- A module registers its topic types at start: `PUT /internal/notify/topic-types/{topic}` with the `TopicType`. The registry is global: a topic type is the same at every event, while its configuration is per event. The call is idempotent; a new version of the module sends its new registration, which replaces the old one. A key registered by another owner is 409 `topic_owned`. Every trigger's `event` must be one the `owner` module emits (its first part equals `owner`); others are 400 `invalid_request`, so a module can only turn its own events into notifications. Notify keeps every registration change (time, owner, old and new registration) in a history it never edits, and logs it. Internal network only, like the tenants module's internal endpoints ([tenants.md](tenants.md#resolving-the-tenant)).
- A module's topic types are part of its contract, listed in the table above or in the module's own contract, and change by the contract rules: adding a topic, part, trigger or parameter is additive; removing one is breaking.
- Notify reads every registration from its store at start, so a module that is down does not take its topics away.

### Per-event configuration
- `GET /api/notify/topic-types` → every topic type with this event's configuration. Right `notify.topics.write`.
- `PUT /api/notify/topic-types/{topic}/config` with `config_version` and any of `enabled`, `params` (values within the type's limits) and `channels` (the subset of the type's channels this event allows). Right `notify.topics.write`. A stale `config_version` is 409 `version_conflict`. Audited ([tenants.md](tenants.md#audit-log)).
- A disabled topic gets no notifications at this event and is not listed in `GET /api/notify/topics`; people's choices for it are kept for when it is enabled again.
- The settings `topics` and `schedule_lead_minutes` (Settings) are the same values as `enabled` and the `schedule` topic's `lead_minutes`, kept for the consumers that use them; writing either way changes both.

### Custom topics
An event admin adds a topic of the event's own by narrowing a registered one, without writing triggers: `PUT /api/notify/topic-types/{topic}` for a key starting with `custom_`, with `based_on` (a module's topic type), `title`, `description`, optional `defaults` per part and channel (a default may be `true` only where the base's default for that part and channel is `true`; anything else is 400 `invalid_request`, so a custom topic never opts people into a channel they did not choose), and `where` conditions that are added to every trigger of the base. Example: "Cosplay", based on `schedule`, where `data.item.kind` `eq` `cosplay`. Right `notify.topics.write`; send `revision` to replace (409 `version_conflict` when stale); `DELETE` removes it and the choices people made for it. Audited.

- A custom topic inherits the base's parts, audiences, recipients, channels, parameters and templates, and its defaults can only switch channels off, so it can only ever reach fewer people, on fewer channels, than its base, never others.
- When a source event matches a recipient through both a custom topic and its base, each topic still creates its own notification (their dedupe keys differ), and the collapse happens per recipient at delivery: a recipient who would get both gets only the custom topic's; everyone who gets only the base's still gets it.
- The same holds within one topic for a follower (additive, #1556): when a source event makes both an event-wide notification and a personal one of an entity-scoped part (a followed item's reminder, delay or cancellation), a phone or a DM that would get both gets only the personal one, and the inbox shows only it. A user-scoped part's personal notification covers nothing: the tournament's last call reaches someone who asked to be reminded through both parts.

## Per-person channels and follows
- **Channels:** a signed-in attendee picks, per topic and part, whether to get it by `push` and by `discord_dm`, with `PATCH /api/notify/me` (`channels`). Choices left out take the part's defaults. Push also needs the part switched on in the phone's subscription (Web Push), so a phone can be quieter than the person; a guest has only the subscription's switches.
- A notification reaches a person on a channel only when all of these allow it: the topic type's `channels`, the event's configuration, the event's `channels_field` when the trigger names one (for the agenda, the organiser's per-item, per-kind and per-event choice), and the person's own choice. The Discord DM fallback is the one exception: it follows `dm_fallback` (Delivery rules) and is held back only by an explicit choice, not by a default.
- **Follows:** for a topic with an entity-scoped personal part, a member follows entities: `PUT /api/notify/me/follows/{topic}/{entity_id}` (201, or 200 when already followed), `DELETE` (204), and `GET /api/notify/me/follows`. Guests cannot follow (401 `sign_in_required`); a topic without an entity part is 400 `not_followable`; at most 200 follows per person and event (409 `follow_limit`), a guard against abuse rather than a choice people meet: an event's run of show and its games fit many times over. Notify stores only the id: the owner module's API is where the hub finds the entities and their names, and a follow of an unknown id never matches.
- On the type's `merged` event Notify moves the follows to the entity merged into (one follow when a person followed both); on its `removed` event it deletes them.
- Channels and follows are personal data: they are in the export and gone with `DELETE /api/notify/me` (The hub, Privacy).

### Follower counts
`GET /internal/notify/follows/counts?tenant_id=&topic=` (additive, #1262) → `{topic, counts}`: per followed entity of the topic, `{entity_id, followers}`, ordered by `entity_id`; an entity nobody follows is not listed. Counts only: who follows stays with the person. Only the module named for the topic may call it, today the games module for `game`, for the catalogue's order ([games.md](games.md#the-order)); any other caller, or any other topic, gets 403 `service_forbidden`. An unknown `tenant_id` is 404 `not_found`. Internal network only.

## Web Push
- Standard Web Push: subscriptions from the browser's Push API, VAPID ([RFC 8292](https://www.rfc-editor.org/rfc/rfc8292)) and encrypted payloads (`aes128gcm`, [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)). The VAPID key pair is one per platform; the private key is a secret in the environment (`LANSTAGE_NOTIFY_VAPID_PRIVATE_KEY`), never in a setting or the database.
- `GET /api/notify/push-key` → the public key the hub passes to `PushManager.subscribe`.
- **Subscribe:** `POST /api/notify/subscriptions` with `push`, the browser's push subscription (`endpoint` and `keys`), and optionally `preferences` (missing ones take the defaults). With a session the subscription belongs to the user; without one it is a guest subscription. 201 returns the subscription and a `subscription_token`, shown only this once and stored only as a hash. The same `endpoint` subscribed again replaces the old subscription only when the caller owns it (the same user's session, or the old subscription's token), or is the browser that holds it (additive, #1558, E12 A of [the App track's plan](../docs/briefs/track-app.md#plan)): the same `keys.auth`, a secret only that browser and its push service have, so a browser that cleared its storage and lost the token turns alerts on again; otherwise 409 `subscription_exists`. A replacing subscription belongs to the session's user; without a session it keeps the old one's owner (#1578), so a member's browser that subscribes again signed out (an expired session) keeps their personal alerts, and may switch personal parts on.
- **Manage:** `GET`, `PATCH` (preferences) and `DELETE` (unsubscribe) on `/api/notify/subscriptions/{subscription_id}`, with the owner's session or `Authorization: Bearer <subscription_token>`. Anyone else gets 404 `not_found`. `PATCH` also takes `push` (additive, #1578), the browser's new push subscription after it rotated it: the subscription keeps its id, token, owner and switches, and pushes go to the new `endpoint` with the new `keys`; an endpoint another subscription holds is 409 `subscription_exists`. The hub's service worker sends it on `pushsubscriptionchange`, with the id and token the hub's pages keep where it can read them, so a browser that rotates its subscription keeps its alerts. When the `PATCH` answers 404 (the old endpoint expired, a push to it got 404 or 410 and the row was dropped before the browser rotated), the worker subscribes the browser anew (`POST /api/notify/subscriptions`, with the session when there is one) and keeps the new id and token beside the one they replace; the hub's pages take them over on their next load, and claim a guest's on the next signed-in visit. When the event refuses the new one, the pages turn alerts off.
- **Claim:** `POST /api/notify/subscriptions/{subscription_id}/claim` with a session and the token: the guest subscription becomes the user's, so personal topics can be switched on.
- **Payloads are minimal:** `{"v": 1, "id": "<notification id>", "topic": "<topic>", "urgent": false}`, under 256 bytes. No title, text or names travel through the push service. The hub's service worker loads the details from `GET /api/notify/notifications/{notification_id}` and shows them; if that fails it shows the topic's own words with the event's name, as the last hub page it saw drew them (E6 A), or plain words when it has none. A tap opens the notification's `url`, or the bell page.
- **The hostname's one service worker** (additive, #1558, D22 A): Notify serves it at `/notify/sw.js` for scope `/` (`Service-Worker-Allowed: /`, on every hostname, as it holds no event's data). A hostname keeps one worker per scope, so it holds every part that needs one: push (above) and admin's offline page, which it imports from admin (`/admin/static/sw.js`, [admin.md](admin.md#health)). Every page that registers a worker at `/` registers this file: every page with the hub's menu, on https or `localhost` (its menu script, #1559), the hub's when alerts are turned on, and every signed-in organiser page.
- **Offline** (additive, #1559; D19 A, E1 A, E14 A of [the App track's plan](../docs/briefs/track-app.md#plan)): the worker keeps Now (`/`), Schedule (`/notify/schedule`) and the bell page (`/notify/news`) as this browser last saw them, with the files they load (`/notify/static/`, the event's `tokens.css`, fonts and logo under `/theming/`), and answers them from its cache only when the network fails, each with a mark first in its `<main>` (first in the page's body on a page without one, the closed answer): "Offline, showing 18:40" (the time it was seen, in the device's time) and "Alerts and check-in need the network." It keeps only a page answered with `X-Lanstage-Offline: keep`, which Notify sends on those three pages as their reader may see them, or `X-Lanstage-Offline: closed` (additive, #1582), which Notify sends on them when the info-page mode keeps the reader out (`sign_in`, `venue_only`): that answer names nobody, and the worker keeps it in place of the reader's own page, so the shortcut says so offline too (an ended event's pages stay `keep`, to read). An answer with neither (a draft's "Not open yet" to a guest) drops that page's copy. Any other page and any server error pass through as they are. Signing out deletes the copies with the rest of the site's storage (admin's `Clear-Site-Data`), as they hold a person's own page.
- **The icon's number** (additive, #1559, L4 A): the unread count the bell shows is also set on the shortcut's icon where the device shows one (`navigator.setAppBadge`), and kept for the worker, which adds one for each push until a page counts again; the bell page clears it.
- **A guest's subscription token** stays in the browser's own storage for the event's hostname (D20 A), never in a cookie. The hub's pages read the caller's subscription with it (`Authorization: Bearer`), and signing in claims it (Claim).
- `Urgency: high` for urgent notifications, `normal` otherwise; the push `TTL` runs to the notification's `expires_at`.
- When the push service answers 404 or 410, the subscription is gone: Notify deletes it.
- **Delivery health** (#782): `GET /api/notify/delivery-health` → `https` (the request reached the event over https; without it phones cannot register), `push_key` (the platform's key is loaded), `devices` (`phones`, `pcs`: the event's subscriptions by device, read once from the User-Agent at subscribe, which is never stored) and `last_delivery` (`at`, `status` `sent` or `failed`, `error` in words; `null` when no push went out yet). Counts only. Right `notify.topics.write`.
- **Crew test** (#782): `POST /api/notify/test/crew` sends an urgent push "Test from <event>", expiring in an hour, to every device at the event of the people admin names as holding a role (`GET /internal/admin/people/with-role`, [admin.md](admin.md#settings)), never to guests or members without a role; it answers `recipients`, `sent`, `failed` and `queued` (devices still waiting behind a backlog, not failed). Each recipient gets a personal notification of topic `crew_test`, which is no topic type: never listed, configured or followed. At most once a minute per event (429 `rate_limited`); 503 `unavailable` when admin does not answer; 409 `module_off` while Notifications is switched off ([Feature flags](#feature-flags)). Right `notify.topics.write`, on an event that is not archived.

## Notifications and the inbox
- A notification has an `id` (random and unguessable, never a sequence), `topic`, `part` (`event` or `personal`), `audience` (`public`, `attendees` or `personal`), `title`, `body`, an optional `url` into the hub, `urgent`, `created_at` and `expires_at`. Event-wide ones expire when what they announce starts or ends; personal ones after 12 hours unless the source says otherwise.
- `GET /api/notify/notifications/{notification_id}`: a `public` one for anyone holding its id whom the event's info-page mode lets in; an `attendees` one only for current members of the event; a personal one only for its user. Otherwise 404 `not_found`.
- `GET /api/notify/inbox?since=` → the caller's notifications that have not expired, newest first: the event-wide ones of the caller's audience (`attendees` only for current members, also when the caller uses the token of a subscription whose user has left the event) and, with a session, their own personal ones. The inbox also holds notifications that were not pushed (cap, quiet hours, a topic part switched off). A follower's personal notification (an entity-scoped part's) covers the event-wide one of the same topic and source event, and a custom topic's its base's (Custom topics): the caller sees each piece of news once.

## Delivery rules
- **Who gets it:** an event-wide notification goes to every subscription of the event with that topic's event-wide part on (for `attendees`, only subscriptions of current members), and to the members who chose `discord_dm` for it. A personal one goes to its user, or for an entity-scoped part to the followers of the entity, on every channel they allow ([Per-person channels and follows](#per-person-channels-and-follows)).
- **Discord DMs:** Notify emits `notify.dm.requested` and the bot module sends the DM; Notify never talks to Discord. It does so for a person who chose `discord_dm` for the topic and part (`reason: channel`), event-wide notifications included, and as a **fallback** (`reason: fallback`) when a personal notification finds no active push subscription of its user, or every push failed, and both the event's setting `dm_fallback` and the user's own `dm_fallback` are on. Notify reads the user's Discord id from the tenants module (`GET /internal/tenants/users/{user_id}` or the kit's cache) when it requests the DM. **Whether a DM can go out** is the bot's to say: Notify follows `bot.guild.bound`, `bot.guild.unbound` and `bot.client.changed` ([bot.md](bot.md#events-version-1)) and requests DMs only while the event has a bound guild, its client is not `paused` or `failed`, and the bot is not switched off at the event (`bot.enabled`, [bot.md](bot.md#feature-flags)). Otherwise it requests none, neither by choice nor as fallback; the notification stays in the inbox, and the push still goes out. The fallback is governed by `dm_fallback` alone, not by the part's `discord_dm` default: it is sent unless the person explicitly set `discord_dm: false` for that topic and part (a choice left out is not an explicit one), or the topic or the event does not allow `discord_dm` at all. A person gets at most one DM per notification. Posts in the event's Discord channels are not Notify's: the bot makes them itself from the source events, on the channel `discord_channel` ([agenda.md](agenda.md#notification-channels)).
- **Info-page mode** ([tenants.md](tenants.md#info-page-mode)) applies to guests as it does to the agenda's `public` items. In mode `sign_in` guests cannot subscribe (403 `info_pages_closed`, the tenants contract's error), and existing guest subscriptions are kept but get no pushes until the mode opens again. In mode `venue_only` guests subscribe and read notification details only from the venue address; pushes still reach them, but off-site the hub cannot load the details and shows the generic text.
- **Quiet hours** are the event's `quiet_hours` items in the run-of-show, and only those: edit them there and Notify follows. They are optional: an event with no such items, or without the kind `quiet_hours`, has no quiet hours, and Notify holds nothing. Quiet hours are active while a scheduled `quiet_hours` item with visibility `public` or `attendees` is running (`starts_at` ≤ now < `ends_at`); `crew` items do not count. Notify keeps these items from the agenda events listed under Topics and sources and times them itself. It reads them again from `GET /api/agenda/items` on start-up, on `agenda.items.cloned` and when `agenda_version` jumps, so a cancelled, removed or moved item ends or moves quiet hours at once, and a restart during quiet hours keeps them. During quiet hours non-urgent pushes and DMs are held. When they end, held notifications that have not expired are sent, at most one per topic per recipient (the newest); the rest stay in the inbox.
- **Hourly cap:** at most `hourly_cap` deliveries (default 6) per recipient in any 60 minutes, pushes and DMs counted together (a push and a DM of the same notification count once); the recipient is the user, or the subscription for a guest. Over the cap a non-urgent notification is neither pushed nor sent as a DM and stays in the inbox. This also keeps the bot within Discord's rate limits.
- **Urgent:** only where the topic's trigger says so. Urgent notifications are pushed during quiet hours and over the cap, and count toward the cap. They never override an opt-out: a topic part or channel switched off gets nothing.
- **Dedupe:** events arrive at least once; Notify creates at most one notification per dedupe key. The key is the topic key plus the trigger's `dedupe_by` values (default the source event's `id`), so two topics, a custom topic and its base included, never share a key. Additive (#1648): an event's triggers are tried in the order the registration lists them, so of several that match it with the same key the first is sent. A trigger takes its key only when it actually creates a notification: after the audience check, the `where` conditions and the `channels_field` check (at least one Notify channel left) all pass. So an event that is dropped, for example a running item that a delay with `following` emits first but whose start has passed, leaves the key free for the next shifted item.

## Check-in by the rotating QR
- A door or desk screen shows a QR code that rotates: the URL `/notify/check-in?p=<purpose>&c=<code>`. The code is valid only briefly. Scanning it with the hub proves the attendee is at the venue now; a shared screenshot is useless a minute later.
- `GET /api/notify/check-in/code?purpose=` → `{"purpose", "code", "url", "valid_until", "rotates_at"}`. Right `notify.checkin.display`. Periods are `check_in_rotation_seconds` long (default 30), counted from the Unix epoch. The code for a period is the first 128 bits of HMAC-SHA256, under a per-event key, over the event id, the `purpose` and the period number, written in base64url without padding (22 characters). No code is stored: the server recomputes it.
- **Checking a code:** the server recomputes the code for the given purpose for the current and the previous period. A match is valid. A match for one of the 10 periods before those is 400 `code_expired`; anything else is 400 `code_invalid`. Codes are compared in constant time.
- `purpose` is `arrival` (arriving at the event) or `<module>:<ref>` for a check-in another module owns, for example `tournament:<session id>`.
- `POST /api/notify/check-ins` with `{"purpose", "code"}` (both from the QR) and a session (a member of the event) → 201 with the check-in and emits `notify.checkin.recorded`; the module named in `purpose` acts on it. The same user and purpose again → 200 with the first check-in, no new event. Errors: 400 `code_invalid`, 400 `code_expired`, 401 `not_signed_in`, 403 `not_a_member`.
- `GET /api/notify/check-ins/mine` → the caller's check-ins at this event.
- **The code's `url`** is absolute on the event's `primary_hostname`: `https://<primary_hostname>/notify/check-in?p=<purpose>&c=<code>`. While the event has no `primary_hostname` (none is active yet, or the IP-mode stack, [tenants.md](tenants.md#hostnames)) no absolute URL can be built, and `url` is the path alone, `/notify/check-in?p=<purpose>&c=<code>`. The path works on whichever of the event's hostnames shows it: a page that draws the QR resolves it against its own origin first, so the phone always gets a whole URL.
- **For the screen:** a door or Pulse screen is a device with no session, so the screen module's server fetches the code for it: `GET /internal/notify/check-in/code?tenant_id=&purpose=` answers as above, for the tenant the screen module serves ([screen.md](screen.md#widgets), `checkin_qr`). Internal network only ([README.md](README.md#conventions)).
- **The count, for the screen:** `GET /internal/notify/check-ins/count?tenant_id=&purpose=` → `{"purpose", "count"}`: how many members have checked in for that purpose at the event (each member once, as `POST /api/notify/check-ins` records them). Screen's Right now box shows it for `arrival` ([screen.md](screen.md#widgets), `stats`' `checked_in`) and reads it again on `notify.checkin.recorded`. A count names nobody, so it is not presence data. Internal network only.

## Status, for admin's control center
`GET /internal/notify/status?tenant_id=` (additive, #744) → `{"push_subscriptions", "last_push_at", "checked_in"}`: how many phones have push on at the event (Web Push subscriptions), when a push last reached a phone (the latest sent push delivery, RFC 3339, or null), and how many members checked in on arrival (as the count for the screen counts them). Admin's control center shows the first two on its Notifications tile and `checked_in` on its People tile ([admin.md](admin.md#the-control-center-and-the-crew-desk)). Counts only, naming nobody. Only admin may call it; any other caller gets 403 `service_forbidden`. An unknown `tenant_id` is 404 `not_found`. Internal network only.

## The hub
The hub is the attendee's pages, drawn on the server by Notify: Now at `/` and the rest under `/notify/` (the table below), which a phone can keep as a shortcut (theming's manifest and the hostname's one service worker, above). It is reached from the Pulse screen's QR handoff. It holds no data of its own; it reads each module's API with the attendee's session (or none, for a guest).

| The hub shows | For | From |
|---|---|---|
| Now (`/`, additive, #1557; L13 A, L3 A, L10 A, D5 A, D6 A, D18 B, E2 of [the App track's plan](../docs/briefs/track-app.md#plan)): the urgent announcement pinned on top and, at night, until when the quiet hours last; then the alerts card (below, #1558); then For you (your own things from each module's `me/summary`, in time order, [README.md](README.md#your-own-things-mesummary); left out when there are none), what is on now with its place and how far it has got, what is next with its delay and the time it was planned for, the crew's latest message (the newest live announcement that is not urgent), the open order that closes first with Join, the hot game with its art, its players and the star (to its Games page), and the Wi-Fi with one line on what the big screen's hero shows; each box only when it has something to say, and a module that is off or does not answer leaves its box out; on a PC two columns. Its place is the zone the screen's code names (`?zone=`, kept in the browser as the cookie `lanstage_zone`), else the event's first. It reads again when shown and once a minute while it is, and an unchanged answer is 304 (its `ETag`, which leaves out the progress bar's minute: the page moves the bar itself); a box whose words changed is marked once, an opened Wi-Fi password stays open, More's states follow the boxes, and nothing else moves. Its More sheet says how Food ("Order open"), Play ("Match 20:40") and Organiser tools ("Crew only") stand, from the same reads; no other page waits for them | Guests (no For you; the Wi-Fi without its password, with a way to sign in for it; a network that has none says "No password" to everyone, as a guest's venue info lists it whole) and members (For you and the password; a signed-in person `access.is_member` says no to gets neither, today's seam, P11); the info-page mode and a draft keep a guest out as the front door did (#750), under the poster without the menu, saying what happens to the alerts turned on there (#1559, E14 A: paused in `sign_in`, still arriving in `venue_only`); a draft's members see a Draft notice; an archived event says it has ended and its alerts have stopped | agenda `GET /api/agenda/now?zone=` (`zone` only for a key the agenda takes, which since #1707 is every zone key Screen allows, a hyphen too; anything else reads the whole event's now and next), Moments `GET /api/moments/announcements/live`, Screen `GET /api/screen/now?zone=`, pizza `GET /api/pizza/orders`, tenants `GET /api/tenants/current/venue-info` and each `me/summary` (the tournament's, pizza's and this API's), all read with the attendee's session as the browser would; the games' `GET /internal/games/surges/live` as a module (counts only). `GET /api/notify/me/summary` (members; 401 `not_signed_in`, 403 `not_a_member`): the caller's followed items of the `schedule` topic on now or still to come, at most three, by their start, each `item:<id>` ("On now" or "Followed", its location and its delay) linking its Schedule page; Now asks each `me/summary` in the language it speaks to the person (`lang`, #1604) |
| Now and next, the run-of-show | Guests (`public` items), members (also `attendees` items) | agenda API: `GET /api/agenda/now`, `GET /api/agenda/items` |
| Schedule (`/notify/schedule`, additive, #1556; D7 A, D6 A, E7 of [the App track's plan](../docs/briefs/track-app.md#plan)): one list per day with a day switch and filters (All, Followed, the kinds in use; #1573; a kind that still has its starter set's name reads in the page's language, one the organisers named or renamed as they wrote it, #1604), what runs now marked, a delay with the time it was planned for, a cancelled item struck through, and a star on each item still ahead that the `schedule` topic tells about (not quiet hours, not a crew item; #1573); one item's page (`/notify/schedule/{item_id}`), which every `schedule` notification opens and a PC shows beside the list; an item removed or over says so (404 for one not there); the page reads again when shown and once a minute while it is, and an unchanged answer is 304 (its `ETag`) | Guests (the stars ask them to sign in and come back to the item) and members (the stars follow; a signed-in person who is not a member is told following is for members); an archived event's schedule stays to read without stars; off while `agenda.enabled` is off, after a draft's or the info-page mode's refusal of a guest (#1573); a star stores a follow only where this API's would, and not while `agenda.enabled` is off (#1573) | agenda API: `GET /api/agenda/items` and `GET /api/agenda/kinds` with the attendee's session; the follows of the `schedule` topic's personal part (this API). `/notify/agenda` and `/notify/agenda/{item_id}`, which notifications sent before it link, redirect there (308) |
| Announcements | Guests and members | Moments' announcements ([moments.md](moments.md#announcements-115)): the live ones from `GET /api/moments/announcements/live` (additive, #780), on Now: an urgent one pinned on top until the crew lifts it, and the newest other one as the crew's latest message (#1557) |
| The bell (`/notify/news`, additive, #1558; U3 A, U6 A, D9 A of [the App track's plan](../docs/briefs/track-app.md#plan)): the news first, newest on top, a dot on what came after this browser's last visit and the bell's count of them; what we tell you about as switches, which are this browser's subscription's (Schedule, From the crew, Your own things on from the start, Food, Tournament and Finals (additive, #1729) off: each topic's registered defaults, none changed); one line on the hourly cap and the quiet hours; news that was held or capped keeps a small mark; for somebody signed in the devices that get their alerts, each removable, and the Discord messages per topic with the DM fallback (`/api/notify/me`) | Guests (event-wide news; Your own things asks them to sign in) and members; off while `notify.enabled` is off | This API: the inbox, the subscription and the person's choices |
| The alerts card (#1558, U4 A, E4 A, E15 A): one card on Now, then our own short question, and only its "Turn on alerts" asks the browser; "Not now" keeps the card away that day; a blocked browser gets the way to unblock it on the bell page, while Now leaves it out; plain http says alerts need the event's https address; Discord's own browser and an iPhone off the home screen each say what to do; an iPhone's "Turn on" opens the steps for its home screen (`/notify/app?for=alerts`, #1559, E3 A), as it shows alerts only to an app there | Guests and members; off while `notify.enabled` is off | This API: the push key and subscribe; claim on sign-in |
| Add a shortcut (`/notify/app`, additive, #1559; U5 A, E3 A, E15 A of [the App track's plan](../docs/briefs/track-app.md#plan); its words #1582: a visitor reads "shortcut", never "app", and the page says it is a web page, not an app from a store): the one way to the shortcut that works in this browser: the browser's own install, from our button; an iPhone's steps for its home screen (four with `?for=alerts`, ending in Turn on alerts; `?on=iphone` asks for them from another device); "You have the shortcut" when opened from it; on plain http that a shortcut needs the event's https address; else the browser's menu. On Now the offer of the shortcut (hidden until its script shows it): after alerts are on or on a second visit, where the browser can install, never when opened from the shortcut, beside the alerts card, on plain http, without a network or on the worker's offline copy (#1582); "Not now" keeps it away a week. The shortcut itself is theming's manifest ([theming.md](theming.md#the-phone-hub)), which every hub page links | Guests and members; off while `notify.enabled` is off; the info-page mode and a draft keep a guest out as on the bell page | Nothing but the event's name |
| Notifications, preferences, subscribe and unsubscribe | Guests and members | This API |
| Channels per topic, followed games | Members | This API (`/api/notify/me`, follows); the games for the follow list from the games API ([games.md](games.md)) |
| Games (`/games/`, additive, #1267): served by the games module in the hub's frame, a tab of [the hub's menu](#the-hubs-menu-and-route-map) (#1555) | Guests (counts, a sign-in card for the star) and members (follows, who plays, the wiki link and the crew's notes); off while `games.enabled` is off | The games module's pages ([games.md](games.md#the-games-pages)); the follows from this API with the attendee's session |
| Your order | Members | The pizza contract: the caller's own orders and their status |
| Your matches, match check-in | Members | The tournament contract: the caller's matches; check-in through `tournament:<ref>` codes here, only for sessions with check-in on ([events.md](events.md#tournament)) |
| Play (`/notify/play`, additive, #948, L1, D10): the urgent "where to go" pinned on top, my matches with my team, my room and who I play, my next sessions (each opening My sessions); a match's name in the reader's language from its spot's parts, the stored label only for a match without them (additive, #1657) | Members (a guest is asked to sign in, a signed-in non-member to join); off while `tournament.enabled` is off | The tournament contract: `GET /api/tournament/me/summary`, `GET /api/tournament/me/matches` and `GET /api/tournament/me/sessions`, read with the attendee's session ([tournament.md](tournament.md#sign-up-solo-members-only)); in the hub's menu (More on a phone) |
| Now playing: who plays which game, who is in voice | Members | The bot's read API ([bot.md](bot.md#who-plays-what)); the bus carries only counts |
| Check-in at arrival | Members | This API (`arrival`) |
| Join the event, from its own link or QR code (`/notify/join#code=<join_code>`) | Signed-in users; the page signs a guest in first | The tenants API: `POST /api/tenants/me/membership` with the code ([tenants.md](tenants.md#joining-the-event)) |
| Privacy | Members | See below |

### The hub's menu and route map
Additive (#1555; L2 A, L12 A, L8 A of [the App track's brief](../docs/briefs/track-app.md)). Every attendee page draws the hub's one menu: the event's logo and name, which lead to `/`, the bell at the right, and the bar. On a phone the bar sits at the foot with Now, Schedule, Games and More; More opens a sheet with Food, Play, Add a shortcut (#1559, #1582; hidden on plain http and when opened from the shortcut), Privacy, Organiser tools and Sign in or Sign out. On a PC one top row holds Now, Schedule, Games, Food, Play, More and the bell, and More holds the rest. The page's own entry is marked (`aria-current="page"`). A page with the menu draws no Privacy tag of its own, as Privacy is in the menu; signing in and the check-in steps, which have no menu, keep it. An entry whose module's `<module>.enabled` flag is off is not drawn, and an entry whose page is not served yet is not drawn either, so no entry leads nowhere. Organiser tools shows only for somebody with a right at the event and leads to the first organiser page they may open. The bell's count is the unread news of this browser (after the bell page's last visit here), read with its subscription token or the session: the menu loads Notify's `/notify/static/bell.js` beside the bell for it, on every page with the menu (#1578), as only the browser knows what it has seen; the bell page itself counts nothing, and the Theme studio's preview leaves the script out. The entries, their order, icons and words are packages/ui's `src/hub-bar.json`, which the TypeScript modules draw through `@lanstage/ui` and Notify through the kit; no module keeps a copy.

| Path | Page | Owner | In the menu |
|---|---|---|---|
| `/` | Now, the hub's first page (#1557), in the front door's place | Notify | Now; no menu while the page tells a visitor the event is closed to them (draft, info-page mode) |
| `/notify/schedule` and `/notify/schedule/{item_id}` | Schedule, one item | Notify, from the agenda's reads (#1556) | Schedule; off with `agenda.enabled` |
| `/games/` and below | Games | games | Games; off with `games.enabled` |
| `/pizza/` and below | Food, my order | pizza | Food (in More on a phone); off with `pizza.enabled` |
| `/notify/play` | Play | Notify, from the tournament's reads | Play (in More on a phone); off with `tournament.enabled` |
| `/tournament/` and below | My sessions, standings, champions, sharing a moment | tournament | Play is marked |
| `/notify/app` | Add a shortcut (#1559, #1582) | Notify | Add a shortcut, in More; off with `notify.enabled` |
| `/notify/language` | Language (additive, #1601): Follow the event, Suomi or English | Notify | Language, in More; off with `notify.enabled` |
| `/notify/privacy` | Privacy | Notify | Privacy, in More |
| `/notify/news` | The bell: news and alerts (#1558) | Notify | The bell; off with `notify.enabled` |
| `/notify/check-in` | Check-in | Notify | No menu on its steps (one task on a page); its done page has it |
| `/admin/sign-in` | Sign in | admin | No menu (one task on a page) |

**Privacy.** The hub's privacy page:
- **Names:** the page offers no way to hide a name: nicks on the event's Discord are public ([0034](../docs/decisions/0034-names-are-public.md)), and everyone is counted.
- **Export:** `GET /api/notify/me/export` returns everything Notify holds on the caller at this event (subscriptions without their keys, preferences, channel choices, follows, personal notifications, check-ins); the page collects every module's export and delete by the shared convention ([README.md](README.md#privacy-export-and-delete)).
- **Delete:** `DELETE /api/notify/me` (with a session) deletes all of it at this event and ends every push to the caller. A guest deletes its subscription, which is all Notify holds on a guest, with `DELETE /api/notify/subscriptions/{subscription_id}` and its token.
- **What this browser has given us** (additive, #1559, U12 A): a part of the privacy page, linked from the bell page (`/notify/privacy#browser`), for guests and members alike. It shows whether this browser's alerts are on and for which topics (`GET` on its subscription, with its token) and deletes it all with one button: the subscription at the event (`DELETE` with its token), the browser's push subscription, and everything the browser keeps of the hub (its `lanstage-` storage keys and the worker's copies). When the event cannot be reached it keeps everything, so the button can be tried again.
- `GET`/`PATCH /api/notify/me` reads and sets the caller's own `dm_fallback` (default on), `channels` and `language` (additive, #1601: `en`, `fi`, or `null` to follow the event's; default `null`), which the export carries too. `GET` also takes the bot's acting token for the person ([admin.md](admin.md#the-acting-token)), so the bot answers them in their own language (additive, #1607); `PATCH`, the export and the delete take only the person's own session.

**Language** (additive, #1601; D15 A of [the step 14 brief](../docs/briefs/step-14-hardening.md)). The event's language (admin's `language`, [admin.md](admin.md)) is the language of its attendee pages; each person may choose their own on `/notify/language` (a form: `POST` with `language` `follow`, `fi` or `en`, then back to the page; anything else is 400). The choice is kept in the browser, in the cookie `lanstage_lang` (`en` or `fi`, path `/`, a year, `SameSite=Lax`), which every module's attendee pages read, and for somebody signed in also with the person (`language` above), so it follows them to another device and their notifications come in it: when a member's stored choice differs from the browser's cookie, Notify's answer sets the cookie to it (#1604), so the other modules' pages follow it from then on. On an archived event the choice is kept in the browser only, nothing is stored, and the browser's choice wins over one stored before (#1604). `follow` deletes the cookie and the person's choice. A person's own choice comes first, then the browser's, then the event's. Every attendee page says its language in `<html lang>`. Organiser pages and the screens stay in English and in the event's language respectively, whatever the person chose.

## Feature flags
Per event, in the tenants module's flags ([flags.yaml](flags.yaml), [tenants.md](tenants.md#feature-flags)); a flag never saved is on.

| Flag | Default | Off |
|---|---|---|
| `notify.enabled` | on | Notifications is switched off at the event (#745) |

While `notify.enabled` is off:
- **Its pages:** every organiser page under `/notify/admin/` answers 404 with a page that says Notifications is not at this event, for guests too; its look (`/notify/static/`) still loads. It leaves the organiser menu (the shell's `menu.json`, module `notify`). Now (the event's base address), Schedule, the check-in, Play and the privacy page are the hub's, not Notifications', and stay.
- **No push and no DM goes out**, neither by hand nor from a source event: the crew test answers 409 `module_off`, and the consumer creates no notification from the events it follows (none in the inbox either, and no dedupe key is taken). Deliveries still waiting when it went off, held by quiet hours included, are dropped (status `skipped`), not kept: switched on again, nothing stale goes out late, and only what happens after that is notified. Entity merges, removals and `expires_on` ends still apply, and the quiet hours and the bot's state are still followed, so they are current when it is on again.
- **Its data stays:** subscriptions, preferences, channel choices, follows, the topic configuration and custom topics are kept, and the people's own API (`/api/notify/subscriptions`, `/api/notify/me` with export and delete, follows, the inbox) keeps answering, so a person can still read, export and delete what is theirs. `GET /internal/notify/status` keeps answering for admin.
- While the tenants module does not answer, the consumer and the sender count the event as on, as with no flag saved.

## Settings
Per event, through the admin settings API (module `notify`):

| Key | Type | Default | Meaning |
|---|---|---|---|
| `topics` | list of topic keys | every registered topic | Topics offered at this event; the same as each topic's `enabled` (Per-event configuration) |
| `hourly_cap` | integer, 1–60 | `6` | Pushes per recipient per 60 minutes, urgent ones over it |
| `dm_fallback` | boolean | `true` | Personal notifications fall back to a Discord DM |
| `schedule_lead_minutes` | integer | `10` | The `schedule` topic's parameter `lead_minutes`: the agenda reminder lead nearest to it becomes the notification |
| `check_in_rotation_seconds` | integer, 15–120 | `30` | How often check-in codes rotate |

## Rights
`notify.checkin.display` (fetch the rotating check-in codes), `notify.topics.write` (the event's topic configuration and custom topics), `notify.stats.read` (delivery counts per topic for admin; no recipients).

`notify.settings.write` (additive, #746: the notifications' settings; it changes the module's settings in admin's settings API and no other module's; the module's other crew see them read-only ([admin.md](admin.md#settings))).

**The "Notifications lead" preset** (`notify_lead`): `notify.checkin.display`, `notify.topics.write`, `notify.stats.read` and `notify.settings.write`, a name for that list as `screen_crew` is ([screen.md](screen.md#rights)).

## Events (version 1)
Envelope, naming and transport: [admin.md](admin.md#events). Both are personal. Listed in the catalog: [events.md](events.md).

| Type | When | `data` |
|---|---|---|
| `notify.dm.requested` | A notification should reach a user as a Discord DM | `user_id`, `discord_user_id` (from the user's link in the tenants module, never from the source event), `notification_id`, `topic`, `title`, `body`, `url`, `urgent`, `reason` (`channel`: the person chose DMs for the topic; `fallback`: no push reached them), `language` (additive, #1607: `en` or `fi`, the language of `title` and `body`: the person's own choice, else the event's) |
| `notify.checkin.recorded` | A member checked in by the rotating QR | `user_id`, `purpose`, `check_in_id`, `checked_in_at` |

## Dev only: the test-run cleanup
Only while `LANSTAGE_VERSION` is `dev`, and only for the tournament's service identity: `POST /internal/notify/dev/cleanup` and `/dev/residue`, each with the test run's scope ([tournament.md](tournament.md#dev-only-the-test-run-cleanup), #1034; the operations: [common.openapi.yaml](common.openapi.yaml) `DevCleanup` and `DevResidue`). The cleanup removes the notifications of the run's events and of agenda's events about its items (the public schedule ones, #1084) for every recipient, the event-wide ones too, with their deliveries and dedupe keys; and for each simulated person everything their own delete removes. The residue answers what is still there, and also counts notifications about one of the run's sessions, matches or items (`entity_id`, or named in their link), so an event the scope misses shows as not clean; both are safe to repeat.

## Not in this contract
The implementation, and a native store app (the hub is a PWA only).

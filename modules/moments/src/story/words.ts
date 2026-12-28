/**
 * The domain events a story fires on or ends with, in words (#638, P14): "a match is called",
 * as an item trigger reads "a tournament item starts" (P11), never `tournament.match.called`.
 */
import { DOMAIN_TYPES } from "./model.js";
import type { Trigger } from "./model.js";

const WORDS: Readonly<Record<keyof typeof DOMAIN_TYPES, string>> = {
  "tournament.registration.opened": "registration opens",
  "tournament.registration.closed": "registration closes",
  "tournament.checkin.opened": "check-in opens",
  "tournament.checkin.closed": "check-in closes",
  "tournament.match.called": "a match is called",
  "tournament.match.started": "a match starts",
  "tournament.match.finished": "a match ends",
  "tournament.round.started": "a tournament round starts",
  "pizza.order.opened": "a pizza order opens",
  "pizza.order.closing": "a pizza order is about to close",
  "pizza.order.placed": "a pizza order is placed",
  "pizza.order.arrived": "the pizzas arrive",
  "pizza.order.closed": "a pizza order closes",
  "pizza.order.done": "everyone got their pizza",
  "games.surge.started": "a game surges",
  "screen.photo.added": "a photo is added",
};

/** An event type in words, lower case; one not listed reads as its parts. */
export const eventWords = (type: string): string =>
  WORDS[type] ?? type.replace(/[._]+/g, " ").trim();

export const capital = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * What a trigger names by key, by the names people know (#1705): a scene by its name, a
 * run-of-show item by its title. A key with no name (the scene or item is gone) reads as it is.
 */
export interface TriggerNames {
  scene: (key: string) => string;
  item: (id: string) => string;
}
export const KEYS_ONLY: TriggerNames = { scene: (k) => k, item: (id) => id };

/** A milestone's count in words. */
export const COUNT_NAMES: Readonly<Record<string, string>> = {
  online: "People online",
  checkins: "Check-ins",
  photos: "Photos",
};
const countName = (c: string): string => COUNT_NAMES[c] ?? capital(c);

/**
 * A trigger in a few words, for its builder chip and the catalogue's card (#1697); the full
 * sentence is the chip's title. An item kind reads as words ("quiet hours").
 */
export function triggerChip(t: Trigger, names: TriggerNames = KEYS_ONLY): string {
  switch (t.kind) {
    case "item": {
      const when = t.anchor === "start" ? "starts" : "ends";
      if (t.item_id !== null) return `${names.item(t.item_id)} ${when}`;
      // No kinds and no item: the one picked when it is fired (#608), as the builder's sentence says.
      if (t.kinds.length === 0) return `One item (pick it) ${when}`;
      return `A ${t.kinds.map((k) => k.replaceAll("_", " ")).join(" or ")} item ${when}`;
    }
    case "domain":
      return `${capital(eventWords(t.type))}${t.final_only ? " · a final" : ""}`;
    case "clock":
      if (t.mode === "every")
        return `Every ${String(t.every_minutes)} min, ${t.from ?? ""}–${t.until ?? ""}`;
      if (t.mode === "daily") return `Every day at ${t.at ?? ""}`;
      if (t.mode === "once") return t.at === null ? "Once (set a time)" : `Once at ${t.at}`;
      return t.mode === "event_start" ? "The event starts" : "The event ends";
    case "take":
      return "By hand, from On air";
    case "scene":
      return `A zone ${t.change} ${names.scene(t.scene_key)}`;
    case "milestone":
      return t.at === null
        ? `${countName(t.count)}: a new peak`
        : `${countName(t.count)} reach ${String(t.at)}`;
  }
}

/** What each placeholder stands for, on the chip that inserts it (#1697): the token is the text's. */
const PLACEHOLDERS: Readonly<Record<string, string>> = {
  "event.name": "Event name",
  "event.ends_at": "Event end",
  "now.time": "Time now",
  "now.day": "Today",
  "item.title": "Item name",
  "item.starts_at": "Item start",
  "item.starts_in": "Time to the item",
  "item.ends_at": "Item end",
  "item.location": "Item place",
  "item.kind": "Item kind",
  "item.game": "Item game",
  "next.title": "Next item",
  "next.starts_at": "Next item start",
  "session.name": "Tournament",
  "session.game": "Tournament game",
  "checkin.closes_at": "Check-in closes",
  "match.label": "Match",
  "match.teams": "Teams",
  "round.number": "Round number",
  "winner.name": "Winner",
  "winner.names": "Winners",
  "winner.points": "Winner's points",
  "order.closes_at": "Order closes",
  "order.pickup": "Pickup place",
  "order.pizza_count": "Pizzas ordered",
  "order.seq": "Order number",
  "order.target_at": "Food expected",
  "game.name": "Game",
  "game.players": "Players",
  "scene.name": "Scene",
  "milestone.value": "Count reached",
};

/** A placeholder in words; one not listed reads as its parts. */
export const placeholderLabel = (name: string): string =>
  PLACEHOLDERS[name] ?? capital(name.replace(/[._]+/g, " ").trim());

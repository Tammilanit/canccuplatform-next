/**
 * A story's placeholders (contracts/moments.md, Storyboards; D10, SD3): the facts a trigger
 * fills when it fires, kept with the run, and a step's content filled from them when its round
 * starts, so "starts in 15 minutes" becomes "starts in 5 minutes" without a live binding. A
 * placeholder never shows raw: what a run lacks takes its fallback, or the empty text. Pure.
 */
import { clock } from "@lanstage/kit/i18n";
import type { Language } from "@lanstage/kit/i18n";
import { qrView } from "../content.js";
import { minutesText, own, startsIn } from "../announce/text.js";
import type { RunItem } from "../announce/store.js";
import { labelParts, matchLabel } from "../match-label.js";
import { DOMAIN_TYPES, PASSED, TOKEN } from "./model.js";
import { localParts } from "./schedule.js";

type Data = Record<string, unknown>;
export type Facts = Record<string, string>;

const obj = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});
const list = (v: unknown): Data[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : "";

export const hhmm = (iso: string, timeZone: string): string =>
  Number.isNaN(Date.parse(iso)) ? "" : localParts(Date.parse(iso), timeZone).hhmm;

/** An item's facts; its start is kept as an instant too, so `{item.starts_in}` is filled fresh. */
export function itemFacts(
  item: RunItem & { ends_at?: string | null; game?: unknown },
  timeZone: string,
): Facts {
  return {
    "item.title": item.title,
    "item.starts_at": hhmm(item.starts_at, timeZone),
    "item.ends_at": item.ends_at == null ? "" : hhmm(item.ends_at, timeZone),
    "item.location": item.location ?? "",
    "item.kind": item.kind ?? "",
    "item.game": str(obj(item.game).name),
    "@item.starts_at": item.starts_at,
  };
}

const teamName = (t: Data): string =>
  str(t.name) ||
  list(t.people)
    .map((p) => str(p.name))
    .filter(Boolean)
    .join(" & ");

/** A domain event's public facts, per type (the fixed list); personal fields are never read. */
export function domainFacts(type: string, d: Data, timeZone: string): Facts {
  const fills = DOMAIN_TYPES[type]?.fills ?? [];
  const session = obj(d.session);
  const match = obj(d.match);
  const order = obj(d.order);
  const game = obj(d.game);
  const first = list(d.results).sort((a, b) => Number(a.rank) - Number(b.rank))[0] ?? {};
  const winners = list(first.people)
    .map((p) => str(p.name))
    .filter(Boolean);
  const all: Facts = {
    "session.name": str(session.name),
    "session.game": str(obj(session.game).name),
    "checkin.closes_at": hhmm(str(d.closes_at), timeZone),
    "match.label": str(match.label),
    "match.teams": list(match.teams).map(teamName).join(" vs "),
    "winner.name": str(first.name) || winners.join(" & "),
    "winner.names": winners.join(", "),
    "winner.points": str(first.points),
    "order.seq": str(order.seq),
    "order.target_at": hhmm(str(order.target_at), timeZone),
    "order.pizza_count": str(order.pizza_count),
    "order.closes_at": hhmm(str(d.closes_at), timeZone),
    "order.pickup": str(order.pickup).trim(),
    "round.number": str(obj(d.round).number),
    "game.name": str(game.name),
    "game.players": str(d.players),
  };
  const facts = Object.fromEntries(
    fills.map((k) => [k, all[k] ?? ""]).filter(([, v]) => v !== ""),
  ) as Facts;
  // The sides' names apart too, so the fill sets them the event's language's way (#1606).
  const sides = list(match.teams).map(teamName);
  if (facts["match.teams"] !== undefined && sides.length > 1)
    facts["@match.teams"] = JSON.stringify(sides);
  // The spot's parts too, so the fill words `{match.label}` in the event's language (#1606).
  const parts = labelParts(match);
  if (facts["match.label"] !== undefined && parts !== null) facts["@match.label"] = parts;
  return facts;
}

/** The source kind of an event that only passes an end (`pizza.order.cancelled`), as its end's. */
const passedKind = (type: string): string | undefined => {
  const end = Object.keys(PASSED).find((k) => PASSED[k]?.includes(type) === true);
  return end === undefined ? undefined : DOMAIN_TYPES[end]?.source;
};

/** What a domain event's story keys on (`per_source`, `once` per source), or null. */
export function domainSource(type: string, d: Data): string | null {
  const kind = DOMAIN_TYPES[type]?.source ?? passedKind(type);
  if (kind === "photo") return typeof d.photo_id === "string" ? `photo:${d.photo_id}` : null;
  if (kind === "round") {
    // A round has no id of its own: its session and number name it, once per round.
    const id = obj(d.session).id;
    const n = obj(d.round).number;
    return typeof id === "string" && Number.isInteger(n) ? `round:${id}:${String(n)}` : null;
  }
  const id = kind === undefined ? null : obj(d[kind]).id;
  return typeof id === "string" ? `${kind ?? ""}:${id}` : null;
}

/**
 * Sample values for a test-fire and the builder's preview (#668, R21): a test of "Match called:
 * {match.label}" has no match, and an empty value on screen tests nothing. Every placeholder but
 * the ones a run always fills (the event's name, the clock) has one; test/story-model.test.ts
 * holds that. Made-up and event-neutral.
 */
export const SAMPLE: Readonly<Facts> = {
  "event.ends_at": "02:00",
  "item.title": "Demo Game Cup final",
  "item.starts_at": "21:00",
  "item.starts_in": "15 minutes",
  "item.ends_at": "22:00",
  "item.location": "Stage",
  "item.kind": "tournament",
  "item.game": "Demo Game",
  "next.title": "Prize ceremony",
  "next.starts_at": "22:30",
  "session.name": "Demo Game Cup",
  "session.game": "Demo Game",
  "checkin.closes_at": "20:45",
  "match.label": "Semi-final 1",
  "match.teams": "Team Red vs Team Blue",
  "winner.name": "Team Red",
  "winner.names": "Alex, Sam",
  "winner.points": "120",
  "order.seq": "3",
  "order.target_at": "19:30",
  "order.pizza_count": "12",
  "order.closes_at": "19:00",
  "order.pickup": "Entrance table",
  "round.number": "2",
  "game.name": "Demo Game",
  "game.players": "24",
  "scene.name": "Evening",
  "milestone.value": "100",
};

export interface FillContext {
  facts: Facts;
  /** What a placeholder with no value and no fallback shows: `SAMPLE` in a test, else nothing. */
  sample?: Readonly<Facts>;
  now: number;
  /** The trigger time T: a countdown with an empty `target_at` counts to it. */
  t: number;
  timeZone: string;
  eventName: string;
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  hostname: string | null;
  /** The event's language (#1606): its times, its starts-in and its day; English without it. */
  lang?: Language;
}

/**
 * The placeholders that fill a time of day. A run keeps its facts as the trigger wrote them,
 * HH:MM in the event's zone (`hhmm`), so a language with another separator rewrites them at the
 * fill, which also follows a language changed while the run plays.
 */
const CLOCKS: ReadonlySet<string> = new Set([
  "item.starts_at",
  "item.ends_at",
  "next.starts_at",
  "checkin.closes_at",
  "order.target_at",
  "order.closes_at",
  "event.ends_at",
  "now.time",
]);

/** Between a match's sides: Finnish sets an en dash, as the hub's Finnish cards. */
const VERSUS: Record<Language, string> = { en: " vs ", fi: " – " };

/** `{match.teams}` from the names the trigger kept apart; a run written before them, as written. */
function sidesText(ctx: FillContext): string | null {
  const kept = ctx.facts["@match.teams"];
  if (kept === undefined) return null;
  try {
    const names: unknown = JSON.parse(kept);
    return Array.isArray(names) ? names.map(String).join(VERSUS[ctx.lang ?? "en"]) : null;
  } catch {
    return null;
  }
}

/** `{match.label}` from the spot's parts the trigger kept; a run written before them, as written. */
function labelText(ctx: FillContext): string | null {
  const kept = ctx.facts["@match.label"];
  if (kept === undefined) return null;
  try {
    const parts: unknown = JSON.parse(kept);
    return typeof parts === "object" && parts !== null ? matchLabel(parts as Data, ctx.lang ?? "en") : null; // prettier-ignore
  } catch {
    return null;
  }
}

const clockIn = (v: string, lang: Language): string =>
  lang === "fi" ? v.replace(/^(\d{1,2}):(\d{2})$/, "$1.$2") : v;

/** The night of the event `at` is in: past midnight counts as that night, until 06:00. */
function dayOf(at: number, ctx: FillContext): string {
  const day = (ms: number) =>
    Date.parse(`${localParts(ms - 6 * 3_600_000, ctx.timeZone).date}T00:00:00Z`);
  if (ctx.eventStartsAt === null || Number.isNaN(Date.parse(ctx.eventStartsAt)))
    return new Intl.DateTimeFormat(ctx.lang === "fi" ? "fi-FI" : "en-GB", {
      weekday: "long",
      timeZone: ctx.timeZone,
    }).format(new Date(at - 6 * 3_600_000));
  return String(
    Math.max(1, Math.round((day(at) - day(Date.parse(ctx.eventStartsAt))) / 86_400_000) + 1),
  );
}

function value(name: string, ctx: FillContext): string {
  switch (name) {
    case "event.name":
      return ctx.eventName;
    case "event.ends_at":
      return ctx.eventEndsAt === null || Number.isNaN(Date.parse(ctx.eventEndsAt))
        ? ""
        : clock(new Date(ctx.eventEndsAt), ctx.timeZone, ctx.lang ?? "en");
    case "now.time":
      return clock(new Date(ctx.now), ctx.timeZone, ctx.lang ?? "en");
    case "now.day":
      return dayOf(ctx.now, ctx);
    case "item.starts_in": {
      const at = ctx.facts["@item.starts_at"];
      return at === undefined ? "" : startsIn(at, new Date(ctx.now), ctx.lang);
    }
    case "match.teams":
      return sidesText(ctx) ?? own(ctx.facts, name) ?? "";
    case "match.label":
      return labelText(ctx) ?? own(ctx.facts, name) ?? "";
    default:
      return own(ctx.facts, name) ?? "";
  }
}

/** One text with every placeholder filled, or its fallback where the run has no value. */
export function fillText(text: string, ctx: FillContext): string {
  return text.replace(TOKEN, (_whole, inner: string | undefined) => {
    if (inner === undefined) return "";
    const bar = inner.indexOf("|");
    const name = bar < 0 ? inner : inner.slice(0, bar);
    const lang = ctx.lang ?? "en";
    const v = value(name, ctx).trim();
    if (v !== "") return CLOCKS.has(name) ? clockIn(v, lang) : v;
    if (bar >= 0) return inner.slice(bar + 1);
    if (ctx.sample === undefined) return "";
    // The sample's starts-in is a phrase, not a fact: said in the event's language.
    if (name === "item.starts_in") return minutesText(15, lang);
    const sample = own(ctx.sample, name) ?? "";
    return CLOCKS.has(name) ? clockIn(sample, lang) : sample;
  });
}

/** A step's whole view-model, filled: texts, a `qr` path as Screen's QR, a countdown's target. */
export function fillContent(template: string, content: Data, ctx: FillContext): Data {
  const deep = (v: unknown): unknown => {
    if (typeof v === "string") return fillText(v, ctx);
    if (Array.isArray(v)) return v.map(deep);
    if (typeof v === "object" && v !== null)
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)]));
    return v;
  };
  const out = deep(content) as Data;
  const qr = obj(content.qr);
  if (typeof qr.path === "string" && typeof qr.label === "string") {
    if (ctx.hostname === null) delete out.qr;
    else out.qr = qrView(ctx.hostname, { path: qr.path, label: fillText(qr.label, ctx) });
    // The `qr` widget draws the code from its top-level fields.
    if (template === "qr" && out.qr !== undefined) Object.assign(out, out.qr as Data);
  }
  if (template === "countdown" && (content.target_at ?? "") === "")
    out.target_at = new Date(ctx.t).toISOString();
  return out;
}

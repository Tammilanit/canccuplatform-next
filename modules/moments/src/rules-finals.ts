/**
 * Finals news in the main spot (#1723; contracts/moments.md, Built-in rules; decision 0037 point
 * 6): a new season, the teams drawn and every result each bring one short card to the hero, and
 * nothing else does. One card per season (its `dedupe_key`), so newer news replaces a card that
 * waits or is on air. The card's words are Screen's, from its own read of the bot (the card shows
 * the teams as they are now); the content names only the news and where it is.
 *
 * Its own module, as the pizza rule's: the times come from the bot's read (the Finals tab), quiet
 * hours start none, the event's own tournament window defers one (kept up to the class's
 * stale_after, then dropped), and a check every 10 s ends a card that is no longer true.
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { Language } from "@lanstage/kit/i18n";
import type { Engine } from "./engine.js";
import { slotsOf } from "./air-store.js";
import { words } from "./i18n/catalog.js";
import type { RuleSettings } from "./rules.js";
import { agendaItems } from "./scene-store.js";
import { itemRuns } from "./scene-eval.js";
import type { AgendaItem } from "./scene-eval.js";
import { loadOrders, lockRunningByKey, runningMoments } from "./store.js";
import type { MomentRow } from "./store.js";

type News = "open" | "drawn" | "result";
type Data = Record<string, unknown>;
const obj = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const NEWS: Readonly<Record<string, { rule: string; news: News }>> = {
  "bot.finals.signup_opened": { rule: "finals_open", news: "open" },
  "bot.finals.teams_drawn": { rule: "finals_drawn", news: "drawn" },
  "bot.finals.match_decided": { rule: "finals_decided", news: "result" },
};
/** What makes a card untrue at once (contracts/finals.md, A corrected result). */
const ENDS = new Set(["bot.finals.result_undone", "bot.finals.cancelled"]);

export const FINALS_RULE_IDS = ["finals_open", "finals_drawn", "finals_decided"];

/** The three rules' definitions, for rules.ts's list; their moments are this module's. */
export const FINALS_RULES = Object.entries(NEWS).map(([type, { rule, news }]) => ({
  id: rule,
  on: [type],
  ends: [...ENDS],
  templates: ["finals_card"],
  defaults: {
    template: "finals_card",
    class: "finals" as const,
    regions: ["hero"],
    // Used only while the bot does not answer: the Finals tab's times win (FinalsNow.screens).
    ttl_seconds: news === "result" ? 90 : 180,
    cue: news === "open" ? "strip.finals_open" : news === "drawn" ? "strip.finals_start" : null,
  },
  ref: (d: Data) => str(obj(d.season).id) ?? "",
  content: () => ({}),
  own: true,
}));

/** The bot's read (`GET /internal/bot/finals`) as far as the rules use it. */
export interface FinalsNow {
  season: { id: string; state: string } | null;
  screens: { signup_minutes?: number; teams_minutes?: number; result_seconds?: number; champions_minutes?: number }; // prettier-ignore
}
/** null: Finals is off at the event; undefined: the bot did not answer (nothing is ended then). */
export type FinalsNowReader = (tenant: string) => Promise<FinalsNow | null | undefined>;

const key = (season: string) => `finals:${season}`;
const PENDING = "finals_pending";

/** A public, scheduled item of `kind` runs at `at` (any zone's: the hall hears one screen). */
function runs(items: readonly AgendaItem[], kind: string, at: number): boolean {
  return items.some((i) => {
    if (i.kind !== kind || i.visibility !== "public" || (i.status ?? "scheduled") !== "scheduled") return false; // prettier-ignore
    return itemRuns(i, at);
  });
}

const TITLES = {
  open: "rule.finals_card.open",
  drawn: "rule.finals_card.drawn",
  result: "rule.finals_card.result",
} as const;

interface Card {
  rule: string;
  news: News;
  at: string;
  event_id: string;
  content: Data;
}

function cardOf(e: Event, n: { rule: string; news: News }, season: string, lang: Language): Card {
  const round = obj(e.data.round);
  const match = obj(e.data.match);
  const say = words(lang);
  return {
    rule: n.rule,
    news: n.news,
    at: e.time,
    event_id: e.id,
    content: {
      news: n.news,
      season,
      // The On air page's and the history's name for it; the screen draws Screen's words.
      title: say(TITLES[n.news], { season: str(obj(e.data.season).name) ?? "" }),
      ...(n.news === "result" ? { round: num(round.round), match: str(match.id), game: num(match.game) } : {}), // prettier-ignore
    },
  };
}

function ttlOf(c: Card, s: RuleSettings, read: FinalsNow | undefined): number {
  const t = read?.screens;
  const v = c.news === "open" ? num(t?.signup_minutes) : c.news === "drawn" ? num(t?.teams_minutes) : num(t?.result_seconds); // prettier-ignore
  if (v === null) return s.ttl_seconds;
  return c.news === "result" ? v : v * 60;
}

async function show(
  c: SqlClient,
  engine: Engine,
  s: RuleSettings,
  season: string,
  card: Card,
  read: FinalsNow | undefined,
  now: Date,
): Promise<void> {
  // News of another kind is a card of its own: its rule, its time and its cue (a renewal would
  // keep the old card's and play no cue). Newer news of the same kind renews the card.
  const was = await lockRunningByKey(c, key(season));
  if (was !== null && was.rule_id !== card.rule) await engine.end(c, was, "preempted", null, now);
  // prettier-ignore
  await engine.request(
    c,
    {
      class: s.class,
      template: s.template,
      content: card.content,
      origin: "rule",
      rule_id: card.rule,
      why: `rule: bot.finals (${card.news})`,
      regions: s.regions,
      ttl_seconds: ttlOf(card, s, read),
      zones: s.zones,
      source: { module: "bot", event_id: card.event_id, ref: season },
      dedupe_key: key(season),
      binding: null,
      cue: s.cue,
      happening: null,
    },
    now,
  );
}

/** The card kept aside for the window; the newer news wins, whichever is kept first. */
async function keep(c: SqlClient, season: string, card: Card | null): Promise<void> {
  if (card === null) {
    await c.query(`DELETE FROM moments_sources WHERE kind = $1 AND ref = $2`, [PENDING, season]);
    return;
  }
  await c.query(
    `INSERT INTO moments_sources (kind, ref, data, revision) VALUES ($1, $2, $3, 0)
     ON CONFLICT (tenant_id, kind, ref) DO UPDATE SET data = EXCLUDED.data
     WHERE (moments_sources.data->>'at')::timestamptz <= (EXCLUDED.data->>'at')::timestamptz`,
    [PENDING, season, JSON.stringify(card)],
  );
}

/** A queued moment as the card kept aside; its news is as old as the moment's last fresh news. */
function asideOf(m: MomentRow): Card {
  const news = m.content.news as News;
  return {
    rule: m.rule_id ?? "",
    news,
    at: (m.fresh_at ?? m.starts_at).toISOString(),
    event_id: m.source.event_id ?? "",
    content: m.content,
  };
}

const staleMs = async (c: SqlClient) => (await loadOrders(c)).air.stale_after_ms.finals;
/**
 * Finals off, another season or a cancelled one; and a sign-up card once sign-up is over, so it
 * never holds the main spot for news nobody can act on.
 */
function untrue(read: FinalsNow | null | undefined, season: string | null, news: unknown): boolean {
  if (read === undefined) return false;
  if (read === null || read.season === null || read.season.id !== season) return true;
  return read.season.state === "cancelled" || (news === "open" && read.season.state !== "register");
}

/** A `bot.finals.*` event: a card, a deferred one, one ended, or nothing. */
export async function finalsMoments(
  c: SqlClient,
  engine: Engine,
  e: Event,
  now: Date,
  rules: readonly (RuleSettings & { rule_id: string })[],
  read: FinalsNow | null | undefined,
  on: boolean,
  lang: Language,
): Promise<void> {
  const season = str(obj(e.data.season).id);
  if (!e.type.startsWith("bot.finals.") || season === null) return;
  if (ENDS.has(e.type)) {
    await keep(c, season, null);
    const m = await lockRunningByKey(c, key(season));
    if (m !== null) await engine.end(c, m, "source_ended", null, now);
    return;
  }
  const n = NEWS[e.type];
  const s = rules.find((r) => r.rule_id === n?.rule);
  if (n === undefined || s === undefined || !on || !s.enabled) return;
  // Told after the app was away half an hour or more (contracts/finals.md, Late news): it
  // happened while nobody could see it, so it is old news however fresh its time.
  if (e.data.late === true) return;
  // After a break (a restart, a replay, the app's return) old news is no news: past the time a
  // card may wait, it would have gone stale waiting anyway.
  if (!(now.getTime() - Date.parse(e.time) < (await staleMs(c)))) return;
  if (untrue(read, season, n.news)) return;
  const items = await agendaItems(c);
  if (runs(items, "quiet_hours", now.getTime())) return;
  const card = cardOf(e, n, season, lang);
  if (runs(items, "tournament", now.getTime())) {
    await keep(c, season, card);
    return;
  }
  await keep(c, season, null);
  await show(c, engine, s, season, card, read ?? undefined, now);
}

/** Whether the check below has anything to look at, so the bot is read only then. */
export async function finalsDue(c: SqlClient): Promise<boolean> {
  const { rows } = await c.query(
    `SELECT (EXISTS (SELECT 1 FROM moments WHERE ended_at IS NULL AND rule_id = ANY($1))
      OR EXISTS (SELECT 1 FROM moments_sources WHERE kind = $2)) AS due`,
    [FINALS_RULE_IDS, PENDING],
  );
  return rows[0]?.due === true;
}

/** The Finals cards Screen reports unplaced on some zone. */
async function unplacedCards(c: SqlClient): Promise<Set<string>> {
  const { rows } = await c.query(
    `SELECT DISTINCT p.moment_id FROM moment_placements p JOIN moments m ON m.id = p.moment_id
     WHERE p.state = 'unplaced' AND m.ended_at IS NULL AND m.rule_id = ANY($1)`,
    [FINALS_RULE_IDS],
  );
  return new Set(rows.map((r) => r.moment_id as string));
}

/**
 * Every 10 s while a card runs or waits: one no longer true ends (Finals off, another season,
 * cancelled), and while the bot gives no answer one Screen leaves unplaced; quiet hours end a card not yet on air; the tournament's window puts one not yet on
 * air aside, and a card set aside starts once the window is over, unless it waited past the
 * class's stale_after. While Moments is off (`moments.enabled`) a card kept aside is dropped: it
 * would be old news once Moments is on again.
 */
export async function finalsTick(
  c: SqlClient,
  engine: Engine,
  now: Date,
  read: FinalsNow | null | undefined,
  on = true,
  rules?: readonly (RuleSettings & { rule_id: string })[],
): Promise<void> {
  const items = await agendaItems(c);
  const quiet = runs(items, "quiet_hours", now.getTime());
  const inWindow = runs(items, "tournament", now.getTime());
  const unseen = read === undefined ? await unplacedCards(c) : new Set<string>();
  for (const m of await runningMoments(c, `rule_id = ANY($1)`, [FINALS_RULE_IDS], "skip")) {
    if (untrue(read, m.source.ref ?? null, m.content.news)) {
      await engine.end(c, m, "source_ended", null, now);
      continue;
    }
    // Screen fills a card from its own read of the bot: while the bot gives no answer, a card
    // Screen leaves unplaced would hold the main spot unseen until its class's stale_after.
    if (unseen.has(m.id)) {
      await engine.end(c, m, "stale", null, now);
      continue;
    }
    if (!quiet && !inWindow) continue;
    // One already on air plays out.
    const slots = await slotsOf(c, m.id);
    if (!slots.every((s) => s.played_ms === 0 && s.on_air_since === null)) continue;
    if (quiet) await engine.end(c, m, "stale", null, now);
    else {
      // Queued when the window opened (behind an announcement, say): not on air yet, so it is
      // kept aside as news that came in the window is, and starts when the window ends.
      await engine.end(c, m, "preempted", null, now);
      await keep(c, m.source.ref ?? "", asideOf(m));
    }
  }
  const { rows } = await c.query(`SELECT ref, data FROM moments_sources WHERE kind = $1`, [PENDING]); // prettier-ignore
  if (rows.length === 0) return;
  const stale = await staleMs(c);
  const all = rules ?? (await (await import("./rules.js")).loadRules(c));
  for (const row of rows) {
    const season = row.ref as string;
    const card = row.data as Card;
    const s = all.find((r) => r.rule_id === card.rule);
    const old = !(now.getTime() - Date.parse(card.at) < stale);
    if (old || quiet || !on || untrue(read, season, card.news) || s === undefined || !s.enabled)
      await keep(c, season, null); // prettier-ignore
    else if (!inWindow) {
      await keep(c, season, null);
      await show(c, engine, s, season, card, read ?? undefined, now);
    }
  }
}

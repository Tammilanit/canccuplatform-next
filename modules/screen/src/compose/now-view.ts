/**
 * The hub's view of a zone (contracts/screen.md, One source, two surfaces): the zone's landscape
 * composition with only the widgets a guest may see.
 */
import type { TenantContext } from "@lanstage/kit";
import { withoutNames } from "./bot-live.js";
import type { Claim } from "./claims.js";
import { composeZone } from "./state.js";
import type { ComposeDeps } from "./state.js";

/**
 * The widget types the hub may see (contracts/screen.md, One source, two surfaces). Never
 * `checkin_qr`: its rotating code proves presence at the venue only while it stays on the screen.
 */
export const NOW_TYPES = new Set([
  "clock",
  "agenda_now",
  "countdown",
  "hot_game",
  "bracket",
  "leaderboard",
  "tournament_progress",
  "announcement",
  "ticker",
  "food_status",
  "stats",
  "now_playing",
]);

/**
 * A widget as a guest sees it: Playing now's names, game by game, and the hot game's go to
 * signed-in members only (the bot gives them to no guest).
 */
export function guestView<W extends { widget: string; view: Record<string, unknown> }>(w: W): W {
  if (w.widget === "now_playing") return { ...w, view: withoutNames(w.view) };
  return w.widget === "hot_game" ? { ...w, view: { ...w.view, names: undefined } } : w;
}

const guestContent = (template: string, content: Record<string, unknown>) =>
  guestView({ widget: template, view: content }).view;

/**
 * A region's claim as a guest sees it: Moments' hot game takes its row's names (zone-claims.ts,
 * hotClaim), so a claim, its steps and its aside drop them as the widget of their template does.
 */
export function guestClaim(c: Claim): Claim {
  const steps = c.steps?.map((s) => ({ ...s, content: guestContent(s.template, s.content) }));
  const out: Claim = { ...c, content: guestContent(c.template, c.content), steps: steps ?? null };
  if (c.aside !== undefined) out.aside = guestView(c.aside);
  return out;
}

export async function nowView(
  deps: ComposeDeps,
  ctx: TenantContext,
  host: string,
  zoneKey: string,
  member: boolean,
): Promise<Record<string, unknown> | null> {
  const composed = await composeZone(deps, ctx, host, zoneKey, undefined, false);
  if (composed === null) return null;
  const regions = composed.views.landscape.regions.map((r) => {
    const kept = r.widgets.flatMap((w, i) => (NOW_TYPES.has(w.widget) ? [{ w, i }] : []));
    const index = new Map(kept.map(({ i }, n) => [i, n]));
    return {
      ...r,
      claim: member || r.claim === null ? r.claim : guestClaim(r.claim),
      order: r.order.flatMap((i) => (index.has(i) ? [index.get(i) as number] : [])),
      widgets: kept.map(({ w }) => (member ? w : guestView(w))),
    };
  });
  return {
    time: new Date((deps.now ?? Date.now)()).toISOString(),
    zone: { key: composed.zone.key, name: composed.zone.name },
    regions,
    ticker: composed.ticker,
  };
}

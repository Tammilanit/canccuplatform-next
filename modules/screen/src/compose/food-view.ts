/**
 * The food box's view of the pizza orders (#643, #771), and a `pizza_placed` claim drawn as the
 * box draws its order: the hero's QR joins the first open order (#787 D1).
 */
import { foodFields, isFood } from "./food.js";
import type { FoodOrder } from "./food.js";
import { arcStage, DEFAULT_HOLDS } from "./arc.js";
import type { ArcStage } from "./arc.js";
import { chainOf } from "./claims.js";
import type { Override } from "./claims.js";
import { qrImage, textOf } from "./widgets.js";
import type { ZoneFacts } from "./widgets.js";

/** The order's page in the hub, where a phone joins it (the hero's QR, #787 D1). */
const joinUrl = (facts: ZoneFacts, id: string): string => `${facts.origin}/pizza/orders/${id}`;

export function foodView(
  orders: FoodOrder[],
  facts: ZoneFacts,
  names: boolean,
): Record<string, unknown> | null {
  const view = foodFields(orders, {
    nowMs: facts.now.getTime(),
    time: (iso) => textOf(iso, facts),
    names,
    join: (id) => joinUrl(facts, id),
  });
  if (view === null) return null;
  const open = (view.orders as { join_url: string | null }[]).find((x) => x.join_url !== null);
  const join =
    open?.join_url == null
      ? null
      : { url: open.join_url, label: "Join the order", image_url: qrImage(open.join_url) };
  return { ...view, join };
}

/**
 * A food claim as the screen draws it. Pizza is here names no holder while the setting is off
 * (L8). A `pizza_placed` claim (Moments' `pizza` rule) is drawn as the food box draws its order
 * (#771), so the screen tells an order's state in one set of words and never the API's state name.
 * Its order is the box's of the same number and pizzeria (a number is unique within its event
 * day); while the box has none (the order over, or not read yet) the claim keeps Moments' content.
 * Its last call takes the takeover arc (#1184, decision 2): the whole screen first in its opening
 * and final stretch, then the rule's own regions (a higher claim on any region, the tournament's
 * story in its window, leaves it a place beside), and the rule's regions alone between.
 */
export function foodClaim(o: Override, facts: ZoneFacts): Override {
  if (facts.food === undefined) return o;
  if (o.template === "announcement" && isFood(o) && !facts.food.names && "holder_name" in o.content)
    return { ...o, content: { ...o.content, holder_name: null } };
  if (o.template !== "pizza_placed") return o;
  const full = lastCallArc(o, facts)?.full === true;
  const { seq, pizzeria_name } = o.content;
  const mine = facts.food.orders.filter((x) => x.seq === seq && x.pizzeria_name === pizzeria_name);
  const view = mine.length === 0 ? null : foodView(mine, facts, facts.food.names);
  return {
    ...o,
    ...(full ? { regions: ["full", ...chainOf(o)] } : {}),
    content: view ?? o.content,
  };
}

/** The arc of a food order's last call, from its start to the order's close; else null. */
function lastCallArc(o: Override, facts: ZoneFacts): ArcStage | null {
  if (o.template !== "pizza_placed" || o.content.stage !== "last_call") return null;
  const since = Date.parse(o.starts_at);
  const until = Date.parse(String(o.content.closes_at));
  if (!Number.isFinite(since) || !Number.isFinite(until)) return null;
  return arcStage(since, until, facts.now.getTime(), facts.holds ?? DEFAULT_HOLDS);
}

/** When a food last call's arc next turns (the zone is built again then), or null. */
export function foodArcTurn(claims: readonly Override[], facts: ZoneFacts): number | null {
  const turns = claims.flatMap((o) => lastCallArc(o, facts)?.next ?? []);
  return turns.length === 0 ? null : Math.min(...turns);
}

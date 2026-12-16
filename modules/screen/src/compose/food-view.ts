/**
 * The food box's view of the pizza orders (#643, #771), and a `pizza_placed` claim drawn as the
 * box draws its order: the hero's QR joins the first open order (#787 D1).
 */
import { foodFields, isFood } from "./food.js";
import type { FoodOrder } from "./food.js";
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
 * Pizza is here with no holder named while the setting is off, and a `pizza_placed` claim (Moments' `pizza` rule) drawn as the food box draws its order (#771), so
 * the screen tells an order's state in one set of words and never the API's state name. Its order
 * is the box's of the same number and pizzeria (a number is unique within its event day); while
 * the box has none (the order over, or not read yet) the claim keeps Moments' content.
 */
export function foodClaim(o: Override, facts: ZoneFacts): Override {
  if (facts.food === undefined) return o;
  // Pizza is here's poster (Moments' announcement) carries the holder; the setting is Screen's (L8).
  if (o.template === "announcement" && isFood(o) && !facts.food.names && "holder_name" in o.content)
    return { ...o, content: { ...o.content, holder_name: null } };
  if (o.template !== "pizza_placed") return o;
  const { seq, pizzeria_name } = o.content;
  const mine = facts.food.orders.filter((x) => x.seq === seq && x.pizzeria_name === pizzeria_name);
  const view = mine.length === 0 ? null : foodView(mine, facts, facts.food.names);
  return view === null ? o : { ...o, content: view };
}

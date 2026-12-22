/**
 * The food box (`food_status`, contracts/screen.md, Widgets; #643, step 5 D2, L3, L8, U11): Screen
 * keeps each pizza order's event-wide part from `pizza.order.*` and `pizza.item.*`. Main reads the
 * pizza streams from their start at every boot, as it does Moments' and the agenda's, and every
 * container reads every event, so events come twice and out of turn: the order's own `revision`
 * decides (it grows with every change, a pizza's too). A done or cancelled order keeps its row,
 * emptied of everything but its revision, so an older event cannot bring it back and no name
 * stays once it is over.
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { Db } from "../db.js";

/** What the box keeps of an order: the catalog's Order, names only as its holder's. */
export interface FoodOrder {
  id: string;
  seq: number;
  state: string;
  pizzeria_name: string;
  target_at: string | null;
  closes_at: string | null;
  estimate_at: string | null;
  pickup: string | null;
  holder_name: string | null;
  pizza_count: number;
  people_count: number;
  placed_at: string | null;
  arrived_at: string | null;
}

const pizzas = (n: number) => (n === 1 ? "1 pizza" : `${String(n)} pizzas`);

const OVER = new Set(["done", "cancelled"]);
/** U11: a called-in order that never arrived leaves the box after this. */
export const PLACED_FOR_MS = 3 * 3600_000;
/** An order marked here but never done (the scheduler's timer is 2 h by default) leaves too. */
export const HERE_FOR_MS = 3 * 3600_000;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function keep(o: Record<string, unknown>): FoodOrder | null {
  if (typeof o.id !== "string" || typeof o.state !== "string") return null;
  const pizzeria = (o.pizzeria ?? {}) as { name?: unknown };
  const holder = o.holder as { name?: unknown } | null | undefined;
  return {
    id: o.id,
    seq: num(o.seq),
    state: o.state,
    pizzeria_name: str(pizzeria.name) ?? "",
    target_at: str(o.target_at),
    closes_at: str(o.closes_at) ?? str(o.target_at),
    estimate_at: str(o.estimate_at),
    pickup: str(o.pickup),
    holder_name: str(holder?.name),
    pizza_count: num(o.pizza_count),
    people_count: num(o.people_count),
    placed_at: str(o.placed_at),
    arrived_at: str(o.arrived_at),
  };
}

const NEWER = "screen_food_orders.revision < EXCLUDED.revision";

/** Apply one event of a pizza tenant stream; run inside the event's tenant. */
export async function applyFoodEvent(db: Db, event: Event): Promise<void> {
  if (event.source !== "pizza") return;
  if (event.type.startsWith("pizza.item.")) {
    const id = event.data.order_id;
    const revision = event.data.order_revision;
    if (typeof id !== "string" || typeof revision !== "number") return;
    // A pizza moves the counts of an order Screen already keeps; it never makes one.
    await db.tenant((c) =>
      c.query(
        `UPDATE screen_food_orders SET revision = $2, updated_at = now(),
           "order" = "order" || jsonb_build_object('pizza_count', $3::int, 'people_count', $4::int)
         WHERE order_id = $1 AND revision < $2 AND NOT over`,
        [id, revision, num(event.data.pizza_count), num(event.data.people_count)],
      ),
    );
    return;
  }
  if (!event.type.startsWith("pizza.order.")) return;
  const raw = event.data.order as Record<string, unknown> | undefined;
  const o = raw === undefined ? null : keep(raw);
  if (o === null || typeof raw?.revision !== "number") return;
  const over = OVER.has(o.state);
  await db.tenant((c) =>
    c.query(
      `INSERT INTO screen_food_orders (order_id, revision, over, "order") VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, order_id) DO UPDATE SET
         revision = EXCLUDED.revision, over = EXCLUDED.over, "order" = EXCLUDED."order",
         updated_at = now()
       WHERE ${NEWER} AND NOT screen_food_orders.over`,
      [o.id, raw.revision, over, JSON.stringify(over ? {} : o)],
    ),
  );
}

/** The orders not over, for the box. */
export async function loadFood(c: SqlClient): Promise<FoodOrder[]> {
  const { rows } = await c.query(
    `SELECT "order" FROM screen_food_orders WHERE NOT over ORDER BY order_id`,
    [],
  );
  return rows.map((r) => (r as { order: FoodOrder }).order);
}

/** A claim of Food's: Moments' pizza moments, by their source or their template (#918). */
export const isFood = (o: { source_module: string | null; template: string }): boolean =>
  o.source_module === "pizza" || o.template === "pizza_placed";

/**
 * Whether a zone draws the food box, which runs late and drops an old order by the clock: a Food
 * box, a pizza claim drawn as one, or a pizza-sourced announcement, whose aside is the box
 * (announce.ts, #1412).
 */
export function drawsFood(
  used: ReadonlySet<string>,
  claims: readonly { source_module: string | null; template: string }[],
): boolean {
  return (
    used.has("food_status") ||
    claims.some(
      (o) =>
        o.template === "pizza_placed" ||
        (o.template === "announcement" && o.source_module === "pizza"),
    )
  );
}

/** An order on the way whose estimate has passed: it says it is late, never "about" a past time. */
const late = (x: FoodOrder, nowMs: number): boolean =>
  x.state === "placed" && x.estimate_at !== null && at(x.estimate_at) <= nowMs;

const RANK: Record<string, number> = { arrived: 0, open: 1, closed: 2, placed: 3 };
const at = (iso: string | null) => (iso === null ? Number.POSITIVE_INFINITY : Date.parse(iso));

/** Most urgent first: here now, then closing soonest, then being called, then on the way. */
function urgency(a: FoodOrder, b: FoodOrder): number {
  const r = (RANK[a.state] ?? 9) - (RANK[b.state] ?? 9);
  if (r !== 0) return r;
  if (a.state === "arrived") return at(b.arrived_at) - at(a.arrived_at);
  if (a.state === "placed")
    return at(a.estimate_at ?? a.placed_at) - at(b.estimate_at ?? b.placed_at);
  return at(a.closes_at) - at(b.closes_at) || a.seq - b.seq;
}

/** What the box shows of an order now, or nothing (L3, U11). */
export function shown(o: FoodOrder, nowMs: number): boolean {
  if (o.state === "placed") return o.placed_at === null || nowMs - at(o.placed_at) < PLACED_FOR_MS;
  if (o.state === "arrived") return o.arrived_at === null || nowMs - at(o.arrived_at) < HERE_FOR_MS;
  return o.state === "open" || o.state === "closed";
}

/**
 * The next instant the box changes by the clock alone (#1122): an order on the way runs late, or
 * one leaves after its 3 h. Its fingerprint holds no time, so the zone is rebuilt then.
 */
export function foodChangeAt(orders: readonly FoodOrder[], nowMs: number): number | null {
  const times = orders.flatMap((o) => {
    if (o.state === "placed") return [at(o.estimate_at), at(o.placed_at) + PLACED_FOR_MS];
    if (o.state === "arrived") return [at(o.arrived_at) + HERE_FOR_MS];
    return [];
  });
  const due = times.filter((t) => Number.isFinite(t) && t > nowMs);
  return due.length === 0 ? null : Math.min(...due);
}

/**
 * The first order's time to show large (the screen-energy rule, docs/design amendment 1; #771),
 * with what that time is, and the words of the hero's countdown to it (#982: every big time says
 * what it is); null when its state has no time to lead with.
 */
function leadOf(
  x: FoodOrder | undefined,
  time: (iso: string | null) => string | null,
  nowMs: number,
): { label: string; text: string; countdown: string } | null {
  if (x !== undefined && late(x, nowMs)) return null;
  const at = x?.state === "open" ? x.closes_at : x?.state === "placed" ? x.estimate_at : null;
  const text = time(at ?? null);
  if (text === null) return null;
  return x?.state === "open"
    ? { label: "Order closes at", text, countdown: "Closes in" }
    : { label: "Arrives about", text, countdown: "Arrives in" };
}

/**
 * The `food_status` view-model: the first order's fields at the top, as one order's templates
 * read them, and every order in `orders` (D2); null when nothing is open or on the way.
 */
export function foodFields(
  orders: FoodOrder[],
  o: {
    nowMs: number;
    time: (iso: string | null) => string | null;
    names: boolean;
    /** The order's join link; absent: none. */
    join?: (id: string) => string;
  },
): Record<string, unknown> | null {
  const list = orders.filter((x) => shown(x, o.nowMs)).sort(urgency);
  if (list.length === 0) return null;
  const row = (x: FoodOrder) => {
    const holder = o.names ? x.holder_name : null;
    // The holder's place note first, as the attendee's page and the notice say it (#771).
    const place = x.pickup?.trim() ? `collect at ${x.pickup.trim()}` : null;
    const status =
      x.state === "open"
        ? `Open · closes ${o.time(x.closes_at) ?? ""} · ${pizzas(x.pizza_count)}`
        : x.state === "closed"
          ? "Closed · being called"
          : x.state === "placed"
            ? x.estimate_at === null
              ? "On the way"
              : late(x, o.nowMs)
                ? "On the way · running late"
                : `On the way · about ${o.time(x.estimate_at) ?? ""}`
            : place !== null
              ? `Pizza is here · ${place}`
              : holder === null
                ? "Pizza is here"
                : `Pizza is here · collect from ${holder}`;
    return {
      state: x.state,
      seq: x.seq,
      pizzeria_name: x.pizzeria_name,
      target_at: x.target_at,
      closes_at: x.closes_at,
      estimate_at: x.estimate_at,
      pickup: x.pickup,
      pizza_count: x.pizza_count,
      people_count: x.people_count,
      holder_name: holder,
      status_text: status,
      join_url: x.state === "open" && o.join !== undefined ? o.join(x.id) : null,
    };
  };
  const head = list[0];
  const lead = leadOf(head, o.time, o.nowMs);
  // Each fact once (#982): under the pizzeria the box draws `detail_text`, the lead's order only
  // what its lead leaves out (an open order's count); the ticker's one line has no lead and keeps
  // `status_text`.
  const rows = list.map((x, i) => {
    const r = row(x);
    if (i > 0 || lead === null) return { ...r, detail_text: r.status_text };
    return { ...r, detail_text: x.state === "open" ? pizzas(x.pizza_count) : null };
  });
  const [first] = rows;
  return {
    title: "Food",
    big_label: lead?.label ?? null,
    big_text: lead?.text ?? null,
    countdown_label: lead?.countdown ?? null,
    state: first?.state,
    seq: first?.seq,
    pizzeria_name: first?.pizzeria_name,
    target_at: first?.target_at,
    pizza_count: first?.pizza_count,
    people_count: first?.people_count,
    holder_name: first?.holder_name,
    orders: rows,
    // What the hero counts down to (#787 D9): the close of an open order, the estimate of one
    // on the way; null while the first order has neither, or is late.
    countdown_at:
      head?.state === "open"
        ? head.closes_at
        : head?.state === "placed" && !late(head, o.nowMs)
          ? head.estimate_at
          : null,
  };
}

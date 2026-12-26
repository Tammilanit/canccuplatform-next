/**
 * The caller's own pizza for the hub's Now (#1557, D18 B): `GET /api/pizza/me/summary` answers
 * their orders that are not over as the cards of contracts/README.md (Your own things), each at the
 * time that matters to it (its close, its estimate, its arrival) and linking the order. The words
 * follow the Food page's (#918): never "about" a time gone by. They speak the reader's language
 * (#1604): the hub asks in the one it speaks to them.
 */
import { translator, type Translate } from "./pages/messages.js";
import type { OrderView } from "./pages/order-view.js";

export interface Card {
  key: string;
  at: string | null;
  title: string;
  text: string;
  url: string;
}

const MINUTE = 60_000;

function card(o: OrderView, now: Date, t: Translate): Card | null {
  const base = { key: `order:${o.id}`, url: `/pizza/orders/${encodeURIComponent(o.id)}` };
  switch (o.state) {
    case "open":
      return { ...base, at: o.closes_at, title: t("summary.order"), text: t("summary.open") };
    case "closed":
      return { ...base, at: o.closes_at, title: t("summary.pizza"), text: t("summary.closed") };
    case "placed": {
      if (o.estimate_at === null) return { ...base, at: o.placed_at, title: t("summary.pizza"), text: t("summary.on_the_way") }; // prettier-ignore
      const left = Math.ceil((new Date(o.estimate_at).getTime() - now.getTime()) / MINUTE);
      const text = left > 0 ? t("summary.about", { n: left }) : t("summary.late");
      return { ...base, at: o.estimate_at, title: t("summary.pizza"), text };
    }
    case "arrived": {
      const text = o.pickup ? t("summary.collect_at", { pickup: o.pickup }) : t("summary.collect");
      return { ...base, at: o.arrived_at, title: t("summary.here"), text };
    }
    default:
      return null;
  }
}

/** The cards of the caller's orders, in the order given; an order from an earlier day has none. */
export function summaryCards(
  orders: OrderView[],
  now: Date,
  t: Translate = translator("en"),
): Card[] {
  return orders.flatMap((o) => {
    const c = o.stale ? null : card(o, now, t);
    return c === null ? [] : [c];
  });
}

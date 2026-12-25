/**
 * The caller's own pizza for the hub's Now (#1557, D18 B): `GET /api/pizza/me/summary` answers
 * their orders that are not over as the cards of contracts/README.md (Your own things), each at the
 * time that matters to it (its close, its estimate, its arrival) and linking the order. The words
 * follow the Food page's (#918): never "about" a time gone by.
 */
import type { OrderView } from "./pages/order-view.js";

export interface Card {
  key: string;
  at: string | null;
  title: string;
  text: string;
  url: string;
}

const MINUTE = 60_000;

function card(o: OrderView, now: Date): Card | null {
  const base = { key: `order:${o.id}`, url: `/pizza/orders/${encodeURIComponent(o.id)}` };
  switch (o.state) {
    case "open":
      return { ...base, at: o.closes_at, title: "Your pizza order", text: "Open · closes then" };
    case "closed":
      return { ...base, at: o.closes_at, title: "Your pizza", text: "Closed · being called in" };
    case "placed": {
      if (o.estimate_at === null) return { ...base, at: o.placed_at, title: "Your pizza", text: "On the way" }; // prettier-ignore
      const left = Math.ceil((new Date(o.estimate_at).getTime() - now.getTime()) / MINUTE);
      const text = left > 0 ? `On the way, about ${left} min` : "On the way, running late";
      return { ...base, at: o.estimate_at, title: "Your pizza", text };
    }
    case "arrived": {
      const text = o.pickup ? `Collect at ${o.pickup}` : "Collect it";
      return { ...base, at: o.arrived_at, title: "Your pizza is here", text };
    }
    default:
      return null;
  }
}

/** The cards of the caller's orders, in the order given; an order from an earlier day has none. */
export function summaryCards(orders: OrderView[], now: Date): Card[] {
  return orders.flatMap((o) => {
    const c = o.stale ? null : card(o, now);
    return c === null ? [] : [c];
  });
}

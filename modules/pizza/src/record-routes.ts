/**
 * The daily record and the export for the payment system (O10, M4; `pizza.record.read`), and the
 * caller's own: their orders (D14) and the privacy export and delete (contracts/README.md).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { NotSignedIn, choiceOf } from "@lanstage/kit";
import type { SqlClient, TenantContext } from "@lanstage/kit";
import { buildExport, exportId } from "./export-csv.js";
import type { ExportOrder } from "./export-csv.js";
import { tenantOf, whoIs } from "./http.js";
import type { AppDeps } from "./http.js";
import { summaryCards } from "./me-summary.js";
import { pageLanguageOf, translator } from "./pages/messages.js";
import type { OrderView } from "./pages/order-view.js";
import { amounts } from "./money.js";
import { NO_FACTS, authorize } from "./policy.js";
import { present } from "./present.js";
import { payDetailsOf } from "./paid.js";
import { forgetUser } from "./privacy.js";
import { readerAvailable } from "./reader-key.js";
import { PROVIDER } from "./reader.js";
import { buildRecord } from "./record.js";
import { itemsOf, ordersWhere } from "./store.js";
import type { OrderRow } from "./store.js";
import { DAY, dayTurn } from "./time.js";
import { InvalidBody } from "./validate.js";

type DayQuery = { Querystring: { day?: string } };

function dayOf(q: { day?: string }): string | null {
  if (q.day === undefined) return null;
  if (!DAY.test(q.day)) throw new InvalidBody("day", "YYYY-MM-DD");
  return q.day;
}

const ordersOf = (c: SqlClient, day: string | null): Promise<OrderRow[]> =>
  day === null ? ordersWhere(c, "true", []) : ordersWhere(c, "day = $1::date", [day]);

async function exportOf(deps: AppDeps, c: SqlClient, ctx: TenantContext, day: string | null) {
  const orders = await ordersOf(c, day);
  const items = await itemsOf(
    c,
    orders.map((o) => o.id),
  );
  const discord = new Map<string, string | null>();
  for (const i of items) {
    if (i.user_id !== null && !i.user_id.startsWith("anon_") && !discord.has(i.user_id)) {
      discord.set(i.user_id, (await deps.people(i.user_id)).discord_user_id);
    }
  }
  const input: ExportOrder[] = orders.map((o) => ({
    day: o.day,
    seq: o.seq,
    state: o.state,
    placed_at: o.placed_at,
    pizzeria: o.pizzeria_name,
    payer_name: o.payer_name,
    total_cents: o.total_cents,
    split: o.split,
    even_limit_cents: o.even_limit_cents,
    settle_to: o.settle_to,
    rows: items
      .filter((i) => i.order_id === o.id)
      .map((i) => ({
        user_id: i.user_id,
        name: i.name,
        price_cents: i.price_cents,
        discord_id: discord.get(i.user_id ?? "") ?? null,
      })),
  }));
  return {
    ...buildExport(input, ctx.time_zone),
    file_name: `pizza-${ctx.tenant_id}-${day ?? "all"}.csv`,
  };
}

export function recordRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<DayQuery>("/api/pizza/record", async (request) => {
    const { caller } = await whoIs(deps, request);
    authorize("record.read", caller, NO_FACTS);
    const day = dayOf(request.query);
    return deps.db.tenant(async (c) => {
      const orders = await ordersOf(c, day);
      const items = await itemsOf(
        c,
        orders.map((o) => o.id),
      );
      const count = async (sql: string) => {
        const { rows } = await c.query(sql, []);
        return new Map((rows as { order_id: string; n: number }[]).map((r) => [r.order_id, r.n]));
      };
      // After the call-in the payment system may have the order: pizzas changed by anyone, and
      // money the crew changed, are what the treasurer checks (the holder entering it is the norm).
      const edits = await count(
        `SELECT l.order_id, count(*)::int AS n FROM pizza_order_log l
           JOIN pizza_orders o ON o.id = l.order_id
          WHERE o.placed_at IS NOT NULL AND l.at > o.placed_at
            AND (l.kind IN ('item_changed', 'item_removed')
                 OR (l.kind = 'money_changed' AND l.detail->>'crew' = 'true'))
          GROUP BY l.order_id`,
      );
      const paid = await count(
        `SELECT order_id, count(*)::int AS n FROM pizza_paid GROUP BY order_id`,
      );
      const receipts = await count(
        `SELECT order_id, count(*)::int AS n FROM pizza_receipts GROUP BY order_id`,
      );
      const zone = tenantOf(request).time_zone;
      const iso = (d: Date | null) => d?.toISOString() ?? null;
      return buildRecord(
        orders.map((o) => {
          const rows = items.filter((i) => i.order_id === o.id);
          return {
            ...o,
            pizzeria: o.pizzeria_name,
            placed_at: iso(o.placed_at),
            arrived_at: iso(o.arrived_at),
            done_at: iso(o.done_at),
            cancelled_after_placed: o.state === "cancelled" && o.placed_at !== null,
            edits_after_placed: edits.get(o.id) ?? 0,
            // The timer's done, or the day's turn cancelling an order nobody called in.
            closed_by_timer:
              o.done_reason === "timer" ||
              (o.state === "cancelled" &&
                o.cancelled_by_user_id === null &&
                rows.length > 0 &&
                o.cancelled_at !== null &&
                o.cancelled_at.getTime() >= dayTurn(o.day, zone).getTime()),
            total_from_receipt: o.total_receipt_id !== null,
            paid_count: paid.get(o.id) ?? 0,
            receipts: receipts.get(o.id) ?? 0,
            rows,
          };
        }),
      );
    });
  });

  app.get<DayQuery>("/api/pizza/export", async (request) => {
    const { caller } = await whoIs(deps, request);
    authorize("record.export", caller, NO_FACTS);
    const day = dayOf(request.query);
    return deps.db.tenant((c) => exportOf(deps, c, tenantOf(request), day));
  });

  app.get<DayQuery>("/api/pizza/export.csv", async (request, reply) => {
    const { caller } = await whoIs(deps, request);
    authorize("record.export", caller, NO_FACTS);
    const day = dayOf(request.query);
    const out = await deps.db.tenant((c) => exportOf(deps, c, tenantOf(request), day));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${out.file_name}"`)
      .header("lanstage-left-out", out.left_out.map((l) => l.order_id).join(","))
      .send(out.csv);
  });

  const myOrders = async (request: FastifyRequest) => {
    const ctx = tenantOf(request);
    const { caller } = await whoIs(deps, request);
    if (caller === null) throw new NotSignedIn("sign in first");
    const now = deps.now();
    return deps.db.tenant(async (c) => {
      const orders = await ordersWhere(
        c,
        `holder_user_id = $1 OR opened_by_user_id = $1 OR id IN (SELECT order_id FROM pizza_items WHERE user_id = $1)`,
        [caller.user_id],
      );
      orders.sort((a, b) => b.day.localeCompare(a.day) || b.seq - a.seq);
      const views = [];
      for (const o of orders) views.push(await present(c, caller, ctx, now, o));
      return views;
    });
  };
  app.get("/api/pizza/me/orders", async (request) => ({ orders: await myOrders(request) }));
  // The views are the orders as the API answers them, which is what the pages' OrderView reads.
  // In the language the hub asks for (`lang`, #1604), else the person's own, else the event's.
  app.get<{ Querystring: { lang?: string } }>("/api/pizza/me/summary", async (request) => {
    const orders = (await myOrders(request)) as unknown as OrderView[];
    const asked = choiceOf(request.query.lang);
    const tenant = tenantOf(request).tenant_id;
    const lang =
      asked ?? (await pageLanguageOf(() => deps.language(tenant), request.headers.cookie));
    return { cards: summaryCards(orders, deps.now(), translator(lang)) };
  });

  app.get("/api/pizza/me/export", async (request) => {
    const { caller } = await whoIs(deps, request);
    if (caller === null) throw new NotSignedIn("sign in first");
    const me = caller.user_id;
    return deps.db.tenant(async (c) => {
      const orders = await ordersWhere(
        c,
        `holder_user_id = $1 OR opened_by_user_id = $1 OR payer_user_id = $1 OR id IN (SELECT order_id FROM pizza_items WHERE user_id = $1)`,
        [me],
      );
      const items = await itemsOf(
        c,
        orders.map((o) => o.id),
      );
      const mine = items.filter((i) => i.user_id === me);
      const { rows: history } = await c.query(
        `SELECT order_id, at, kind FROM pizza_order_log WHERE actor_user_id = $1 ORDER BY id`,
        [me],
      );
      const byId = new Map(orders.map((o) => [o.id, o]));
      return {
        items: mine.map((i) => ({
          order_id: i.order_id,
          order: exportId(byId.get(i.order_id) as OrderRow),
          pizzeria: byId.get(i.order_id)?.pizzeria_name,
          kind: i.kind,
          label: i.label,
          note: i.note,
          comment: i.comment,
          price_cents: i.price_cents,
          handed_out: i.handed_out_at !== null,
          created_at: i.created_at.toISOString(),
        })),
        amounts: orders
          .filter((o) => mine.some((i) => i.order_id === o.id))
          .map((o) => ({
            order_id: o.id,
            amount_cents:
              amounts(
                o,
                items.filter((i) => i.order_id === o.id),
              ).people.find((p) => p.user_id === me)?.amount_cents ?? null,
          })),
        orders: orders
          .filter(
            (o) => o.holder_user_id === me || o.opened_by_user_id === me || o.payer_user_id === me,
          )
          .map((o) => ({
            order_id: o.id,
            order: exportId(o),
            pizzeria: o.pizzeria_name,
            held: o.holder_user_id === me,
            opened: o.opened_by_user_id === me,
            paid: o.payer_user_id === me,
            total_cents: o.payer_user_id === me ? o.total_cents : null,
          })),
        pay_details: await payDetailsOf(c, me),
        paid_marks: (
          await c.query(`SELECT order_id, at FROM pizza_paid WHERE user_id = $1 ORDER BY at`, [me])
        ).rows.map((r) => ({
          order_id: (r as { order_id: string }).order_id,
          at: (r as { at: Date }).at.toISOString(),
        })),
        reader: (await readerAvailable(deps, tenantOf(request).tenant_id))
          ? { provider: PROVIDER.name, reads: "receipt and menu photos, sent without names" }
          : null,
        history: (history as { order_id: string; at: Date; kind: string }[]).map((h) => ({
          order_id: h.order_id,
          at: h.at.toISOString(),
          kind: h.kind,
        })),
      };
    });
  });

  // No idempotency key, and also on an archived event: deleting one's data is always allowed.
  app.delete("/api/pizza/me", async (request, reply) => {
    tenantOf(request);
    const { caller } = await whoIs(deps, request);
    if (caller === null) throw new NotSignedIn("sign in first");
    await deps.db.tenant((c) => forgetUser(c, deps, caller.user_id, deps.now()));
    await deps.outbox.flush();
    return reply.status(204).send();
  });
}

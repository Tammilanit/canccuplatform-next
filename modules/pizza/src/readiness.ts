/**
 * `GET /internal/pizza/readiness` (contracts/pizza.md, Readiness, for admin; #1602): what admin's
 * "Before the doors open" asks of Food. A pizzeria to order from, a menu for each one shown, and
 * somebody who takes the orders: Food's crew as pizza has seen it (pizza_crew, the people its
 * scheduler reminds of stalled orders and asks "Has it arrived?"). Food switched off is not asked.
 */
import type { FastifyInstance } from "fastify";
import { KitError, onlyAdminReadiness, readinessBody, withTenant } from "@lanstage/kit";
import type { ReadinessCheck } from "@lanstage/kit";
import { installServiceIdentity } from "@lanstage/kit/fastify";
import type { AppDeps } from "./http.js";

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const MENUS = "/pizza/crew/pizzerias";
const MENU_WRITE = "pizza.menu.write";
const MANAGE = "pizza.order.manage";

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function names(list: readonly string[]): string {
  const all = [...list];
  const last = all.pop() ?? "";
  return `${all.length > 0 ? `${all.join(", ")} and ` : ""}${last}.`;
}

interface Pizzeria {
  name: string;
  items: number;
}

export function pizzeriasCheck(pizzerias: readonly Pizzeria[]): ReadinessCheck {
  return {
    id: "pizza.pizzerias",
    name: "pizzeria",
    severity: "serious",
    ready: pizzerias.length > 0,
    text: "No pizzeria to order from",
    why: "The Food page has nothing to order.",
    read_right: MENU_WRITE,
    fix: { href: MENUS, label: "Add a pizzeria", right: MENU_WRITE },
  };
}

/** Every pizzeria shown has something to order (an item, or an own pizza); with none at all
 * there is no menu either. */
export function menuCheck(pizzerias: readonly Pizzeria[]): ReadinessCheck {
  const without = pizzerias.filter((p) => p.items === 0);
  const [one] = without;
  let text = "Every pizzeria has its menu";
  let why = "";
  if (pizzerias.length === 0) {
    text = "No menu yet";
    why = "Add a pizzeria first, then its menu.";
  } else if (one !== undefined && without.length === 1) {
    text = `${one.name} has no menu`;
    why = "Nobody can order from it.";
  } else if (without.length > 1) {
    text = `${upper(WORDS[without.length] ?? String(without.length))} pizzerias have no menu`;
    why = names(without.map((p) => p.name));
  }
  return {
    id: "pizza.menu",
    name: "food menu",
    severity: "minor",
    ready: pizzerias.length > 0 && without.length === 0,
    text,
    why,
    read_right: MENU_WRITE,
    fix: { href: MENUS, label: "Add the menu", right: MENU_WRITE },
  };
}

export function crewCheck(crew: number): ReadinessCheck {
  return {
    id: "pizza.crew",
    name: "food crew",
    severity: "minor",
    ready: crew > 0,
    text: "Nobody takes the food orders",
    why: "Stalled orders and \u201cHas it arrived?\u201d would reach nobody.",
    read_right: MANAGE,
    fix: { href: "/pizza/crew", label: "Open the food desk", right: MANAGE },
  };
}

type Query = { Querystring: { tenant_id?: string } };

export function readinessRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((scope, _opts, done) => {
    installServiceIdentity(scope, deps.service, { prefix: "/internal/pizza/" });
    scope.get<Query>("/internal/pizza/readiness", async (request) => {
      onlyAdminReadiness(request.service);
      const id = request.query.tenant_id ?? "";
      const ctx = id === "" ? null : await deps.tenants.byId(id);
      if (ctx === null) throw new KitError("No such event.", { status: 404, code: "not_found" });
      return withTenant(ctx.tenant_id, () =>
        deps.db.tenant(async (c) => {
          // An own pizza (a base and a topping, ordered as `custom`) is something to order too.
          const { rows } = await c.query(
            `SELECT p.name, (count(m.id) FILTER (WHERE m.kind = 'item')
               + CASE WHEN bool_or(m.kind = 'base') AND bool_or(m.kind = 'topping') THEN 1 ELSE 0 END
             )::int AS items FROM pizza_pizzerias p
             LEFT JOIN pizza_menu_entries m ON m.pizzeria_id = p.id AND m.hidden_at IS NULL
             WHERE p.hidden_at IS NULL GROUP BY p.id, p.name ORDER BY lower(p.name), p.id`,
            [],
          );
          const crew = await c.query(`SELECT count(*)::int AS n FROM pizza_crew`, []);
          const pizzerias = rows.map((r) => ({ name: r.name as string, items: Number(r.items) }));
          return readinessBody([
            pizzeriasCheck(pizzerias),
            menuCheck(pizzerias),
            crewCheck(Number(crew.rows[0]?.n ?? 0)),
          ]);
        }),
      );
    });
    done();
  });
}

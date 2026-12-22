/**
 * What Screen adds to an announcement's claim (contracts/screen.md, Moments drive it: claims; #780):
 * its QR made whole on the event's hostname, and a full screen's nearby content, which only Screen
 * can compose since it alone holds the zone's view-models.
 */
import type { Claim, Override } from "./claims.js";
import { qrImage, viewOf } from "./widgets.js";
import type { ZoneFacts } from "./widgets.js";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A path is safe to join to the origin only when it cannot name another host (`//host`). */
const isPath = (v: unknown): v is string =>
  typeof v === "string" && v.startsWith("/") && !v.startsWith("//");

/**
 * An announcement whose `qr.url` is a path: a rule (Pizza is here) knows no hostname, so Screen
 * joins it to the event's and draws the code, as it does for its own `qr` widgets.
 */
export function announceClaim(o: Override, facts: ZoneFacts): Override {
  const qr = o.content.qr;
  if (o.template !== "announcement" || !isObject(qr) || !isPath(qr.url)) return o;
  const url = facts.origin + qr.url;
  const label = typeof qr.label === "string" ? qr.label : "";
  return { ...o, content: { ...o.content, qr: { url, label, image_url: qrImage(url) } } };
}

/** Urgent and the emergency wear no decoration: nothing sits beside them. */
const DECORATED = new Set(["info", "important"]);

/**
 * The widgets an announcement may draw beside it at full screen, in order of choice: the food box
 * for a pizza-sourced one, then now and next. What a zone draws (drawn.ts) counts them wherever
 * the card lands now, so the zone is read and rebuilt for the aside before it shows.
 */
export function asideWidgets(
  o: Pick<Override, "template" | "content" | "source_module">,
): string[] {
  if (o.template !== "announcement" || !DECORATED.has(o.content.level as string)) return [];
  // Pizza is here's poster draws its own QR and words (#1184, r5-01): nothing beside it.
  if (Array.isArray(o.content.names)) return [];
  return o.source_module === "pizza" ? ["food_status", "agenda_now"] : ["agenda_now"];
}

/** A full-screen announcement's nearby content: the first of its asides with something to show. */
export function asideOf(claim: Claim, o: Override, facts: ZoneFacts): Claim["aside"] | null {
  if (claim.role !== "full") return null;
  const asides = asideWidgets({ template: claim.template, content: claim.content, source_module: o.source_module }); // prettier-ignore
  for (const widget of asides) {
    const view = viewOf(widget, {}, facts);
    if (!view.empty) return { widget, view };
  }
  return null;
}

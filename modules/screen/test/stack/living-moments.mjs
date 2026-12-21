// A living screen's moment strips (#787 D7, D8; sheets 02 and 05), handed to the main zone's Pulse
// as living.mjs hands its own: one order's food moments in the hero, each in one place at a time,
// and a result that steps down from the hero to the rail. The claims are drawn as Screen places
// Moments' overrides, their stages as a claim's steps, so the frames come on the screen's own clock.

const STEP_S = 6;
/** Far enough ahead for the page to load and draw the claim before its first stage. */
const LEAD_MS = 20_000;
const at = (ms) => new Date(ms).toISOString();

/** `HH:MM` in the event's time zone, as the server words a time. */
const hm = (s, ms) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: s.tenant.time_zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);

function qrImage(s) {
  const qr = s.regions.flatMap((r) => r.widgets).find((w) => w.widget === "qr");
  if (qr === undefined) throw new Error("the demo zone shows no QR to borrow");
  return qr.view.image_url;
}

/** One order's stages as the food box's view says each (src/compose/food.ts), with its kicker. */
function foodStages(s, start) {
  const join = { url: "https://demo.example/pizza/orders/po_3", label: "Join the order", image_url: qrImage(s) }; // prettier-ignore
  const closes = start + 12 * 60_000;
  const eta = start + 3 * STEP_S * 1000 + 15 * 60_000;
  const order = (state, status_text, detail_text) => ({ state, seq: 3, pizzeria_name: "Demo Pizzeria", status_text, detail_text }); // prettier-ignore
  const open = (title, closesAt) => ({
    title,
    state: "open",
    pizzeria_name: "Demo Pizzeria",
    big_label: "Order closes at",
    big_text: hm(s, closesAt),
    countdown_label: "Closes in",
    orders: [order("open", `Open · closes ${hm(s, closesAt)} · 9 pizzas`, "9 pizzas")],
    countdown_at: at(closesAt),
    join,
  });
  const card = (template, content) => ({ template, content, duration_ms: STEP_S * 1000 });
  return [
    card("pizza_placed", open("Pizza order open", closes)),
    // Five minutes before the close (#787 Q1).
    card("pizza_placed", open("Last call", start + STEP_S * 1000 + 5 * 60_000)),
    card("pizza_placed", {
      title: "On the way",
      state: "placed",
      pizzeria_name: "Demo Pizzeria",
      big_label: "Arrives about",
      big_text: hm(s, eta),
      countdown_label: "Arrives in",
      orders: [order("placed", `On the way · about ${hm(s, eta)}`, null)],
      countdown_at: at(eta),
      join: null,
    }),
    card("announcement", {
      title: "Pizza is here",
      body: "Order 3 · Collect at the front desk",
      level: "important",
      placement: "hero",
      icon: "food",
      art: { kind: "food", url: null },
      starts_at: at(start + 3 * STEP_S * 1000),
      expires_at: at(start + 4 * STEP_S * 1000 + 180_000),
      countdown_at: null,
      second_line: "Collect at the front desk",
      qr: null,
      updated: false,
      ticker_line: null,
    }),
  ];
}

const claim = (id, role, start, over) => ({
  override_id: id,
  hidden: false,
  role,
  rank: 80,
  sound: null,
  on_end: "resume",
  starts_at: at(start),
  ends_at: null,
  ...over,
});

/**
 * Sheet 05's result in words short enough for portrait's rail (329 px at 1080 × 1920): the PO's
 * floors (title 6 %, body 3.5 % of the screen's height) fit a one-line title and body there.
 */
const RESULT = {
  title: "Aurora beat Nova",
  body: "2 – 1 · final at 22:15",
  level: "info",
  icon: "trophy",
  updated: false,
  ticker_line: null,
};

/** When the strip's first stage starts: worked out once, as the page may ask for the state again. */
let startsAt = 0;

/** The state the strip hands the page: the moment's claims, and its box left out elsewhere (D7). */
export function withMoments(view) {
  startsAt = Math.ceil((Date.now() + LEAD_MS) / 1000) * 1000;
  const start = startsAt;
  return (s) => ({
    ...s,
    regions: s.regions.map((r) => {
      if (view === "living-food") {
        if (r.role === "hero")
          return { ...r, claim: claim("food.main", "hero", start, { template: "pizza_placed", content: {}, steps: foodStages(s, start), expires_at: at(start + 600_000) }) }; // prettier-ignore
        // The food moment covers the food box: out of the other regions' turns (One place).
        const order = r.order.filter((i) => r.widgets[i]?.widget !== "food_status");
        return { ...r, order };
      }
      // The result: the hero's for its hero time, then the rail's, which kept its run of show.
      if (r.role === "hero")
        return { ...r, claim: claim("result.main", "hero", start, { template: "announcement", content: { ...RESULT, starts_at: at(start), placement: "hero" }, steps: null, expires_at: at(start + STEP_S * 1000) }) }; // prettier-ignore
      if (r.role === "rail") {
        const shown = r.widgets[r.order[0] ?? 0];
        if (shown === undefined) throw new Error("the demo zone's rail shows nothing");
        const steps = [
          { template: shown.widget, content: shown.view, duration_ms: STEP_S * 1000 },
          { template: "announcement", content: { ...RESULT, starts_at: at(start), placement: "rail" }, duration_ms: 60_000 }, // prettier-ignore
        ];
        return { ...r, claim: claim("result.main.2", "rail", start, { template: "announcement", content: {}, steps, expires_at: at(start + 600_000) }) }; // prettier-ignore
      }
      return r;
    }),
  });
}

async function waitUntil(page, ms) {
  await page.waitForTimeout(Math.max(0, ms - Date.now()));
}

/**
 * Each frame's time into the strip: 2.5 s into each stage, the info view of a food step. Food's
 * f2 is the open order's second half, "Join the order" with its QR (food-views.ts, #1331).
 */
export const MOMENTS_FRAMES_MS = {
  "living-food": [2500, 4500, STEP_S * 1000 + 2500, 2 * STEP_S * 1000 + 2500, 3 * STEP_S * 1000 + 2500], // prettier-ignore
  "living-stepdown": [2500, STEP_S * 1000 + 2500],
};

/** A food step with a join QR turns its views at each half (food-views.ts). */
const HALF_MS = (STEP_S * 1000) / 2;

/**
 * When each frame's view ends, in ms into the strip: the shot must land before it. Only a food
 * step with a join QR turns its views at the half (food-views.ts: a box without one never turns),
 * so the open order and last call end at their halves; On the way and Pizza is here at their
 * stage's end. Stepdown's hero result ends with its hero time, and the rail's at its 60 s step.
 */
const VIEW_ENDS_MS = {
  "living-food": [HALF_MS, STEP_S * 1000, STEP_S * 1000 + HALF_MS, 3 * STEP_S * 1000, 4 * STEP_S * 1000], // prettier-ignore
  "living-stepdown": [STEP_S * 1000, STEP_S * 1000 + 60_000],
};
/** How long a shot takes to land once asked for. */
const CAPTURE_MS = 200;

/**
 * Why frame `n` of `view`, due in the strip that started at `start`, cannot be shot at `now`: its
 * view ends before the shot lands (a busy runner's earlier frame took too long, and `waitUntil`
 * returns at once when late), or null. Without it a late f2 quietly shot the next view (#1413).
 */
export function frameLate(view, n, start, now) {
  const ms = MOMENTS_FRAMES_MS[view][n];
  if (now + CAPTURE_MS <= start + VIEW_ENDS_MS[view][n]) return null;
  return `${view}: f${String(n + 1)} is ${String(now - start - ms)} ms late: its view ends before the shot lands`; // prettier-ignore
}

/**
 * The strip's frames. `living-food`: order open, its join QR, last call, on the way, Pizza is
 * here. `living-stepdown`: the result in the hero, then in the rail with the hero's rotation back.
 */
export async function momentsStrip(page, view, shoot) {
  await page.waitForSelector(
    '.lanstage-region[data-role="hero"] > .lanstage-widget.lanstage-is-claim',
  );
  for (const [n, ms] of MOMENTS_FRAMES_MS[view].entries()) {
    await waitUntil(page, startsAt + ms);
    const late = frameLate(view, n, startsAt, Date.now());
    if (late !== null) throw new Error(late);
    await shoot(`f${String(n + 1)}`);
  }
  if (view === "living-food") {
    const repeated = await page.locator('.lanstage-region:not([data-role="hero"]) .lanstage-widget--food_status.lanstage-is-active').count(); // prettier-ignore
    if (repeated !== 0) throw new Error("living-food: the food box repeats the hero's moment");
  }
}

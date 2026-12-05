/**
 * One seeded run of the save code (#958): the person's edits on the page's forms, Publish clicks at
 * any moment, slow, failed and reordered answers and, at times, a second organiser's newer draft;
 * and the four rules checked as it runs:
 *   1. every edit reaches the server or is still shown as unsaved;
 *   2. the label never says "Saved" while anything is unsent;
 *   3. Publish sends only after the page is idle, and only once;
 *   4. a newer draft from someone else is never overwritten without the "Another organiser
 *      changed this draft" notice.
 * An edit is its field's last value set by the person; it has reached the server when the server
 * stores that value (the second organiser never changes the person's fields).
 */
import { World, rng } from "./studio-sim.js";
import type { Fault, Rng } from "./studio-sim.js";
import {
  BOXES,
  FONTS,
  PAIRS,
  PRESETS,
  PUBLISHED_CSS,
  ROUNDNESS,
  UNSAFE_CSS,
} from "./studio-sim-server.js";
import type { Kind } from "./studio-sim-server.js";

export interface Run {
  seed: number;
  kind: Kind;
  broken: string[];
  log: string[];
}

const KINDS: readonly Kind[] = ["yours", "advanced", "gallery"];
const HEX = ["#3ddcff", "#ff5a36", "#12ab34", "#7a5cff", "#f0c419"];
/** A whole run of a page that never settles is a fault of its own. */
const MAX_STEPS = 20_000;

/** Slow, failed and reordered answers, as often as this run's weather says. */
function weather(r: Rng): (method: string, url: string) => Fault {
  const rough = r.pick([0, 0.5, 1, 2]);
  return () => {
    const slow = r.chance(0.15);
    const arrive = r.int(1, slow ? 1500 : 150);
    const answer = arrive + r.int(1, slow ? 1500 : 150);
    const roll = r.int(0, 999) / 1000;
    const p = 0.035 * rough;
    const kind =
      roll < p
        ? "down"
        : roll < 2 * p
          ? "lost"
          : roll < 3 * p
            ? "error"
            : roll < 4 * p
              ? "bodyless"
              : "ok";
    return { kind, arrive, answer };
  };
}

/** One of the person's moves on `kind`'s page: what it does, and the field and value it sets. */
type Move = (w: World) => [string, string] | undefined;
function moves(kind: Kind, r: Rng): Move[] {
  if (kind === "yours") {
    return [
      (w) => {
        const v = r.pick(ROUNDNESS);
        w.choose("roundness", v);
        return ["brand.roundness", v];
      },
      (w) => {
        const v = r.pick(PAIRS);
        w.choose("font_pair", v);
        return ["brand.font_pair", v];
      },
      (w) => {
        const v = r.pick(BOXES);
        w.set("box_opacity", v);
        return ["brand.box_opacity", String(Number(v))];
      },
      (w) => {
        // Now and then no colour at all: the form's own check refuses it, and it stays as typed.
        const v = r.chance(0.1) ? "abc" : r.pick(HEX);
        const blur = r.chance(0.7);
        w.set("primary", v, blur);
        // Typed, and left later: the change that saves it comes after.
        if (!blur)
          w.clock.setTimeout(
            () => {
              w.blur("primary");
            },
            r.int(50, 1500),
          );
        return ["brand.primary", v];
      },
      (w) => {
        const v = r.pick(FONTS);
        w.set("body", v);
        return ["font.body", v];
      },
    ];
  }
  if (kind === "advanced") {
    return [
      (w) => {
        const v = r.pick(HEX);
        w.set("colors.surface", v);
        return ["tokens.colors.surface", v];
      },
      (w) => {
        const v = String(r.int(0, 32));
        w.set("sizes.gap", v);
        return ["tokens.sizes.gap", `${v}px`];
      },
      (w) => {
        const v = r.pick([
          PUBLISHED_CSS,
          "/* mine */",
          `/* edit ${String(r.int(1, 99))} */`,
          UNSAFE_CSS,
        ]);
        w.saveCss(v);
        return ["css", v];
      },
    ];
  }
  return [
    (w) => {
      const [p, s] = r.pick(PRESETS);
      return w.click(`[data-action="preset"][data-preset="${p}"][data-scheme="${s}"]`)
        ? ["preset", `${p}/${s}`]
        : undefined;
    },
  ];
}

export async function runSeed(seed: number): Promise<Run> {
  const r = rng(seed);
  const kind = KINDS[seed % KINDS.length] as Kind;
  const broken: string[] = [];
  const edits = new Map<string, string>();
  let publishes = 0;
  /** When Publish was sent: an edit made after it belongs to the draft its reload starts. */
  let publishedAt: number | undefined;
  const editedAt = new Map<string, number>();
  const brokenPreviews = r.chance(0.1);
  const world: World = new World({
    kind,
    version: r.int(1, 9),
    css: r.chance(0.5) ? PUBLISHED_CSS : "/* own */",
    faults: weather(r),
    previews: () => (brokenPreviews ? undefined : r.int(1, 800)),
  });
  /**
   * A look whose save failed is no unsent edit: its dialog stays open and the person may back out
   * of it, so it is not sent again behind their next save (#963).
   */
  const lookFailed = (): boolean => {
    const log = world.log;
    const asked = log.findLastIndex((l) => l.includes("person sets preset"));
    const failed = log.findLastIndex(
      (l) => l.includes("← PUT /api/theming/draft/preset") && !l.endsWith(" 200"),
    );
    return failed > asked;
  };
  const unsent = (): string[] =>
    [...edits]
      .filter(([field, value]) => world.server.value(field) !== value)
      .filter(([field]) => field !== "preset" || !lookFailed())
      .map(([f]) => f);
  const fail = (rule: string, what: string): void => {
    world.say(`BROKEN ${rule}: ${what}`);
    broken.push(`${rule}: ${what} (at ${String(world.clock.now)} ms)`);
  };

  world.hooks = {
    request(method, url) {
      if (!(method === "POST" && url.endsWith("/api/theming/draft/publish"))) return;
      publishes += 1;
      publishedAt = world.clock.now;
      if (publishes > 1) fail("rule 3", "Publish was sent twice");
      if (world.inflight > 0) fail("rule 3", "Publish was sent while another request ran");
      const left = unsent();
      if (left.length > 0) fail("rule 3", `Publish was sent before ${left.join(", ")} was saved`);
      // The version the page names: another organiser's newer one refuses the Publish (409).
      const v = Number(world.root.dataset.draftVersion);
      if (world.server.cssChanged && world.previewed !== v)
        fail("rule 3", `Publish was sent before the previews showed version ${String(v)}`);
    },
    write(base) {
      if (world.server.writers.get(base) === "other" && !world.conflictShown)
        fail("rule 4", `a save went over the other organiser's version ${String(base)}`);
    },
    reload() {
      const lost = unsent().filter(
        (f) => publishedAt === undefined || (editedAt.get(f) ?? 0) < publishedAt,
      );
      if (lost.length > 0) fail("rule 1", `the reload dropped ${lost.join(", ")}`);
    },
  };

  const list = moves(kind, r);
  let t = r.int(0, 300);
  for (let i = r.int(3, 24); i > 0; i -= 1) {
    // Bursts of quick changes and pauses between them.
    t += r.chance(0.3) ? r.int(0, 60) : r.int(50, 900);
    const move = r.pick(list);
    world.clock.setTimeout(() => {
      const edit = move(world);
      if (edit === undefined) return;
      world.say(`person sets ${edit[0]} = ${edit[1]}`);
      edits.set(edit[0], edit[1]);
      editedAt.set(edit[0], world.clock.now);
    }, t);
  }
  for (let i = r.int(0, 2); i > 0; i -= 1) {
    const nth = r.int(0, 1);
    world.clock.setTimeout(
      () => {
        const clicked = world.click('[data-action="publish"]', nth);
        world.say(clicked ? "person clicks Publish" : "Publish is off: no click");
      },
      r.int(0, t + 1500),
    );
  }
  if (r.chance(0.25)) {
    world.clock.setTimeout(
      () => {
        world.say("the other organiser saves a newer draft");
        world.server.other();
      },
      r.int(0, t + 1000),
    );
  }

  let steps = 0;
  try {
    while (await world.clock.step()) {
      steps += 1;
      if (world.label === "Saved" && unsent().length > 0)
        fail("rule 2", `the label says Saved while ${unsent().join(", ")} is unsent`);
      if (steps > MAX_STEPS) {
        fail("settle", "the page never settles");
        break;
      }
      if (broken.length > 0) break;
    }
    if (!world.dead && broken.length === 0) {
      for (const field of unsent()) {
        if (world.label === "Saved") fail("rule 1", `${field} is lost and the label says Saved`);
        const shown = world.shown(field);
        if (shown !== undefined && shown !== edits.get(field))
          fail("rule 1", `${field} is neither saved nor shown (shows ${shown})`);
      }
    }
  } finally {
    await world.close();
  }
  return { seed, kind, broken, log: world.log };
}

// The main zone in three looks at 1080p, 2K and 4K, each beside the Theme studio's preview of the
// same look (#900, group `theming`; its Done when): gaps everywhere, a padded header, nothing
// clipped, no slivers, no content twice. Each look is published, then applied again as the draft,
// as the PO saw it on the dev stack, with the main zone's hub QR always beside the venue facts
// (the Wi-Fi box and the hub QR box that touched at 4K). Every zone shot fails on a gutter under
// 1.2 % of the short side, a header text on its box's edge, a box showing what the hero shows,
// and the screens' readability check; the preview shot fails unless the preview frame, drawn 1:1,
// lays out and draws as the zone at 1920 × 1080 does (previewMatches). The 2K and 4K shots are the
// book's (BOOK_ONLY), except the Dashboard look's (#918), which this PR's tier takes too. Afterwards the theme and the zone are put back as they were.
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { lookProbe } from "./demo-screenshots-looks-probe.mjs";

const HD = { width: 1920, height: 1080 };
const ZONE = "/screen/zones/main";
const STUDIO = "/theming/studio/";
/**
 * The looks of #900's Done when: each preset and the scheme the PO named; and #918's, the PO's
 * Synthwave on the main zone switched to the Dashboard (its layout third, named in the shots),
 * beside the default look's Dashboard (#1006: what no theme can break, in both).
 */
const LOOKS = [
  ["synthwave", "sunset"],
  ["default", "night"],
  ["arcade", "cabinet"],
  ["synthwave", "sunset", "dashboard"],
  ["default", "night", "dashboard"],
];
const SIZES = [
  HD,
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
];

export const LOOK_SHOTS = LOOKS.flatMap(([preset, scheme, layout]) => [
  ...SIZES.map((size) => [
    `theming-look-${preset}${layout ? `-${layout}` : ""}-zone-${size.width}x${size.height}`,
    ZONE,
    size,
    { preset, scheme, layout },
  ]),
  [
    `theming-look-${preset}${layout ? `-${layout}` : ""}-studio-1920`,
    STUDIO,
    HD,
    { preset, scheme, layout, studio: true },
  ],
]);

/** The dry run's lines. */
export const looksListed = (at) =>
  LOOK_SHOTS.map(
    ([name, path, { width, height }, o]) =>
      `  ${name}.png  ${at(path)}  (${width}×${height}, ${o.preset} · ${o.scheme})`,
  );

const probe = (frame) => frame.evaluate(lookProbe);

/** The zone has drawn its boxes, the run of show among them, and its sheets and fonts are in. */
async function drawn(frame) {
  await frame.waitForFunction(
    () =>
      document.querySelector(
        ".lanstage-region--rail > .lanstage-widget.lanstage-is-active",
      ) !== null && document.fonts.status === "loaded",
    null,
    { timeout: 40_000 },
  );
  await frame.waitForTimeout(2500);
}

/** What a zone shot fails on (#900 A, B, C, D); `p` is PROBE's answer. */
export function zoneProblems(p) {
  const problems = [];
  const u = p.u;
  for (const g of p.gutters) {
    if (g.px < 1.2 * u) problems.push(`${g.a} and ${g.b} stand ${g.px} px apart, under 1.2 % (${(1.2 * u).toFixed(1)} px)`); // prettier-ignore
  }
  for (const h of p.header) {
    if (h.px < 2 * u)
      problems.push(`${h.what} sits ${h.px} px from its box's edge, under 2 %`);
  }
  for (const c of p.cut) problems.push(`cut off: ${c}`);
  const hero = p.boxes.find((b) => b.role === "hero");
  const ONE = [
    "food_status",
    "agenda_timeline",
    "leaderboard",
    "now_playing",
    "stats",
  ];
  if (hero !== undefined && ONE.includes(hero.shows)) {
    for (const b of p.boxes) {
      if (b !== hero && b.shows === hero.shows) problems.push(`${b.id} shows ${b.shows} as the hero does`); // prettier-ignore
    }
  }
  return problems;
}

async function zoneReady(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await drawn(page);
  const problems = zoneProblems(await probe(page));
  if (problems.length > 0) throw new Error(problems.slice(0, 4).join("; "));
}

async function waitForFrame(page, suffix) {
  for (let i = 0; i < 50; i += 1) {
    const found = page.frames().find((f) => f.url().endsWith(suffix));
    if (found !== undefined) return found;
    await page.waitForTimeout(200);
  }
  return undefined;
}

/**
 * The PO's check of #900 C: the preview is the zone at 1920 × 1080 scaled down whole. The frame is
 * drawn 1:1 (its scale taken off; the page inside does not reflow) and both are shot at the same
 * moment under reduced motion: the same boxes, each showing the same type with nothing cut off,
 * and the same pixels outside the boxes (the stage, where Synthwave's sun showed in slivers) and
 * within 8 % of each box's (a countdown's seconds, the ticker's place in its line, Arcade's
 * moving scanlines). A photo or a slideshow box is left out of the pixels: each page times its
 * media from its own start.
 */
async function previewMatches(page, out, name) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const zone = await page.context().newPage();
  await zone.emulateMedia({ reducedMotion: "reduce" });
  await zone.goto(page.url().replace(/\/theming\/studio\/.*$/, ZONE));
  await page.waitForFunction(
    () => document.querySelector("iframe[data-screen-preview]")?.getAttribute("src") === "/screen/zones/main",
    null,
    { timeout: 10_000 },
  ); // prettier-ignore
  // The iframe's src is set before its navigation commits: wait for the frame, not just the attribute.
  const frame = await waitForFrame(page, ZONE);
  if (frame === undefined)
    throw new Error("the Studio draws no screen preview of the main zone");
  await Promise.all([drawn(frame), drawn(zone)]);
  // The frame 1:1 over the page for the comparison, then back in its column for the shot.
  const lift = (on) =>
    page.evaluate((up) => {
      const f = document.querySelector("iframe[data-screen-preview]");
      const box = f.closest(".lanstage-studio-preview__box");
      for (const [el, style] of [
        [
          f,
          {
            position: "fixed",
            inset: "0 auto auto 0",
            transform: "none",
            zIndex: "2147483647",
          },
        ],
        [box, { overflow: "visible" }],
        [document.documentElement, { overflow: "hidden" }],
      ]) {
        for (const [key, value] of Object.entries(style))
          el.style[key] = up ? value : "";
      }
    }, on);
  await lift(true);
  let last = "";
  // A turn may fall between the two reads: up to three tries, a few seconds apart.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.waitForTimeout(attempt === 0 ? 500 : 3000);
    const [a, b, pa, pb] = await Promise.all([
      page.screenshot(),
      zone.screenshot(),
      probe(frame),
      probe(zone),
    ]);
    const problems = [...zoneProblems(pa).map((p) => `the preview: ${p}`)];
    const boxes = (p) =>
      p.boxes.map((x) => `${x.id} ${x.rect} ${x.shows}`).join(", ");
    if (boxes(pa) !== boxes(pb)) problems.push(`the preview draws ${boxes(pa)}; the zone ${boxes(pb)}`); // prettier-ignore
    if (problems.length === 0) {
      const diff = await pixelDiff(page, a, b, pb.boxes);
      if (diff.outside > 0.005) problems.push(`${(diff.outside * 100).toFixed(1)} % of the stage outside the boxes differs`); // prettier-ignore
      for (const [id, share] of diff.boxes) {
        const media = ["photo", "playlist"].includes(
          pb.boxes.find((x) => x.id === id)?.shows,
        );
        if (!media && share > 0.08)
          problems.push(`${(share * 100).toFixed(1)} % of ${id} differs`);
      }
    }
    if (problems.length === 0) {
      if (out !== null) await page.screenshot({ path: `${out}/${name.replace(/-studio-1920$/, "-preview-1920x1080")}.png` }); // prettier-ignore
      await zone.close();
      await lift(false);
      await page.waitForTimeout(300);
      return;
    }
    last = problems.slice(0, 4).join("; ");
  }
  await zone.close();
  throw new Error(`the preview is not the zone at 1920 × 1080: ${last}`);
}

/** The share of differing pixels (a channel off by more than 32) outside the boxes and in each. */
async function pixelDiff(page, a, b, boxes) {
  const scratch = await page.context().newPage();
  try {
    return await scratch.evaluate(
      async ([A, B, rects]) => {
        const load = (s) =>
          new Promise((resolve) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.src = s;
          });
        const [ia, ib] = await Promise.all([load(A), load(B)]);
        const c = new OffscreenCanvas(ia.width, ia.height);
        const x = c.getContext("2d");
        x.drawImage(ia, 0, 0);
        const da = x.getImageData(0, 0, c.width, c.height).data;
        x.drawImage(ib, 0, 0);
        const db = x.getImageData(0, 0, c.width, c.height).data;
        const owner = (px, py) =>
          rects.findIndex(
            (r) => px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h,
          );
        const counts = rects.map(() => [0, 0]);
        const outside = [0, 0];
        for (let i = 0; i < da.length; i += 4) {
          const off = [0, 1, 2].some(
            (k) => Math.abs(da[i + k] - db[i + k]) > 32,
          );
          const p = i / 4;
          const n = owner(p % c.width, Math.floor(p / c.width));
          const bucket = n === -1 ? outside : counts[n];
          bucket[0] += 1;
          if (off) bucket[1] += 1;
        }
        return {
          outside: outside[1] / Math.max(1, outside[0]),
          boxes: rects.map((r, n) => [
            r.id,
            counts[n][1] / Math.max(1, counts[n][0]),
          ]),
        };
      },
      [
        `data:image/png;base64,${a.toString("base64")}`,
        `data:image/png;base64,${b.toString("base64")}`,
        boxes.map((x) => ({ id: x.id, ...x.box })),
      ],
    );
  } finally {
    await scratch.close();
  }
}

/**
 * The main zone's hub QR beside the venue facts, as on the PO's dev stack, in `layout` (its own
 * when null); answers the zone set for another layout and the undo.
 */
async function hubQrAlways(demo) {
  const zone = expect(
    await demo.call("GET", "/api/screen/zones/main"),
    200,
    "the main zone",
  ).body;
  let revision = zone.revision;
  const put = async (changes, what) => {
    const body = { ...zone, ...changes, revision };
    const res = await demo.call("PUT", "/api/screen/zones/main", { body });
    revision = expect(res, 200, what).body.revision;
  };
  const inLayout = (layout) =>
    put(
      { hub_qr: "always", layout_id: layout ?? zone.layout_id },
      `the hub QR always${layout ? `, the ${layout} layout` : ""}`,
    );
  await inLayout(null);
  return { inLayout, putBack: () => put({}, "the main zone put back") };
}

/** Each look published, its zone shot, then the same look drafted and the Studio shot over it. */
export async function lookShots({ demo, shot, out }) {
  if (LOOK_SHOTS.length === 0) return;
  const current = expect(
    await demo.call("GET", "/api/theming/current"),
    200,
    "the theme",
  ).body;
  const main = await hubQrAlways(demo);
  try {
    for (const [preset, scheme, layout] of LOOKS) {
      const mine = LOOK_SHOTS.filter(
        ([, , , o]) => o.preset === preset && o.layout === layout,
      );
      if (mine.length === 0) continue;
      await main.inLayout(layout ?? null);
      // Over a draft left behind too, which a version-less apply would meet as a conflict.
      const apply = async () => {
        const draft = await demo.call("GET", "/api/theming/draft");
        const body = { preset, scheme };
        if (draft.status === 200) body.draft_version = draft.body.draft_version;
        const put = await demo.call("PUT", "/api/theming/draft/preset", {
          body,
        });
        return expect(put, 200, `${preset} · ${scheme} as the draft`).body
          .draft_version;
      };
      const published = await demo.call("POST", "/api/theming/draft/publish", {
        body: { draft_version: await apply() },
      });
      expect(published, 201, `publishing ${preset} · ${scheme}`);
      for (const [name, path, size] of mine.filter(([, , , o]) => !o.studio)) {
        // The screens' readability rules at 1080p: a theme's own sizes in rem (Arcade's) read
        // small at 4K, which this list does not judge (the screens' shots take 4K in one theme).
        const readable = size.width === HD.width;
        await shot(name, path, size, SESSION, {
          fullPage: false,
          readable,
          ready: zoneReady,
          inTier: layout === "dashboard",
        });
      }
      const version = await apply();
      for (const [name, path, size] of mine.filter(([, , , o]) => o.studio)) {
        await shot(name, path, size, SESSION, {
          fullPage: false,
          ready: (page) => previewMatches(page, out, name),
        });
      }
      const gone = await demo.call(
        "DELETE",
        `/api/theming/draft?draft_version=${version}`,
      );
      expect(gone, 204, "discarding the look's draft");
    }
  } finally {
    const now = expect(
      await demo.call("GET", "/api/theming/current"),
      200,
      "the theme",
    ).body;
    if (now.revision !== current.revision) {
      const back = await demo.call(
        "POST",
        `/api/theming/revisions/${current.revision}/restore`,
        {
          body: { current_revision: now.revision },
        },
      );
      expect(back, 201, "the theme put back");
    }
    await main.putBack();
  }
}

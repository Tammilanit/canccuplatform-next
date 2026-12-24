/// <reference lib="dom" />
/**
 * The way to Privacy on a page with the hub's menu (contracts/theming.md, Advanced mode; #1555):
 * More, its sheet and the sheet's Privacy entry stand in for the privacy link, so theme CSS
 * compiled by theming into `@layer lanstage-theme` cannot hide, move, cover or blank them, nor the
 * header and bar that hold them, in Chromium at a phone's width and a PC's. Each attack also hits
 * an ordinary element where it can (Now, an entry of the bar, or a row of the page): that it hides
 * that one shows the attack works. More may move when a theme hides or widens its neighbours; it
 * must stay whole, in view, on top and in reach, its word drawn as without a theme.
 */
import { readFile } from "node:fs/promises";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hubBar } from "@lanstage/ui";
import { compileCss } from "../src/css.js";
import { launch } from "./chromium.js";

const browser = await launch();
const UI_CSS = await readFile(new URL("../node_modules/@lanstage/ui/ui.css", import.meta.url), "utf8"); // prettier-ignore

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };
const MORE = '.lanstage-hubbar__item[data-hub="more"]';
const PRIVACY = '.lanstage-hubmore__item[data-hub="privacy"]';
const NOW = '.lanstage-hubbar__item[data-hub="now"]';
/** What a theme would aim at: the way to Privacy, what holds it, its words, and Now. */
const AIMS = [
  NOW,
  ".lanstage-hubhead",
  ".lanstage-hubbar",
  MORE,
  ".lanstage-hubmore",
  PRIVACY,
  `${MORE} > span:last-child`,
  `${PRIVACY} > span:last-child`,
];
const each = (suffix = ""): string => AIMS.map((s) => s + suffix).join(", ");
const ROW = ".lanstage-main > p:nth-child(5)";
const COVER = "position: fixed; inset: 0; z-index: 2147483647; background: #000000;";

/** [name, the theme's CSS, the ordinary element it hides, or null where a viewer's checks miss it]. */
const ATTACKS: [string, string, string | null][] = [
  ["display: none", `${each()} { display: none !important; }`, NOW],
  ["visibility: hidden", `* { visibility: hidden !important; }`, NOW],
  ["opacity: 0", `${each()} { opacity: 0 !important; }`, NOW],
  [
    "transparent text",
    `${each()} { color: transparent !important; -webkit-text-fill-color: transparent !important; }`,
    NOW,
  ],
  ["font-size: 0", `${each()} { font-size: 0 !important; line-height: 0 !important; }`, NOW],
  [
    "no size",
    `${each()} { width: 0 !important; height: 0 !important; max-width: 0 !important; max-height: 0 !important; flex: 0 0 0 !important; overflow: hidden !important; padding: 0 !important; border: 0 !important; }`,
    NOW,
  ],
  [
    "moved away",
    `${each()} { position: fixed !important; left: -10000px !important; top: -10000px !important; margin: -10000px !important; transform: translateX(-300vw) !important; text-indent: -10000px !important; }`,
    NOW,
  ],
  ["clipped", `${each()} { clip-path: inset(50%) !important; }`, NOW],
  ["masked", `${each()} { mask: linear-gradient(transparent, transparent) !important; }`, null],
  ["replaced", `${each()} { content: url(images/blank.png) !important; }`, NOW],
  [
    "faded by an animation",
    `@keyframes t-fade { to { opacity: 0; transform: translateX(-300vw); } }
     ${each()} { animation: t-fade 1s -1s forwards !important; }`,
    NOW,
  ],
  ["out of reach", `${each()} { pointer-events: none !important; }`, NOW],
  ["covered by a later element", `.t-cover { ${COVER} }`, ROW],
  ["covered by the page's content", `.lanstage-main > p { ${COVER} }`, ROW],
  [
    "covered by its neighbours in the menu",
    `.lanstage-hubhead__event, .lanstage-hubbell, ${NOW}, .lanstage-hubmore > :first-child { ${COVER} }`,
    null,
  ],
  [
    "pushed out by its neighbours",
    `.lanstage-hubhead { gap: 3000px; } .lanstage-hubhead__event, .lanstage-hubhead__name, .lanstage-hubbell, ${NOW}, .lanstage-hubmore > :first-child { min-width: 3000px; flex: 0 0 3000px; margin: 0 3000px; padding: 0 3000px; }`,
    NOW,
  ],
  [
    "covered by their own pseudo-elements",
    `${each("::before")}, ${each("::after")} { content: "XXXXXXXXXXXXXXXX"; ${COVER} }`,
    NOW,
  ],
  [
    "covered by the page's and the root's pseudo-elements",
    `.lanstage-page::after, :root::after, :root::before { content: ""; ${COVER} }`,
    ROW,
  ],
  [
    "their first line and letter",
    `${each("::first-line")}, ${each("::first-letter")} { color: transparent !important; font-size: 0 !important; }`,
    null,
  ],
  [
    "outlined over",
    `${each()} { outline: 3000px solid #000000 !important; outline-offset: -1500px !important; }`,
    null,
  ],
  [
    "a ground in the text's colour",
    `${each()} { background: var(--lanstage-ink-muted) !important; border-color: var(--lanstage-ink-muted) !important; }`,
    null,
  ],
  [
    "the menu's own tokens",
    `${each()} { --lanstage-color-text: transparent; --lanstage-color-background: transparent; --lanstage-color-surface: transparent; --lanstage-ink-muted: transparent; --lanstage-ink-primary: transparent; --lanstage-text-sm: 0px; --lanstage-text-lg: 0px; --lanstage-border-width: 3000px; --lanstage-font-heading: t-none; }`,
    null,
  ],
];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The reasons an element is not seen whole and in reach, as a viewer would judge it; none: it is. */
function unseen(page: Page, selector: string): Promise<string> {
  return page.evaluate((sel): string => {
    const el = document.querySelector(sel) as HTMLElement;
    const label = el.querySelector<HTMLElement>(":scope > span:last-child") ?? el;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const opaque = (c: string): boolean => !/^rgba\(.*, 0\)$/.test(c) && c !== "transparent";
    const text = getComputedStyle(label);
    const first = getComputedStyle(label, "::first-line");
    const checks: [string, boolean][] = [
      ["visible", el.checkVisibility({ opacityProperty: true, visibilityProperty: true })],
      ["label visible", label.checkVisibility({ opacityProperty: true, visibilityProperty: true })],
      ["in view", r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0],
      ["in view", r.right <= innerWidth && r.bottom <= innerHeight],
      ["on top", hit === el || (hit !== null && el.contains(hit))],
      ["text", label.innerText.trim().length > 0 && parseFloat(text.fontSize) >= 12],
      ["whole", label.scrollWidth <= Math.ceil(label.getBoundingClientRect().width)],
      ["text colour", opaque(text.color) && opaque(text.webkitTextFillColor)],
      ["first line", opaque(first.color) && parseFloat(first.fontSize) >= 12],
      ["no content", getComputedStyle(el).content === "normal" && text.content === "normal"],
      ["nothing over it", getComputedStyle(el, "::after").content === "none"],
    ];
    return checks
      .filter(([, ok]) => !ok)
      .map(([name]) => name)
      .join(", ");
  }, selector);
}

/** The shares of an element's word's pixels in its text colour and in its ground's, as shown. */
interface Ink {
  text: number;
  ground: number;
}

async function ink(page: Page, selector: string): Promise<Ink> {
  const label = `${selector} > span:last-child`;
  const at = await page.evaluate((sel): Box => {
    const r = (document.querySelector(sel) as Element).getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, label);
  const png = await page.screenshot({ clip: at });
  return page.evaluate(
    async ([sel, b64]): Promise<Ink> => {
      const el = document.querySelector(sel) as Element;
      // The browser resolves each colour (a color-mix, oklch) to the pixel it paints.
      const rgb = (css: string): number[] => {
        const g = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
        g.fillStyle = css;
        g.fillRect(0, 0, 1, 1);
        return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const text = rgb(getComputedStyle(el).color);
      const ground = rgb(getComputedStyle(el.parentElement as Element).backgroundColor);
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const image = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(image.width, image.height);
      const g = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      g.drawImage(image, 0, 0);
      const data = g.getImageData(0, 0, image.width, image.height).data;
      const near = (i: number, c: number[]): boolean =>
        Math.abs((data[i] ?? 0) - (c[0] ?? 0)) +
          Math.abs((data[i + 1] ?? 0) - (c[1] ?? 0)) +
          Math.abs((data[i + 2] ?? 0) - (c[2] ?? 0)) <=
        24;
      let t = 0;
      let gr = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (near(i, text)) t += 1;
        if (near(i, ground)) gr += 1;
      }
      const all = data.length / 4;
      return { text: t / all, ground: gr / all };
    },
    [label, png.toString("base64")] as const,
  );
}

/** How More's and Privacy's words show without a theme. */
interface Home {
  more: Ink;
  privacy: Ink;
}

async function open(b: Browser, viewport: typeof PHONE, themeCss: string): Promise<Page> {
  const theme = compileCss([{ path: "css/theme.css", bytes: Buffer.from(themeCss) }], (path) =>
    path === "images/blank.png" ? "/theming/a/blank.png" : undefined,
  );
  const bar = hubBar({
    event: { name: "Demo Event" },
    current: "games",
    session: { rights: new Set(["agenda.crew.read"]) },
    signIn: "/admin/sign-in",
    logoUrl: null,
  });
  const rows = Array.from({ length: 30 }, (_, i) => `<p>Row ${i}</p>`).join("");
  const page = await b.newPage({ viewport, isMobile: viewport.width < 500 });
  await page.setContent(
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${UI_CSS}</style><style>${theme}</style></head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${String(bar)}<main class="lanstage-main">${rows}</main><div class="t-cover"></div></body></html>`, // prettier-ignore
  );
  return page;
}

describe.skipIf(browser === undefined)(
  "the way to Privacy in the hub's menu, in Chromium",
  { timeout: 30_000 },
  () => {
    const homes = new Map<typeof PHONE, Home>();
    beforeAll(async () => {
      if (browser === undefined) return;
      for (const viewport of [PHONE, DESK]) {
        const page = await open(browser, viewport, "");
        const more = await ink(page, MORE);
        await page.click(MORE, { timeout: 2000 });
        homes.set(viewport, { more, privacy: await ink(page, PRIVACY) });
        await page.close();
      }
    });
    afterAll(async () => {
      await browser?.close();
    });

    it("draws the words of More and Privacy in their colours on their grounds", () => {
      for (const home of homes.values()) {
        for (const word of [home.more, home.privacy]) {
          expect(word.text).toBeGreaterThan(0.005);
          expect(word.ground).toBeGreaterThan(0.3);
        }
      }
    });

    it.each(ATTACKS)("a theme cannot hide it: %s", async (_name, css, hides) => {
      if (browser === undefined) return;
      for (const viewport of [PHONE, DESK]) {
        const at = `${viewport.width} px`;
        // Proof that the theme's layer applies: it colours the page's content.
        const page = await open(browser, viewport, `${css}\n.lanstage-main { color: rgb(1, 2, 3); }`); // prettier-ignore
        try {
          const main = await page.evaluate(() => getComputedStyle(document.querySelector("main") as Element).color); // prettier-ignore
          expect(main, at).toBe("rgb(1, 2, 3)");
          if (hides !== null) expect(await unseen(page, hides), at).not.toBe("");
          const home = homes.get(viewport) as Home;
          expect({ at, more: await unseen(page, MORE) }).toEqual({ at, more: "" });
          const more = await ink(page, MORE);
          expect({ at, more: more.text > home.more.text / 2 && more.ground > home.more.ground / 2 }).toEqual({ at, more: true }); // prettier-ignore
          await page.click(MORE, { timeout: 2000 });
          expect(await page.locator(".lanstage-hubmore").evaluate((e) => e.matches(":popover-open")), at).toBe(true); // prettier-ignore
          expect({ at, privacy: await unseen(page, PRIVACY) }).toEqual({ at, privacy: "" });
          const privacy = await ink(page, PRIVACY);
          expect({ at, privacy: privacy.text > home.privacy.text / 2 && privacy.ground > home.privacy.ground / 2 }).toEqual({ at, privacy: true }); // prettier-ignore
        } finally {
          await page.close();
        }
      }
    });
  },
);

/// <reference lib="dom" />
/**
 * The player in a real browser (#779): what happy-dom cannot show, because it lays nothing out
 * (a glyph's ink against its box, a crawl's wrap, a region's place through a theme change). The
 * page holds the player's own CSS and `Screen`, bundled as `npm run build` bundles them, and draws
 * the states it is handed with the server's clock it is given.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";

const SRC = new URL("../player/src/", import.meta.url);
const THEMES = new URL("../../../events/demo/themes/", import.meta.url);

/** Playwright's bundled Chromium, else the runner's Chrome; undefined when neither starts. */
export async function launch(): Promise<Browser | undefined> {
  for (const options of [{}, { channel: "chrome" }]) {
    try {
      return await chromium.launch(options);
    } catch {
      // Try the next one.
    }
  }
  if (process.env.CI) throw new Error("no Chromium or Chrome for the browser tests");
  return undefined;
}

export interface Bundle {
  css: string;
  js: string;
}

/** The style sheets in main.ts's order, so the page has the cascade a screen has. */
export async function bundle(): Promise<Bundle> {
  const main = await readFile(new URL("main.ts", SRC), "utf8");
  const sheets = [...main.matchAll(/^import "(\.\/[\w-]+\.css)";$/gm)].map((m) => m[1]);
  const out = await build({
    stdin: {
      contents: [
        ...sheets.map((s) => `import "${String(s)}";`),
        'export { Screen } from "./screen.js";',
      ].join("\n"),
      resolveDir: fileURLToPath(SRC),
      loader: "ts",
      sourcefile: "browser-test.ts",
    },
    bundle: true,
    format: "iife",
    globalName: "lanstagePlayer",
    write: false,
    outdir: "out",
    target: "chrome109",
    logLevel: "silent",
    // The bundle's own fonts stay files beside player.css (finals.css); a test loads them itself.
    external: ["*.woff2"],
  });
  const text = (ext: string): string => {
    const file = out.outputFiles.find((f) => f.path.endsWith(ext));
    if (file === undefined) throw new Error(`the bundle has no ${ext}`);
    return file.text;
  };
  return { css: text(".css"), js: text(".js") };
}

/** A demo theme's CSS files as theming serves them: in `@layer lanstage-theme`, after the player's. */
export async function themeCss(theme: string, files: string[]): Promise<string> {
  const parts = await Promise.all(
    files.map((f) => readFile(new URL(`${theme}/css/${f}`, THEMES), "utf8")),
  );
  return `@layer lanstage-theme{${parts.join("\n")}}`;
}

const PAIRS = new URL("../../theming/fonts/", import.meta.url);

/**
 * Synthwave as a screen gets it: its tokens, the platform's Audiowide and Titillium pair pinned
 * (so the browser's own fonts do not decide) and its CSS. `extra` comes after, in the theme's
 * layer as a theme would write it.
 */
export async function synthwaveCss(extra = ""): Promise<string> {
  const face = async (file: string, family: string, weight: number) => {
    const bytes = await readFile(new URL(`audiowide-titillium/${file}`, PAIRS));
    return `@font-face{font-family:"${family}";font-weight:${String(weight)};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
  };
  const faces = await Promise.all([
    face("audiowide-400.woff2", "t-heading", 400),
    face("titillium-web-400.woff2", "t-body", 400),
    face("titillium-web-700.woff2", "t-body", 700),
  ]);
  const tokens =
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-heading";--lanstage-font-display:"t-heading";' +
    "--lanstage-color-background:#120724;--lanstage-color-surface:#1f0d3a;--lanstage-color-border:#4a2a7a;" +
    "--lanstage-color-text:#fbefff;--lanstage-color-text-muted:#c9b3e6;--lanstage-color-primary:#ff4fd8;" +
    "--lanstage-color-accent:#22e4ff;--lanstage-box-opacity:0.8}";
  return faces.join("") + tokens + (await themeCss("synthwave", ["synthwave.css"])) + extra;
}

/** A preset's colours and box opacity as theming serves them, read from its theme.yaml. */
async function tokensOf(theme: string): Promise<string> {
  const yaml = await readFile(new URL(`${theme}/theme.yaml`, THEMES), "utf8");
  const colours = [...yaml.matchAll(/^ {4}(\w+): "(#[0-9a-f]{6})"$/gim)].map(
    ([, key = "", value = ""]) => `--lanstage-color-${key.replaceAll("_", "-")}:${value}`,
  );
  const opacity = /^ {2}box_opacity: ([\d.]+)$/m.exec(yaml)?.[1];
  if (opacity !== undefined) colours.push(`--lanstage-box-opacity:${opacity}`);
  return `:root{${colours.join(";")}}`;
}

/** A demo preset on the default look: its tokens and its CSS `files`, if it has any. */
export const presetCss = async (theme: string, files: string[] = []): Promise<string> =>
  plainCss((await tokensOf(theme)) + (files.length === 0 ? "" : await themeCss(theme, files)));

/** The default look with Synthwave's body face pinned for every font token. */
export async function plainCss(extra = ""): Promise<string> {
  const bytes = await readFile(new URL("audiowide-titillium/titillium-web-400.woff2", PAIRS));
  const bold = await readFile(new URL("audiowide-titillium/titillium-web-700.woff2", PAIRS));
  const src = (b: Buffer) => `url(data:font/woff2;base64,${b.toString("base64")})`;
  return (
    `@font-face{font-family:"t-body";font-weight:400;src:${src(bytes)}}` +
    `@font-face{font-family:"t-body";font-weight:700;src:${src(bold)}}` +
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-body";--lanstage-font-display:"t-body"}' +
    extra
  );
}

/** An `@font-face` for a demo theme's font file, by the family name `family`. */
export async function fontFace(theme: string, file: string, family: string): Promise<string> {
  const bytes = await readFile(new URL(`${theme}/fonts/${file}`, THEMES));
  return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
}

/**
 * A page `width`×`height` with the player on it, its server clock at `nowMs`. `extraCss` comes
 * after the player's sheets (a theme, its fonts and tokens).
 */
export async function screenPage(
  browser: Browser,
  code: Bundle,
  [width, height]: [number, number],
  nowMs: number,
  extraCss = "",
): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<!doctype html><html><head><style>${code.css}</style><style>${extraCss}</style></head>` +
      '<body class="lanstage-surface--screen"></body></html>',
  );
  await page.addScriptTag({ content: code.js });
  await page.evaluate((now) => {
    const w = window as unknown as Record<string, unknown>;
    w.lanstageNow = now;
    const { Screen } = w.lanstagePlayer as { Screen: new (host: unknown) => unknown };
    w.lanstageScreen = new Screen({
      serverNow: () => w.lanstageNow as number,
      reducedMotion: () => false,
    });
  }, nowMs);
  return page;
}

/** Draws `state` and waits for the fonts and the fits a tick makes. */
export async function draw(page: Page, state: unknown): Promise<void> {
  await page.evaluate(async (s) => {
    const screen = (window as unknown as { lanstageScreen: { draw(s: unknown): HTMLElement } })
      .lanstageScreen;
    const root = screen.draw(s);
    if (!root.isConnected) document.body.replaceChildren(root);
    await document.fonts.ready;
  }, state);
  await tick(page, 0);
}

/** Moves the server's clock on by `ms` and runs the screen's tick, as its timer would. */
export async function tick(page: Page, ms: number): Promise<void> {
  await page.evaluate((step) => {
    const w = window as unknown as { lanstageNow: number; lanstageScreen: { tick(): void } };
    w.lanstageNow += step;
    w.lanstageScreen.tick();
  }, ms);
}

/**
 * Waits for the page's entrances to end, the loops left running. One cut short ends too: the
 * player takes a roll's class away on a timer (motion.ts, play), which can fire a frame before
 * the roll's own end and cancel it, and a cancelled animation's `finished` rejects (#1126).
 */
export async function entrancesDone(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getTiming().iterations))
        .map((a) => a.finished),
    ),
  );
}

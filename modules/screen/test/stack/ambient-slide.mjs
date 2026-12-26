// Ambient plays the slideshow (#1613): while one is live its big box takes turns between the
// clock and the slideshow. The demo stack has no live slideshow during the screen shots (the
// studio group's own is pushed and removed there), so `ambient` is the clock's turn, and this
// view hands the server's Ambient its playlist held on a slide's turn, in the default theme and
// Synthwave (which takes Ambient's clock here too, as LEAN_THEMES leave Ambient out).

export const VIEW = "ambient-slide";
const THEMES = ["default", "synthwave"];

/** Each theme's Ambient views at 1080p beyond the layouts: each view and its layout. */
export const ambientViews = (theme) =>
  THEMES.includes(theme)
    ? [[VIEW, "ambient"], ...(theme === "synthwave" ? [["ambient", "ambient"]] : [])]
    : [];

/**
 * A 16:9 slide as an organiser makes one: a heading and two lines at a slide's own sizes, so the
 * shot shows whether it reads in the box, drawn whole (object-fit: contain, claims.css).
 */
const SLIDE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d2b64"/><stop offset="1" stop-color="#4b1d64"/></linearGradient></defs>
<rect width="1920" height="1080" fill="url(#g)"/>
<text x="160" y="400" font-family="sans-serif" font-size="150" font-weight="700" fill="#fff">Welcome to the hall</text>
<text x="160" y="600" font-family="sans-serif" font-size="96" fill="#e8e8ff">Breakfast from 08:00 at the café</text>
<text x="160" y="760" font-family="sans-serif" font-size="96" fill="#e8e8ff">Quiet hours until 07:00</text>
</svg>`;

/**
 * The slide's path on the stack's own origin: the player draws only an own path (media.ts). On the
 * context: the player's service worker fetches the screen's files, which a page's route never sees.
 */
const SLIDE_PATH = "/api/screen/files/lanstage-ambient-slide.svg";

/** Ambient's hero as the server composes it, held on its playlist with one slide playing. */
export function withAmbientSlide(s) {
  const now = Date.now();
  const view = {
    item: {
      kind: "image",
      url: SLIDE_PATH,
      slide_urls: [],
      started_at: new Date(now - 2000).toISOString(),
      offset_seconds: 0,
      duration_seconds: 3600,
      muted: true,
    },
    next_item: null,
    run_seconds: 300,
    qr: null,
    stale: false,
    empty: false,
  };
  return {
    ...s,
    regions: s.regions.map((r) => {
      if (r.role !== "hero") return r;
      const at = r.widgets.findIndex((w) => w.widget === "playlist");
      if (at < 0) throw new Error("Ambient's hero composed no playlist");
      const widgets = r.widgets.map((w, i) => (i === at ? { ...w, view } : w));
      return { ...r, widgets, order: [at], rotation: "sequence" };
    }),
  };
}
withAmbientSlide.serve = (page) =>
  page
    .context()
    .route(`**${SLIDE_PATH}`, (route) =>
      route.fulfill({ status: 200, contentType: "image/svg+xml", body: SLIDE_SVG }),
    );

/** The slide drawn whole in the hero before the shot: loaded, and inside the box. */
export async function slideWhole(page) {
  const media = '.lanstage-region[data-role="hero"] .lanstage-widget--playlist .lanstage-widget__media'; // prettier-ignore
  await page.waitForSelector(media, { timeout: 30_000 });
  await page.waitForFunction(
    (sel) => {
      const img = document.querySelector(sel);
      return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
    },
    media,
    { timeout: 30_000 },
  );
  const whole = await page.evaluate((sel) => {
    const img = document.querySelector(sel);
    const box = img?.closest(".lanstage-region")?.getBoundingClientRect();
    const r = img?.getBoundingClientRect();
    return box !== undefined && r !== undefined && r.top >= box.top - 1 && r.bottom <= box.bottom + 1; // prettier-ignore
  }, media);
  if (!whole) throw new Error("ambient-slide: the slide is not inside Ambient's big box");
}

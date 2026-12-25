/// <reference lib="dom" />
/**
 * The screen preview's stand-ins for the Studio's browser tests (studio-preview.browser.test.ts,
 * studio-publish.browser.test.ts): screen's API and its virtual screen as the screen module
 * answers them; the stand-in player keeps what the Studio posts it, and acknowledges it only when
 * told to. `screen` is what it draws, for the layout guard (#1007).
 */
import type { Page, Route } from "playwright-core";
import { expect } from "vitest";
import { demoFiles } from "./packaging.js";
import type { studioSuite } from "./studio-page.js";
import { packageZip } from "./zips.js";

type Suite = ReturnType<typeof studioSuite>;

export const area = (column: number, row: number, columns: number, rows: number) => ({
  column,
  row,
  columns,
  rows,
});

export const region = (id: string, at: ReturnType<typeof area>, widgets: unknown[]) => ({
  id,
  role: id,
  area: at,
  layer: 0,
  rotation: "sequence",
  order: widgets.map((_, i) => i),
  cycle_started_at: "2026-01-01T00:00:00Z",
  idle: "logo",
  idle_view: null,
  widgets,
  claim: null,
});

export const view = (fields: Record<string, unknown>, empty = false) => ({
  ...fields,
  qr: null,
  stale: false,
  empty,
});

/** A zone's state as screen serves it, its theme the published one. */
export function zoneState(name: string, logoUrl: string | null, regions: unknown[]) {
  return {
    state_version: 3,
    time: new Date().toISOString(),
    tenant: { id: "local", name: "Demo Event", time_zone: "UTC", status: "live" },
    device: { id: "mirror", name, mirror: true },
    zone: { key: name.toLowerCase(), name, epoch: "e1" },
    theme: {
      revision: 1,
      tokens_css_url: "/theming/a/tokens.css",
      css_url: null,
      logo_url: logoUrl,
      templates: [],
      layouts: [],
    },
    layout: {
      id: "pulse",
      name: "Pulse",
      aspect: "16:9",
      grid: { columns: 12, rows: 12 },
      regions: [
        { id: "header", area: area(1, 1, 12, 1), widgets: [{ widget: "logo" }] },
        { id: "hero", area: area(1, 2, 8, 10), widgets: [{ widget: "embed", embed: "drift" }] },
      ],
    },
    regions,
  };
}

export type Posted = {
  type: string;
  id: unknown;
  state: Record<string, unknown> & { regions: never[] };
};

/**
 * The Studio with screen's zones answered by `states` (a zone's key to its state, or a route
 * handler for it); `ack` makes the stand-in player confirm each state it is posted.
 */
export async function openStudio(
  s: Suite,
  states: Record<string, unknown>,
  o: { ack?: boolean; names?: Record<string, string>; screen?: string } = {},
): Promise<{ page: Page; posted: (zone: string) => Promise<Posted | undefined> }> {
  const page = await (await s.context()).newPage();
  const keys = Object.keys(states);
  await page.route("**/api/screen/zones", (r) =>
    r.fulfill({ json: { zones: keys.map((key) => ({ key, name: o.names?.[key] ?? key })) } }),
  );
  for (const key of keys) {
    const answer = states[key];
    await page.route(`**/api/screen/zones/${key}/state`, (r: Route) =>
      typeof answer === "function"
        ? (answer as (r: Route) => Promise<void>)(r)
        : r.fulfill({ json: answer }),
    );
    const ack = o.ack
      ? `e.source.postMessage({ type: "lanstage-screen-preview-drawn", id: e.data.id }, e.origin);`
      : "";
    // Only a state to draw, as the player takes it: the live preview's token posts reach this
    // frame too, and one landing last would stand in for the state (#911).
    await page.route(`**/screen/zones/${key}`, (r) =>
      r.fulfill({
        contentType: "text/html",
        body: `<body>${o.screen ?? ""}<script>addEventListener("message", (e) => { if (e.data?.type !== "lanstage-screen-preview") return; window.posted = e.data; ${ack} });</script></body>`,
      }),
    );
  }
  await page.goto(`${s.origin}/theming/studio/yours`);
  const posted = (zone: string) =>
    page
      .frame({ url: new RegExp(`/screen/zones/${zone}$`) })
      ?.evaluate(() => (window as { posted?: Posted }).posted) ?? Promise.resolve(undefined);
  return { page, posted };
}

/**
 * A draft whose CSS differs from what is published, so Publish waits for its previews; `css` is
 * added to its theme.css.
 */
export async function heldDraft(s: Suite, css = ""): Promise<void> {
  const files = await demoFiles("terminal");
  files["css/theme.css"] = Buffer.concat([
    files["css/theme.css"] ?? Buffer.alloc(0),
    Buffer.from(`\n${css}\n`),
  ]);
  const res = await fetch(`${s.origin}/api/theming/draft/package`, {
    method: "PUT",
    headers: {
      cookie: "lanstage_session=embedder",
      origin: s.origin,
      "content-type": "application/zip",
    },
    body: new Uint8Array(packageZip(files)),
  });
  expect(res.status).toBe(200);
  // These suites are not about the import's fit check (#1592, studio-fit.browser.test.ts): it found nothing.
  const { draft_version } = (await res.json()) as { draft_version: number };
  const fit = await fetch(`${s.origin}/api/theming/draft/fit`, {
    method: "PUT",
    headers: {
      cookie: "lanstage_session=embedder",
      origin: s.origin,
      "content-type": "application/json",
    },
    body: JSON.stringify({ draft_version, problems: [] }),
  });
  expect(fit.status).toBe(200);
}

export const surfacesShown = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLIFrameElement>("iframe[data-preview]")]
      .filter((f) => !f.hasAttribute("data-screen-preview"))
      .every((f) => f.contentDocument?.querySelector(".lanstage-surface") != null),
  );

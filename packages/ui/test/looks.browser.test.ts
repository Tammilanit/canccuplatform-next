/// <reference lib="dom" />
/**
 * The looks (#1600) in Chromium: the shell and its shared parts (header, menu, bar, cards, fields,
 * every button, badges, notices, tabs, a table, an empty state) pass the organiser pages' contrast
 * check in each look at 390 and 1280 px: 4.5:1 for text (7:1 in high contrast), 3:1 for a
 * control's edge. The event's tokens are left out here: theming's tests put them on top.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { button, card, field, healthBadge } from "../src/components.js";
import { contrastProblems } from "../src/contrast-check.js";
import { html } from "../src/html.js";
import type { Look } from "../src/looks.js";
import { emptyState, notice, shellPage, type EventInfo } from "../src/shell.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");
const RIGHTS = new Set(
  (
    JSON.parse(readFileSync(new URL("../src/menu.json", import.meta.url), "utf8")) as {
      groups: { items: { rights: string[] }[] }[];
    }
  ).groups.flatMap((g) => g.items.flatMap((i) => i.rights)),
);
const EVENT: EventInfo = {
  name: "Demo Event",
  status: "draft",
  timeZone: "UTC",
  startsAt: "2026-11-14T16:00:00Z",
  endsAt: "2026-11-15T12:00:00Z",
};

const BODY = html`${card({
  title: "Settings",
  body: html`<form>${field({ name: "title", label: "Title", value: "Demo", hint: "Shown on screens" })}
  <label class="lanstage-field"><span class="lanstage-label">Starts</span><input class="lanstage-input" type="date" value="2026-11-14"></label>
  ${field({ name: "bad", label: "Seats", value: "x", error: "A number, please" })}
  <div class="lanstage-cluster">${button({ label: "Save" })}${button({ label: "Preview", variant: "secondary" })}${button({ label: "Delete", variant: "danger" })}<button class="lanstage-button lanstage-button--ghost" type="button">Cancel</button></div></form>`,
})}
${notice({ kind: "info", title: "A note", text: "Plain words." })}
${notice({ kind: "ok", title: "Saved", text: "All good." })}
${notice({ kind: "warn", title: "Two items have no end time", text: "Opening words." })}
${notice({ kind: "down", title: "The bot is not in your Discord", text: "Connect it." })}
<p class="lanstage-cluster">${healthBadge("ok")}${healthBadge("degraded")}${healthBadge("down")}
<span class="lanstage-badge lanstage-badge--primary">Live</span></p>
<p>Plain text with <a href="#">a link</a>. <span class="lanstage-muted">Muted words.</span></p>
<p class="lanstage-overline">Run the event</p>
<table class="lanstage-table"><thead><tr><th>Item</th><th>When</th></tr></thead>
<tbody><tr><td>Opening words</td><td class="lanstage-muted">18:00</td></tr></tbody></table>
${emptyState({ icon: "calendar", title: "Nothing yet", text: "Add the first item.", action: button({ label: "Add" }) })}`;

async function problems(look: Look | null, width: number, scheme: "light" | "dark" = "dark") {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const doc = String(
    shellPage({
      title: "Settings",
      description: "The event's settings.",
      body: BODY,
      event: EVENT,
      session: { userName: "Demo Organiser", rights: RIGHTS, look },
      tabs: [
        { href: "#", label: "Event", current: true },
        { href: "#", label: "People" },
      ],
      now: new Date("2026-11-13T18:02:00Z"),
    }),
  )
    .replace(/<link rel="stylesheet"[^>]*>/g, "")
    .replace("</head>", `<style>${css}</style></head>`)
    .replace(/<script[^>]*><\/script>/g, "");
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
  try {
    await page.setContent(doc);
    return await page.evaluate(contrastProblems, look === "contrast" ? 7 : 4.5);
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the shell's parts in each look", () => {
  afterAll(() => browser?.close());

  for (const look of [null, "dark", "light", "contrast"] as const) {
    for (const width of [390, 1280]) {
      it(`${look ?? "no choice"} at ${width} px passes the contrast check`, async () => {
        expect(await problems(look, width)).toEqual([]);
      });
    }
  }

  it("Follow this device is light on a light device and dark on a dark one", async () => {
    if (browser === undefined) return;
    const ground = async (scheme: "light" | "dark") => {
      const page = await browser.newPage({ colorScheme: scheme });
      try {
        await page.setContent(
          `<html data-lanstage-look="device"><head><style>${css}</style></head><body class="lanstage-page"></body></html>`,
        );
        return await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      } finally {
        await page.close();
      }
    };
    expect(await ground("light")).toBe("rgb(244, 246, 251)");
    expect(await ground("dark")).toBe("rgb(15, 23, 42)");
    expect(await problems("device", 390, "light")).toEqual([]);
  });

  it("the check finds what it should: grey on grey text and a faint field edge", async () => {
    if (browser === undefined) return;
    const page = await browser.newPage();
    try {
      await page.setContent(
        `<body style="background:#fff"><p style="color:#bbb">Faint</p><input style="border:1px solid #eee;background:#fff"></body>`,
      );
      const found = await page.evaluate(contrastProblems, 4.5);
      expect(found).toHaveLength(2);
      expect(found[0]).toMatch(/^p "Faint": text 1\.9\d:1/);
      expect(found[1]).toMatch(/^input.*edge 1\.1\d:1/);
    } finally {
      await page.close();
    }
  });
});

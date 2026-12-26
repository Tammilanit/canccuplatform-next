/// <reference lib="dom" />
/**
 * Health's and Stack health's look after the clean-up round (#1591), measured in Chromium against
 * the markup admin draws (alert_views.py, alert_pages.py, alert_detail_views.py, stack_views.py,
 * alert_settings_view.py): frame 02's parts chips at a phone's right edge, Unmute as a link and
 * "Last check" beside Check now; frame 03 B's "What happened" above "What still works" on a
 * phone; plan-stack-health B's dialog spaced as the other dialogs, its day in words over the
 * picker; plan-alert-settings' steppers as one joined control, "2 min" with no gap on a phone.
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

const CHIP = (word: string) =>
  `<span class="lanstage-tip"><span class="lanstage-badge lanstage-badge--ok" tabindex="0">${word}</span></span>`;
const PARTS = `<div class="lanstage-card lanstage-card--flush"><table class="lanstage-table lanstage-parts" id="parts"><thead class="lanstage-hide-phone"><tr><th>Part</th><th>State</th><th>What it says</th><th></th></tr></thead><tbody>
  <tr><td class="lanstage-parts__name">Screens</td><td class="lanstage-parts__chip">${CHIP("2 dark")}</td><td class="lanstage-hide-phone">2 dark, 1 blank</td><td class="lanstage-hide-phone lanstage-parts__way"><a class="lanstage-row-way" id="way" href="#">Open devices &rsaquo;</a></td></tr>
  <tr><td class="lanstage-parts__name">Notifications</td><td class="lanstage-parts__chip">${CHIP("OK")}</td><td class="lanstage-hide-phone">Pushes go out</td><td class="lanstage-hide-phone lanstage-parts__way"></td></tr>
</tbody></table></div>`;
const MUTED = `<div class="lanstage-band"><section class="lanstage-card"><h2 class="lanstage-card__title">Muted</h2><ul class="lanstage-plain-list lanstage-panel-rows"><li class="lanstage-panel-row"><b>Lobby screen</b><span class="lanstage-muted">until 16:05 · Player Three · "PC moved"</span><form method="post" action="#" class="lanstage-inline-form"><button class="lanstage-row-way" id="unmute" type="submit">Unmute</button></form></li></ul></section></div>`;
const HEAD = `<div class="lanstage-pagehead"><div><h1 class="lanstage-pagehead__title">Health</h1><p class="lanstage-pagehead__desc">What needs the crew now.</p></div><div class="lanstage-cluster"><span class="lanstage-last-check lanstage-hide-phone" id="last"><span>Last check 15:05:47</span><span>every 10 s</span></span><a class="lanstage-button lanstage-button--secondary" id="check" href="#">Check now</a></div></div>`;
const INCIDENT = `<div class="lanstage-band lanstage-incident-page"><section class="lanstage-card" id="happened"><h2 class="lanstage-card__title">What happened</h2><p>15:02 Incident opened</p></section><div class="lanstage-stack"><section class="lanstage-card" id="check-list"><h2 class="lanstage-card__title">What to check</h2><ol class="lanstage-checks"><li>Is the screen on?</li></ol></section><section class="lanstage-card" id="still"><h2 class="lanstage-card__title">What still works</h2><p class="lanstage-still">The other screens keep playing.</p></section></div></div>`;
const STEPPER = `<div class="lanstage-kinds"><div class="lanstage-kind"><div class="lanstage-field lanstage-kind__name"><label>A screen is dark</label></div><span class="lanstage-kind__word lanstage-hide-phone">after</span><div class="lanstage-field lanstage-kind__after"><span class="lanstage-stepper" id="stepper"><span class="lanstage-tip"><button type="button" class="lanstage-stepper__button" id="less" aria-label="Less">&minus;</button></span><span class="lanstage-inputgroup" id="group"><input class="lanstage-input" id="number" type="number" value="2" aria-label="Screen dark after"><span class="lanstage-inputgroup__add" id="unit">min<span class="lanstage-only-phone"> &rsaquo;</span></span></span><span class="lanstage-tip"><button type="button" class="lanstage-stepper__button" id="more" aria-label="More">+</button></span></span></div></div></div>`;
// The dialog as alerts-until.js leaves it: the day's words shown over the date field.
const DIALOG = `<div class="lanstage-sheet-backdrop"><form class="lanstage-card lanstage-dialog lanstage-sheet" id="dialog"><h2 class="lanstage-card__title">Alerts on until …</h2><p class="lanstage-card__desc" id="desc">Platform alerts are sent until the end of the day you pick.</p><div class="lanstage-field" id="until"><p class="lanstage-field__label">Until</p><div class="lanstage-chips" role="radiogroup"><label class="lanstage-chip"><input type="radio" name="alerts_until" checked>7 days</label></div></div><div class="lanstage-field lanstage-day-pick lanstage-day-pick--on" id="day"><label class="lanstage-field__label" for="d">Or a day</label><span class="lanstage-day-pick__box"><input class="lanstage-input" id="d" type="date" value="2026-11-17"><span class="lanstage-input lanstage-day-pick__shown" id="shown" aria-hidden="true"><span>Tue 17 Nov, end of day</span><span class="lanstage-i lanstage-i--calendar" aria-hidden="true"></span></span></span><p class="lanstage-field__hint lanstage-muted lanstage-small" id="hint">At most 14 days ahead.</p></div><input type="hidden" name="alerts_until_shown" value="2026-11-17"><p class="lanstage-muted lanstage-small" id="audit">Saved to the audit log.</p><div class="lanstage-dialog__actions"><a class="lanstage-button lanstage-button--secondary" href="#">Cancel</a><button class="lanstage-button lanstage-button--primary" type="submit">Turn on</button></div></form></div>`;

async function render(width: number, body: string): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.setContent(
    `<!doctype html><html><head><style>${css}</style></head><body class="lanstage-page" style="padding:16px">${body}</body></html>`,
  );
  return page;
}

type Box = { left: number; right: number; top: number; bottom: number };
const boxes = <K extends string>(page: Page, ids: K[]): Promise<Record<K, Box>> =>
  page.evaluate((ids) => {
    const out: Record<string, Box> = {};
    for (const id of ids) {
      const r = (document.getElementById(id) as Element).getBoundingClientRect();
      out[id] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }
    return out;
  }, ids);

describe.skipIf(browser === undefined)("Health and Stack health (#1591)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("lines the parts' chips up at a phone's right edge (frame 02 B)", async () => {
    const page = await render(390, PARTS);
    const ends = await page.evaluate(() => {
      const table = (document.getElementById("parts") as Element).getBoundingClientRect();
      return [...document.querySelectorAll("#parts .lanstage-badge")].map(
        (chip) => table.right - chip.getBoundingClientRect().right,
      );
    });
    await page.close();
    const [first = NaN, second = NaN] = ends;
    for (const end of ends) expect(end).toBeLessThanOrEqual(12.5);
    expect(Math.abs(first - second)).toBeLessThan(0.5);
  });

  it("draws Unmute as a link in the accent, as the parts' ways (frame 02)", async () => {
    const page = await render(1280, MUTED + PARTS);
    const look = await page.evaluate(() => {
      const style = (id: string) => getComputedStyle(document.getElementById(id) as Element);
      const unmute = style("unmute");
      return {
        color: unmute.color,
        way: style("way").color,
        background: unmute.backgroundColor,
        border: unmute.borderTopWidth,
        weight: unmute.fontWeight,
        wayWeight: style("way").fontWeight,
      };
    });
    await page.close();
    expect(look.color).toBe(look.way);
    expect(look.background).toBe("rgba(0, 0, 0, 0)");
    expect(look.border).toBe("0px");
    expect(look.weight).toBe(look.wayWeight);
  });

  it('sets "Last check … every 10 s" beside Check now, in two lines (frame 02 A)', async () => {
    const page = await render(1280, HEAD);
    const b = await boxes(page, ["last", "check"]);
    const lines = await page.evaluate(() =>
      [...(document.getElementById("last") as Element).children].map(
        (line) => line.getBoundingClientRect().top,
      ),
    );
    await page.close();
    expect(b.last.right).toBeLessThanOrEqual(b.check.left);
    const middle = (b.last.top + b.last.bottom) / 2;
    expect(middle).toBeGreaterThan(b.check.top);
    expect(middle).toBeLessThan(b.check.bottom);
    const [one = NaN, two = NaN] = lines;
    expect(two).toBeGreaterThan(one);
  });

  it('puts "What happened" between what to check and what still works on a phone (frame 03 B)', async () => {
    const page = await render(390, INCIDENT);
    const b = await boxes(page, ["check-list", "happened", "still"]);
    await page.close();
    expect(b["check-list"].bottom).toBeLessThanOrEqual(b.happened.top);
    expect(b.happened.bottom).toBeLessThanOrEqual(b.still.top);
  });

  it("keeps the desk's two columns: what happened on the left (frame 03 A)", async () => {
    const page = await render(1280, INCIDENT);
    const b = await boxes(page, ["check-list", "happened", "still"]);
    await page.close();
    expect(b.happened.right).toBeLessThanOrEqual(b["check-list"].left);
    expect(b["check-list"].bottom).toBeLessThanOrEqual(b.still.top);
  });

  for (const width of [390, 1280]) {
    it(`spaces the "Alerts on until …" dialog by its gap alone at ${width} px`, async () => {
      const page = await render(width, DIALOG);
      const b = await boxes(page, ["desc", "until", "day", "d", "hint", "audit"]);
      await page.close();
      expect(b.until.top - b.desc.bottom).toBeCloseTo(16, 0);
      expect(b.day.top - b.until.bottom).toBeCloseTo(16, 0);
      expect(b.audit.top - b.day.bottom).toBeCloseTo(16, 0);
      expect(b.hint.top - b.d.bottom).toBeLessThanOrEqual(8);
    });
  }

  it("shows the day's words over the date field, which stays the control", async () => {
    const page = await render(1280, DIALOG);
    const b = await boxes(page, ["d", "shown"]);
    const field = await page.evaluate(() => {
      const d = document.getElementById("d") as HTMLElement;
      const r = d.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { opacity: getComputedStyle(d).opacity, onTop: top === d };
    });
    await page.close();
    expect(b.shown.bottom - b.shown.top).toBeGreaterThan(30);
    expect(Math.abs(b.d.left - b.shown.left)).toBeLessThan(0.5);
    expect(Math.abs(b.d.right - b.shown.right)).toBeLessThan(0.5);
    expect(field).toEqual({ opacity: "0", onTop: true });
  });

  it("joins the stepper's Less, number and More into one control (plan-alert-settings A)", async () => {
    const page = await render(1280, STEPPER);
    const b = await boxes(page, ["less", "group", "more", "stepper"]);
    const border = await page.evaluate(
      () => getComputedStyle(document.getElementById("stepper") as Element).borderTopWidth,
    );
    await page.close();
    expect(b.group.left - b.less.right).toBeLessThan(1.5);
    expect(b.more.left - b.group.right).toBeLessThan(1.5);
    expect(border).not.toBe("0px");
  });

  it('reads "2 min" with no gap on a phone (plan-alert-settings B)', async () => {
    // The digit is drawn inside the number field (where Chromium also keeps its spin button), so
    // the gap is measured in pixels: the digit's last inked column to the unit's first.
    const page = await render(390, STEPPER);
    const b = await boxes(page, ["number", "unit"]);
    const shot = await page.screenshot({
      clip: {
        x: b.number.left,
        y: b.number.top,
        width: b.unit.right - b.number.left,
        height: b.number.bottom - b.number.top,
      },
    });
    const inked = await page.evaluate(async (png) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const g = canvas.getContext("2d") as CanvasRenderingContext2D;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      const away = (i: number) =>
        Math.abs((d[i] ?? 0) - (d[0] ?? 0)) +
        Math.abs((d[i + 1] ?? 0) - (d[1] ?? 0)) +
        Math.abs((d[i + 2] ?? 0) - (d[2] ?? 0));
      const columns: number[] = [];
      for (let x = 0; x < img.width; x++)
        for (let y = 0; y < img.height; y++)
          if (away((y * img.width + x) * 4) > 90) {
            columns.push(x);
            break;
          }
      return columns;
    }, shot.toString("base64"));
    await page.close();
    const edge = b.number.right - b.number.left;
    const digit = Math.max(...inked.filter((x) => x < edge));
    const unit = Math.min(...inked.filter((x) => x >= edge));
    expect(unit - digit).toBeLessThanOrEqual(9);
  });
});

// @vitest-environment happy-dom
/**
 * "Preview with sample data" in the zone editor (#1498, O3): a box under the preview time asks
 * the zone preview for the bot's boxes filled with sample data; opened from the Live data list,
 * it is ticked and the preview runs at once. A preview on a real screen never takes it.
 */
import type { HTMLButtonElement, HTMLElement, HTMLInputElement } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { document, open, win, zone } from "./studio-zone-page.js";

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
});

const box = () => document.querySelector<HTMLInputElement>("[data-preview-sample]");

describe("the zone editor's sample data", () => {
  it("is offered unticked, and a ticked box asks the preview for it", async () => {
    const { form, calls } = await open(zone());
    expect(box()?.checked).toBe(false);
    (form.querySelector("[data-zone-preview]") as HTMLElement).click();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(calls[0]?.url).toBe("/api/screen/zones/main/preview");
    (box() as HTMLInputElement).checked = true;
    (form.querySelector("[data-zone-preview]") as HTMLElement).click();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(calls[1]?.url).toBe("/api/screen/zones/main/preview?sample=1");
  });

  it("is ticked and previewed at once when the Live data list opened the editor", async () => {
    const { calls } = await open(zone(), null, BUILT_IN_LAYOUTS, undefined, undefined, true);
    expect(box()?.checked).toBe(true);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(calls[0]?.url).toBe("/api/screen/zones/main/preview?sample=1");
  });

  it("never reaches a preview on a real screen", async () => {
    const { calls } = await open(zone(), null, BUILT_IN_LAYOUTS, undefined, undefined, true);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    (document.querySelector("[data-screen-preview-open]") as HTMLElement).click();
    const dialog = document.querySelector("[data-screen-preview-dialog]") as HTMLElement;
    dialog.insertAdjacentHTML("afterbegin", '<input type="radio" name="preview_device" value="d1" checked>'); // prettier-ignore
    const start = dialog.querySelector("[data-screen-preview-start]") as HTMLButtonElement;
    start.disabled = false;
    start.click();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(calls[1]?.url).toBe("/api/screen/devices/d1/preview");
    expect(JSON.stringify(calls[1]?.body)).not.toContain("sample");
  });
});

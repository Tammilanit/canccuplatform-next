/// <reference lib="dom" />
/** What the live preview's browser tests share: the organiser's starting draft and the frames. */
import { readFile } from "node:fs/promises";
import type { Frame, Page } from "playwright-core";
import { expect } from "vitest";
import type { studioSuite } from "./studio-page.js";

const BLACK_LOGO = new URL("../../../events/demo/images/logo-black.svg", import.meta.url);

export const SCREEN = "iframe[data-screen-preview]";
export const PHONE = 'iframe[data-surface="phone"]';
export const HUB = 'iframe[data-surface="page"]';

/** A draft from Default · Night with the black logo, as an organiser starts. */
export async function eventDraft(s: ReturnType<typeof studioSuite>): Promise<void> {
  const applied = await s.api("PUT", "/api/theming/draft/preset", {
    preset: "default",
    scheme: "night",
  });
  expect(applied.status).toBe(200);
  const version = ((await applied.json()) as { draft_version: number }).draft_version;
  const put = await fetch(
    `${s.origin}/api/theming/draft/file?path=images%2Flogo.svg&draft_version=${version}`,
    {
      method: "PUT",
      headers: { cookie: "lanstage_session=embedder", origin: s.origin },
      body: new Uint8Array(await readFile(BLACK_LOGO)),
    },
  );
  expect(put.status).toBe(200);
}

/** The frame an iframe of the preview column shows. */
export async function frame(page: Page, selector: string): Promise<Frame> {
  const f = await (await page.waitForSelector(selector, { state: "attached" })).contentFrame();
  if (f === null) throw new Error(`${selector} shows no frame`);
  return f;
}

export const cssVar = (f: Frame, name: string) =>
  f.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

export const saveState = (page: Page) => page.getAttribute(".lanstage-studio", "data-save-state");

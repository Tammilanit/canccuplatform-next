/**
 * The zone editor's page as a browser loads it (static/studio-zone.js and studio-layout.js, on
 * the page src/studio/zone-views.ts draws, with studio.js's real helpers and strings), for the
 * editor's happy-dom tests. The test file sets `@vitest-environment happy-dom`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HTMLElement, Window } from "happy-dom";
import { vi } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { CLIENT_KEYS, translator } from "../src/studio/messages.js";
import type { ViewContext } from "../src/studio/views.js";
import { NO_LIVE, type EditorLive } from "../src/studio/zone-live.js";
import { zoneEditorView, type Zone } from "../src/studio/zone-views.js";

// The environment's globals, typed by happy-dom: this module's compiler has no DOM library.
export const win = globalThis as unknown as Window;
export const { document } = win;
export const t = translator("en");
const STUDIO_JS = readFileSync(join(import.meta.dirname, "../static/studio.js"), "utf8");
// The shell's undo bar and in-page question (#1603), loaded fresh for each page.
const UNDO_JS = readFileSync(join(import.meta.dirname, "../../../packages/ui/undo.js"), "utf8");
// A plain script has no types, so the path stays a value rather than a module to look up.
const SCRIPT = "../static/studio-zone.js";
const c: ViewContext = {
  t,
  rights: new Set(["screen.zones.write"]),
  nowMs: 0,
  timeZone: "UTC",
  startUrl: null,
};

export const zone = (extra: Partial<Zone> = {}): Zone => ({
  key: "main",
  name: "Main",
  layout_id: "pulse",
  regions: {},
  regions_by_layout: {},
  pool: { exclude: [] },
  header: null,
  hub_qr: "always",
  screen_name: "auto",
  hero_region: null,
  grow_for_showcase: false,
  motion_level: null,
  ticker_speed: null,
  smoothness: "smooth",
  show_names: true,
  sound: { enabled: false, device_id: null },
  revision: 3,
  ...extra,
});

export interface Call {
  method: string;
  url: string;
  body: Record<string, unknown>;
}

/** The zone page with its scripts run, as a browser loads it. */
export async function open(
  z: Zone,
  edit: string | null = null,
  layouts = BUILT_IN_LAYOUTS,
  live: EditorLive = NO_LIVE,
  boxSeconds?: number,
  /** Opened from the Live data list's "Preview with sample data" (#1498). */
  sample = false,
) {
  const text = JSON.stringify(Object.fromEntries(CLIENT_KEYS.map((k) => [k, t(k)])));
  document.body.innerHTML = `<script type="application/json" id="lanstage-studio-text">${text}</script>
    <p class="lanstage-studio-notice" role="status" hidden></p>
    ${String(zoneEditorView(c, z, layouts, [], [z], z.layout_id, edit, live, boxSeconds, sample)).replace(/<iframe[^>]*><\/iframe>/g, "")}`;
  delete (win as unknown as { lanstageUndo?: unknown }).lanstageUndo;
  win.eval(UNDO_JS);
  win.eval(STUDIO_JS);
  const calls: Call[] = [];
  // studio-zone.js takes the helpers as it starts, so they are replaced before it runs.
  Object.assign((win as unknown as { lanstageStudio: object }).lanstageStudio, {
    api: (method: string, url: string, body: Record<string, unknown>) => {
      // The running previews' notice reads them as the page opens (studio-screen-preview.js).
      if (method === "GET")
        return Promise.resolve({ ok: true, status: 200, data: { previews: [] } });
      calls.push({ method, url, body });
      // The preview frame is cut from this page, so a preview's answer must not reach it.
      if (url.split("?")[0]?.endsWith("/preview"))
        return Promise.resolve({ ok: false, status: 400, data: { error: { code: "x" } } });
      return Promise.resolve({ ok: true, status: 200, data: { revision: z.revision + 1 } });
    },
    reloadWith: vi.fn(),
  });
  vi.resetModules();
  await import(/* @vite-ignore */ SCRIPT);
  const form = document.querySelector("form[data-zone]") as HTMLElement;
  return {
    form,
    calls,
    notice: document.querySelector(".lanstage-studio-notice") as HTMLElement,
    region: (id: string) => form.querySelector(`[data-region="${id}"]`) as HTMLElement,
    changes: () =>
      [...form.querySelectorAll("[data-changes] li")].map((li) => li.textContent.trim()),
    submit: async () => {
      form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

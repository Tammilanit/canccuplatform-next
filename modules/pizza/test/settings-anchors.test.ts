/**
 * Admin's find (#1605, contracts/admin.md, Find) opens a found Food setting at `#pizza-<key>`
 * on this form, for every setting admin declares for Food: each must have an element with that
 * id, or the page opens at its top with nothing outlined. The AI reader's are left out of the
 * find, as the form draws them only once Integrations has a key (#1586).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { PageCtx } from "../src/pages/kit.js";
import { translator } from "../src/pages/messages.js";
import { settingsForm } from "../src/pages/settings-views.js";

const declared = parse(
  readFileSync(new URL("../../admin/declarations/pizza.yaml", import.meta.url), "utf8"),
) as { groups: { id: string; keys: string[] }[] };

const ctx: PageCtx = {
  t: translator("en"),
  lang: "en",
  zone: "UTC",
  tenant: "demo",
  session: {
    userId: "u_organiser",
    userName: "Organiser",
    rights: new Set<string>(),
    expiresAt: new Date(Date.now() + 3_600_000),
    superadmin: false,
    look: null,
  },
};

describe("Food's settings form, where admin's find opens a setting", () => {
  it("has an element with the field's id for every declared setting it draws", () => {
    for (const reader of [false, true]) {
      const page = String(settingsForm(ctx, { values: {}, version: 1, reader, write: true }));
      for (const group of declared.groups) {
        if (group.id === "reader" && !reader) continue;
        for (const key of group.keys) expect(page, key).toContain(`id="pizza-${key}"`);
      }
    }
  });
});

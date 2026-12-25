/**
 * The polish's knobs (#1592; contracts/theming.md, Box looks): `tokens.polish` sets how strong the
 * screen boxes' glow and tint are and whether they are opaque, as token CSS the player's polish
 * reads. A theme that sets none keeps exactly the token CSS it had.
 */
import { describe, expect, it } from "vitest";
import { platformTokens, themeTokens, tokensCss } from "../src/tokens.js";
import { draftFiles } from "./drafting.js";
import type { DraftBody } from "./drafting.js";

type Body = DraftBody & { manifest: { tokens: Record<string, unknown> } };
import { DATABASE_URL, code, send } from "./helpers.js";

const css = (polish: unknown, boxOpacity?: number) =>
  tokensCss({ ...platformTokens(), polish }, [], {}, boxOpacity);

describe("the polish's token CSS", () => {
  it("writes the glow's and the tint's strength for each step", () => {
    expect(css({ glow: "none", tint: "strong" })).toContain(
      "  --lanstage-polish-glow-strength: 0;\n  --lanstage-polish-tint-strength: 2;\n",
    );
    expect(css({ glow: "soft", tint: "normal" })).toContain(
      "  --lanstage-polish-glow-strength: 0.5;\n  --lanstage-polish-tint-strength: 1;\n",
    );
    expect(css({ glow: "strong" })).toContain("  --lanstage-polish-glow-strength: 1.6;\n");
  });

  it("writes nothing new for a theme that sets no polish", () => {
    expect(css(undefined)).toBe(tokensCss(platformTokens()));
    expect(css(undefined)).not.toContain("polish");
  });

  it("makes the boxes fully opaque when they are opaque, whatever the brand's box opacity", () => {
    expect(css({ boxes: "opaque" }, 0.6)).toContain("  --lanstage-box-opacity: 1;\n");
    // See-through keeps the brand's opacity, as raised for the colours.
    expect(css({ boxes: "see_through" }, 0.6)).toBe(css(undefined, 0.6));
    expect(css(undefined, 0.6)).not.toContain("  --lanstage-box-opacity: 1;\n");
  });

  it("is kept by a revision's tokens when set, and absent when not", () => {
    expect(themeTokens({ polish: { glow: "none" } }).polish).toEqual({ glow: "none" });
    expect(themeTokens({})).not.toHaveProperty("polish");
  });
});

describe.skipIf(!DATABASE_URL)("PATCH /api/theming/draft/tokens with the polish", () => {
  const d = draftFiles();

  it("sets the knobs without making the theme advanced, a null knob going back to its default", async () => {
    await d.fresh();
    const set = await send(d.h, "PATCH", "/api/theming/draft/tokens", {
      draft_version: 1,
      tokens: { polish: { glow: "strong", boxes: "opaque" } },
    });
    expect(set.statusCode).toBe(200);
    const draft = set.json<Body>();
    expect([draft.mode, draft.manifest.tokens.polish]).toEqual([
      "simple",
      { glow: "strong", boxes: "opaque" },
    ]);
    const field = await send(d.h, "PATCH", "/api/theming/draft/tokens", {
      draft_version: 2,
      tokens: { polish: { glow: null, tint: "none" } },
    });
    expect(field.json<Body>().manifest.tokens.polish).toEqual({
      boxes: "opaque",
      tint: "none",
    });
    const reset = await send(d.h, "PATCH", "/api/theming/draft/tokens", {
      draft_version: 3,
      tokens: { polish: null },
    });
    expect(reset.json<Body>().manifest.tokens).not.toHaveProperty("polish");
  });

  it("refuses an unknown knob or step", async () => {
    await d.fresh();
    for (const polish of [{ glow: "blinding" }, { shine: "soft" }, { boxes: "glass" }]) {
      const res = await send(d.h, "PATCH", "/api/theming/draft/tokens", {
        draft_version: 1,
        tokens: { polish },
      });
      expect([res.statusCode, code(res)]).toEqual([400, "invalid_request"]);
    }
  });
});

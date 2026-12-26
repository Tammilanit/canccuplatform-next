import { describe, expect, it } from "vitest";
import { html } from "../src/html.js";
import { LOOK_BORDER_WIDTH, LOOK_COLORS, LOOKS, lookOf, lookRules } from "../src/looks.js";
import { shellPage } from "../src/shell.js";
import { COLOR_TOKENS, cssVar } from "../src/tokens.js";
import { contrast } from "./contrast.js";
import { pkgFile } from "./helpers.js";

const css = pkgFile("ui.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first rule whose selector list holds `selector`. */
function block(source: string, selector: string): Record<string, string> {
  const at = Math.max(source.indexOf(`${selector} {`), source.indexOf(`${selector},`));
  expect(at, `ui.css has no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  const body = source.slice(source.indexOf("{", at) + 1, source.indexOf("}", at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)) out[m[1] ?? ""] = (m[2] ?? "").trim();
  return out;
}

describe("the looks (#1600)", () => {
  it("are the four the product owner chose, in the Look page's order", () => {
    expect(LOOKS).toEqual(["device", "dark", "light", "contrast"]);
    expect(lookOf("light")).toBe("light");
    expect(lookOf("Light")).toBeNull();
    expect(lookOf(null)).toBeNull();
    expect(lookOf(undefined)).toBeNull();
  });

  it("the dark look's own colours are the platform defaults, the fallback that exists", () => {
    expect(LOOK_COLORS.dark).toEqual(COLOR_TOKENS);
  });

  for (const look of ["dark", "light", "contrast"] as const) {
    const c = LOOK_COLORS[look];
    // Every colour but the grounds and the border is also read as text (an ink), so it needs a
    // text's contrast on both grounds; high contrast asks 7:1 (WCAG AAA).
    const text = look === "contrast" ? 7 : 4.5;
    it(`${look}: text, muted text and every ink reach ${text}:1 on both grounds`, () => {
      const inks = ["text", "text_muted", "primary", "status_ok", "status_degraded", "status_down"];
      // The dark defaults' primary and statuses are mixed toward the text before they are read.
      const inked = look === "dark" ? ["text", "text_muted"] : inks;
      for (const ink of inked) {
        for (const ground of ["background", "surface"] as const) {
          const seen = contrast(c[ink as keyof typeof c], c[ground]);
          expect(seen, `${ink} on ${ground}`).toBeGreaterThanOrEqual(text);
        }
      }
      expect(contrast(c.primary_text, c.primary)).toBeGreaterThanOrEqual(text);
      expect(contrast(c.primary_text, c.status_down)).toBeGreaterThanOrEqual(text);
      expect(contrast(c.accent, c.background)).toBeGreaterThanOrEqual(3);
    });
  }

  it("ui.css holds the light and high contrast looks as the tokens' values", () => {
    for (const look of ["light", "contrast"] as const) {
      const declared = block(css, `:root[data-lanstage-look="${look}"]`);
      const expected: Record<string, string> = { "color-scheme": "light" };
      for (const [name, value] of Object.entries(LOOK_COLORS[look])) {
        expected[cssVar("color", name)] = value;
      }
      if (look === "contrast") expected["--lanstage-border-width"] = LOOK_BORDER_WIDTH;
      expect(declared, look).toEqual(expected);
    }
  });

  it("Follow this device takes the light look when the device asks for light", () => {
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: light)"));
    expect(block(media, `:root[data-lanstage-look="device"]`)).toEqual(
      block(css, `:root[data-lanstage-look="light"]`),
    );
  });

  it("the superadmin console wears the looks too, over its own navy", () => {
    expect(css).toMatch(/\[data-lanstage-look="light"\] \.lanstage-surface--platform/);
    expect(css).toMatch(/\[data-lanstage-look="contrast"\] \.lanstage-surface--platform/);
  });

  it("a vendor pseudo-element has a rule of its own, so the other browser keeps the rest", () => {
    // Firefox drops a whole selector list that names ::-webkit-progress-bar, and Chromium one that
    // names ::-moz-progress-bar: High contrast's track lost its ground in Firefox that way. A list
    // whose every selector names the same vendor's pseudo-element loses nothing the other browser
    // would have drawn.
    const vendorOf = (one: string) => /::-(webkit|moz)-/.exec(one)?.[1] ?? null;
    const mixed = [...css.matchAll(/([^{}]+)\{/g)]
      .map((m) => (m[1] ?? "").trim())
      .filter((selector) => vendorOf(selector) !== null && selector.includes(","))
      .filter((selector) => {
        const vendors = new Set(selector.split(",").map((one) => vendorOf(one)));
        return vendors.size > 1 || vendors.has(null);
      });
    expect(mixed).toEqual([]);
  });

  it("lookRules writes a block per look, the device's under its media query", () => {
    const rules = lookRules({ light: { primary: "#0b7285" }, dark: {} });
    expect(rules).toContain(
      ':root[data-lanstage-look="light"] {\n  --lanstage-color-primary: #0b7285;',
    );
    expect(rules).toContain(
      '@media (prefers-color-scheme: light) {\n  :root[data-lanstage-look="device"] {',
    );
    // An empty set writes nothing: the event's own tokens already apply.
    expect(rules).not.toContain('[data-lanstage-look="dark"]');
  });
});

describe("the shell carries the person's look (#1600)", () => {
  const page = (look?: (typeof LOOKS)[number] | null) =>
    String(
      shellPage({
        title: "Run of show",
        description: "What happens when.",
        body: html`<p>Body</p>`,
        session: { userName: "Demo Organiser", rights: new Set(["admin.settings.read"]), look },
      }),
    );

  it("on the root element, so ui.css and the event's tokens apply it before the first paint", () => {
    expect(page("light")).toContain('<html lang="en" data-lanstage-look="light">');
    expect(page("contrast")).toContain('data-lanstage-look="contrast"');
  });

  it("nobody's pages change before they choose", () => {
    expect(page()).toContain('<html lang="en">');
    expect(page(null)).toContain('<html lang="en">');
  });

  it("a page without a session (a refusal before sign-in) has no look", () => {
    const bare = String(shellPage({ title: "Refused", description: "No.", body: html`<p>No</p>` }));
    expect(bare).toContain('<html lang="en">');
  });
});

describe("the visitors' pages keep the event's theme (#1600)", () => {
  it("a page on the hub's surface never carries a look, even with a session that has one", () => {
    const hub = String(
      shellPage({
        title: "Food",
        description: "Order food.",
        body: html`<p>Menu</p>`,
        surface: "hub",
        session: { userName: "Demo Organiser", rights: new Set(), look: "light" },
      }),
    );
    expect(hub).toContain('<html lang="en">');
  });
});

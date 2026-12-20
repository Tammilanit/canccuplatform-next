/**
 * The fake theming server of the save code's sequence tests (#958): one draft with a version that
 * every write must name (a stale one gets 409, as the real API answers), and the Studio page drawn
 * from it. The page keeps the real pages' shape where the save code reads it: the forms and their
 * `data-action`, the `data-refresh` parts a save draws again, the saved label and both Publish
 * buttons (held for the preview when the CSS changed, off while the draft has an error), Make it
 * yours's Reset and Advanced's "Use the system font" buttons. The box slider's step is `any`:
 * happy-dom finds 0.85 off a 0.05 step from 0.5 (a float error), and the form's check would refuse
 * every save.
 */

export type Kind = "yours" | "advanced" | "gallery";
export type Writer = "page" | "other";

export const ROUNDNESS = ["square", "soft", "round", "pill"] as const;
export const PAIRS = ["", "space-inter", "orbitron-exo"] as const;
export const FONTS = ["", "Inter", "Exo"] as const;
export const BOXES = ["0.5", "0.6", "0.75", "0.85", "0.95", "1"] as const;
export const PRESETS = [
  ["neon", "night"],
  ["neon", "sunset"],
  ["terminal", "green"],
] as const;
/** A look's own CSS: the first is the published CSS, so applying it turns Publish's hold off. */
const PRESET_CSS: Record<string, string> = {
  neon: "/* published */",
  terminal: "/* terminal */",
};
export const PUBLISHED_CSS = "/* published */";
/** CSS the server's check marks with an error: the editor saves nothing of it. */
export const UNSAFE_CSS = "@import url(x);";
/** The editor's file when the theme does not name it yet: its first Save names it and reloads. */
export const NEW_FILE = "css/new.css";
/** Make it yours's Reset: back to the look the draft came from. */
export const RESET = ["neon", "night"] as const;
/** A file's bytes the server stores with an error against it (a refused logo). */
export const REFUSED = "refused bytes";

/** What Reset puts back: the preset's colours, fonts, corners and background; the logo stays. */
const PRESET_BRAND = {
  primary: "#3ddcff",
  accent: "#b98cff",
  roundness: "soft",
  box_opacity: 0.85,
  font_pair: "",
};

export interface Draft {
  version: number;
  brand: {
    primary: string;
    accent: string;
    roundness: string;
    box_opacity: number;
    font_pair: string;
    /** The stored logo's path, or "" for none. */
    logo: string;
  };
  body: string;
  tokens: Record<string, string>;
  css: string;
  preset: string;
}

export interface Answer {
  status: number;
  data?: unknown;
  text?: string;
}

const esc = (s: string): string =>
  s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const on = (yes: boolean, attr: string): string => (yes ? ` ${attr}` : "");

export class Server {
  d: Draft;
  /** Who wrote each version: the page, or the second organiser. */
  readonly writers = new Map<number, Writer>();
  /** The draft has an error problem: Publish is off, not held for the preview. */
  errors = false;
  published: number[] = [];
  /** The files the draft holds besides the editor's CSS, by path. */
  readonly files = new Map<string, string>();
  /** The editor's file is named in theme.yaml: its Save no longer reloads. */
  listed: boolean;

  constructor(
    readonly kind: Kind,
    version: number,
    css: string,
    newFile = false,
  ) {
    this.listed = !newFile;
    this.d = {
      version,
      brand: { ...PRESET_BRAND, logo: "" },
      // Advanced's fonts, each with its "Use the system font" button in the check.
      body: kind === "advanced" ? "Exo" : "",
      tokens: { "colors.surface": "#161a2e", "sizes.gap": "8px", "fonts.heading": "Orbitron" },
      css,
      preset: "",
    };
  }

  get cssChanged(): boolean {
    return this.d.css !== PUBLISHED_CSS;
  }

  /** A field as stored, in the form the rules compare it with what the person set. */
  value(field: string): string {
    const [group, ...rest] = field.split(".");
    const key = rest.join(".");
    if (group === "brand") return String(this.d.brand[key as keyof Draft["brand"]]);
    if (group === "font") return this.d.body;
    if (group === "tokens") return this.d.tokens[key] ?? "";
    if (group === "css") return this.d.css;
    return this.d.preset;
  }

  /** The second organiser's newer draft: a change the page never makes itself (the accent). */
  other(): void {
    this.d.brand.accent = `#${(this.d.version * 7919).toString(16).padStart(6, "0").slice(-6)}`;
    this.bump("other");
  }

  /** What a write the page sent says about the version it names; undefined when it names none. */
  baseOf(method: string, url: string, body: unknown): number | undefined {
    if (method === "GET" || url.endsWith("/draft/check")) return undefined;
    const named = (body as { draft_version?: unknown } | undefined)?.draft_version;
    if (typeof named === "number") return named;
    const q = new URL(url, "http://localhost").searchParams.get("draft_version");
    return q === null ? undefined : Number(q);
  }

  handle(method: string, url: string, body: unknown): Answer {
    const path = new URL(url, "http://localhost").pathname;
    if (method === "GET" && path === `/theming/studio/${this.kind}`)
      return { status: 200, text: this.page() };
    if (method === "POST" && path === "/api/theming/draft/check")
      return {
        status: 200,
        data: {
          problems: (body as { text?: string }).text === UNSAFE_CSS ? [{ severity: "error" }] : [],
        },
      };
    if (this.baseOf(method, url, body) !== this.d.version) {
      return {
        status: 409,
        data: { error: { code: "draft_conflict", message: "The draft changed meanwhile." } },
      };
    }
    const b = (body ?? {}) as Record<string, unknown>;
    const route = `${method} ${path}`;
    if (route === "PUT /api/theming/draft/brand") {
      const brand = this.d.brand;
      brand.primary = String(b.primary);
      brand.accent = String(b.accent);
      if (typeof b.roundness === "string") brand.roundness = b.roundness;
      if (typeof b.box_opacity === "number") brand.box_opacity = b.box_opacity;
      brand.font_pair = typeof b.font_pair === "string" ? b.font_pair : "";
      // A brand that names no logo has none: a save that went without it dropped it.
      brand.logo = typeof b.logo === "string" ? b.logo : "";
      return { status: 200, data: { draft: { draft_version: this.bump("page") } } };
    }
    if (route === "PATCH /api/theming/draft/tokens") {
      const tokens = (b.tokens ?? {}) as Record<string, Record<string, string | null>>;
      for (const [group, values] of Object.entries(tokens)) {
        for (const [key, value] of Object.entries(values)) {
          if (group === "fonts" && key === "body") this.d.body = value ?? "";
          else if (value === null) Reflect.deleteProperty(this.d.tokens, `${group}.${key}`);
          else this.d.tokens[`${group}.${key}`] = value;
        }
      }
      return { status: 200, data: { draft_version: this.bump("page") } };
    }
    if (route === "PUT /api/theming/draft/preset") {
      const preset = String(b.preset);
      this.d.preset = `${preset}/${String(b.scheme)}`;
      this.d.css = PRESET_CSS[preset] ?? PUBLISHED_CSS;
      if (this.kind === "yours") {
        this.d.brand = { ...PRESET_BRAND, logo: this.d.brand.logo };
        this.d.body = "";
      }
      return { status: 200, data: { draft_version: this.bump("page") } };
    }
    if (route === "PATCH /api/theming/draft/parts") {
      if (((b.css ?? []) as string[]).includes(NEW_FILE)) this.listed = true;
      return { status: 200, data: { draft_version: this.bump("page") } };
    }
    if (route === "PUT /api/theming/draft/file") {
      const file = new URL(url, "http://localhost").searchParams.get("path") ?? "";
      if (file.startsWith("images/")) this.files.set(file, String(body));
      else this.d.css = String(body);
      // A file whose bytes are REFUSED is stored with an error against it, as a scripted SVG is.
      const problems =
        String(body) === REFUSED ? [{ path: file, severity: "error", message: "unsafe" }] : [];
      return {
        status: 200,
        data: { draft_version: this.bump("page"), problems, files: [] },
      };
    }
    if (route === "DELETE /api/theming/draft/file") {
      this.files.delete(new URL(url, "http://localhost").searchParams.get("path") ?? "");
      return { status: 200, data: { draft_version: this.bump("page"), problems: [], files: [] } };
    }
    if (route === "POST /api/theming/draft/publish") {
      this.published.push(this.d.version);
      return { status: 200, data: { revision: this.published.length } };
    }
    throw new Error(`the fake server has no ${route}`);
  }

  private bump(by: Writer): number {
    this.d.version += 1;
    this.writers.set(this.d.version, by);
    return this.d.version;
  }

  /** The page's body as the server draws it now. */
  page(): string {
    const d = this.d;
    const held = !this.errors && this.cssChanged;
    const publish = `<button type="button" class="lanstage-button" data-action="publish"${on(held, "data-needs-preview")}${on(held || this.errors, "disabled")}>Publish</button>`;
    return `<div class="lanstage-studio" data-draft-version="${String(d.version)}">
<p class="lanstage-studio-notice" role="status" hidden></p>
<span class="lanstage-cluster" data-refresh="actions"><span class="lanstage-studio-saved" aria-live="polite"><svg></svg>Saved</span>${publish}</span>
<p class="lanstage-studio-publish-hint" data-refresh="publish-hint">Publish makes it live.</p>
${this.kind === "yours" ? this.yours() : this.kind === "advanced" ? this.advanced() : this.gallery()}
<div class="lanstage-studio-pendbar" data-refresh="pendbar">${publish}</div>
</div>`;
  }

  private yours(): string {
    const b = this.d.brand;
    const radios = (name: string, values: readonly string[], now: string) =>
      values
        .map((v) => `<input type="radio" name="${name}" value="${v}"${on(v === now, "checked")}>`)
        .join("");
    const logo = b.logo === "" ? "" : `<input type="hidden" name="logo" value="${esc(b.logo)}">`;
    return `<form class="lanstage-studio-form lanstage-studio-yours" data-action="brand">${logo}
<input type="file" name="logo_file">
<input type="radio" name="plate_kind" value="none" checked>
<input type="color" data-hex-for="primary" value="${b.primary}"><input class="lanstage-studio-colour__hex" name="primary" value="${b.primary}" required pattern="#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})">
<input class="lanstage-studio-colour__hex" name="accent" value="${b.accent}">
<input type="radio" name="scheme" value="dark" checked>
<input type="hidden" name="embed_color" value="">
${radios("roundness", ROUNDNESS, b.roundness)}
${radios("font_pair", PAIRS, b.font_pair)}
<div data-refresh="box-opacity"><span><input type="range" name="box_opacity" min="0.5" max="1" step="any" value="${String(b.box_opacity)}"><output>Box</output></span></div>
<div data-refresh="check">No problems.</div>
</form>
<div data-refresh="reset"><dialog id="lanstage-studio-reset"><button type="button" data-action="preset" data-preset="${RESET[0]}" data-scheme="${RESET[1]}">Reset</button></dialog></div>
<form class="lanstage-studio-form lanstage-studio-font" data-action="font"><select name="body">${FONTS.map((f) => `<option value="${f}"${on(f === this.d.body, "selected")}>${f || "System"}</option>`).join("")}</select></form>`;
  }

  private advanced(): string {
    const t = this.d.tokens;
    return `<form id="lanstage-studio-tokens" class="lanstage-studio-form" data-action="tokens" data-autosave></form>
<input form="lanstage-studio-tokens" name="colors.surface" data-var="--lanstage-color-surface" value="${t["colors.surface"] ?? ""}">
<input form="lanstage-studio-tokens" type="range" id="lanstage-gap" name="sizes.gap" data-var="--lanstage-gap" data-unit="px" min="0" max="32" step="1" value="${String(Number.parseInt(t["sizes.gap"] ?? "8", 10))}"><output for="lanstage-gap">8 px</output>
<span data-refresh="reads-surface">Reads well</span>
<form class="lanstage-studio-form lanstage-studio-editor" data-action="editor" ${this.listed ? 'data-path="css/base.css" data-listed="1"' : `data-path="${NEW_FILE}"`}><textarea name="text">${esc(this.d.css)}</textarea><button type="submit">Save</button></form>
<div data-refresh="check">No problems.${["heading", "body"].map((f) => `<button type="button" data-action="font-system" data-token="${f}">Use the system font</button>`).join("")}</div>`;
  }

  private gallery(): string {
    return `<div class="lanstage-studio-controls" data-refresh="gallery">${PRESETS.map(
      ([p, s]) =>
        `<button type="button" data-action="preset" data-preset="${p}" data-scheme="${s}" aria-pressed="${String(this.d.preset === `${p}/${s}`)}">${p} ${s}</button>`,
    ).join("")}</div>`;
  }
}

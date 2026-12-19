/// <reference lib="dom" />
/**
 * A simulated Studio page for the save code's sequence tests (#958). The real page scripts
 * (studio-sync.js, studio.js, studio-form.js, studio-live.js, studio-advanced.js, studio-brand.js)
 * run in happy-dom against the fake server (studio-sim-server.ts), behind a fake `fetch` and a fake clock that runs
 * every timer and every answer in order, so a seed replays one run exactly. studio-previews.js's
 * frames are stood in for: after each redraw, Publish's hold for the preview ends after a delay.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { Server } from "./studio-sim-server.js";
import type { Answer, Kind } from "./studio-sim-server.js";

const SCRIPTS = [
  "studio-sync.js",
  "studio.js",
  "studio-form.js",
  "studio-live.js",
  "studio-advanced.js",
  "studio-brand.js",
].map((name) => readFileSync(join(import.meta.dirname, "../static", name), "utf8"));

/** A small seeded generator (mulberry32): the same seed, the same run. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1));
  return {
    int,
    chance: (p: number): boolean => next() < p,
    pick: <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)] as T,
  };
}
export type Rng = ReturnType<typeof rng>;

/** Lets every promise a step started settle; nothing in the page waits on real time. */
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** The page's timers and the network's delays, run in time order (ties in the order set). */
export class Clock {
  now = 0;
  private seq = 0;
  private readonly tasks = new Map<number, { at: number; fn: () => void }>();
  setTimeout = (fn: () => void, ms = 0): number => {
    this.seq += 1;
    this.tasks.set(this.seq, { at: this.now + Math.max(0, ms), fn });
    return this.seq;
  };
  clearTimeout = (id?: number): void => {
    if (id !== undefined) this.tasks.delete(id);
  };
  clear(): void {
    this.tasks.clear();
  }
  /** Runs the next task and what it starts; false when nothing is left. */
  async step(): Promise<boolean> {
    let next: [number, { at: number; fn: () => void }] | undefined;
    for (const task of this.tasks) if (next === undefined || task[1].at < next[1].at) next = task;
    if (next === undefined) return false;
    this.tasks.delete(next[0]);
    this.now = next[1].at;
    next[1].fn();
    await settle();
    return true;
  }
}

/**
 * How one request goes: `ok`; `down` never reaches the server; `lost` is stored but its answer
 * never comes; `error` is a 500 that stores nothing; `bodyless` is stored and answered, but its
 * body cannot be read. `arrive` and `answer` are its delays in ms from the send.
 */
export interface Fault {
  kind: "ok" | "down" | "lost" | "error" | "bodyless";
  arrive: number;
  answer: number;
}

export interface Hooks {
  /** A request is sent, with its JSON body. */
  request?: (method: string, url: string, body?: string) => void;
  /** The server is about to store a write that names `base`. */
  write?: (base: number, method: string, url: string) => void;
  reload?: () => void;
}

export interface WorldOptions {
  kind: Kind;
  version?: number;
  css?: string;
  /** Advanced's editor holds a file the theme does not name yet. */
  newFile?: boolean;
  faults: (method: string, url: string) => Fault;
  /** How long the stand-in previews take after a redraw; undefined: they never load. */
  previews: () => number | undefined;
  hooks?: Hooks;
}

export class World {
  readonly clock = new Clock();
  readonly server: Server;
  readonly window: Window;
  readonly doc: Document;
  readonly log: string[] = [];
  dead = false;
  /** The page's requests sent and not yet answered. */
  inflight = 0;
  /** The version the stand-in previews show, once loaded. */
  previewed: number | undefined;
  private loads = 0;
  hooks: Hooks;

  constructor(private readonly o: WorldOptions) {
    this.hooks = o.hooks ?? {};
    this.server = new Server(o.kind, o.version ?? 3, o.css ?? "/* published */", o.newFile);
    this.window = new Window({ url: `http://localhost/theming/studio/${o.kind}` });
    const w = this.window as unknown as Record<string, unknown>;
    w.setTimeout = this.clock.setTimeout;
    w.clearTimeout = this.clock.clearTimeout;
    w.fetch = (input: unknown, init?: { method?: string; body?: unknown }) =>
      this.fetch(String(input), init ?? {});
    Object.defineProperty(this.window.location, "reload", {
      value: () => {
        this.say("page reloads");
        this.dead = true;
        this.clock.clear();
        this.hooks.reload?.();
      },
    });
    this.doc = this.window.document as unknown as Document;
    this.doc.body.innerHTML = this.server.page();
    this.doc.addEventListener("lanstage-studio-redraw", () => {
      this.previewed = undefined;
      this.loadPreviews();
    });
    for (const script of SCRIPTS) this.window.eval(script);
    this.loadPreviews();
  }

  say(line: string): void {
    this.log.push(`${String(this.clock.now).padStart(6)} ${line}`);
  }

  close(): Promise<void> {
    return this.window.happyDOM.close();
  }

  get root(): HTMLElement {
    return this.doc.querySelector(".lanstage-studio") as HTMLElement;
  }
  /** What the saved label says. */
  get label(): string {
    return this.doc.querySelector(".lanstage-studio-saved")?.lastChild?.textContent ?? "";
  }
  get notice(): string {
    const el = this.doc.querySelector<HTMLElement>(".lanstage-studio-notice");
    return el === null || el.hidden ? "" : el.textContent;
  }
  get conflictShown(): boolean {
    return this.notice.includes("Another organiser changed this draft");
  }

  /** studio-previews.js in short: after a redraw the frames load, then a held Publish is let go. */
  private loadPreviews(): void {
    const delay = this.o.previews();
    const version = Number(this.root.dataset.draftVersion);
    // A redraw loads the frames again: the load an older one started counts for nothing.
    const load = (this.loads += 1);
    if (delay === undefined) return;
    this.clock.setTimeout(() => {
      if (load !== this.loads || this.root.dataset.previewStale === "1") return;
      this.previewed = version;
      for (const b of this.doc.querySelectorAll<HTMLButtonElement>("[data-needs-preview]"))
        b.disabled = false;
    }, delay);
  }

  private fetch(url: string, init: { method?: string; body?: unknown }): Promise<unknown> {
    const method = init.method ?? "GET";
    if (this.dead) return new Promise(() => undefined);
    const fault = this.o.faults(method, url);
    const path = url.replace("http://localhost", "");
    const sent =
      typeof init.body === "string"
        ? ` ${init.body
            .replace(/"logo_plate":{[^}]*},/, "")
            .replace(/"backdrop":{[^}]*},?/, "")
            .slice(0, 200)}`
        : "";
    this.say(`→ ${method} ${path} (${fault.kind})${sent}`);
    this.hooks.request?.(method, url, typeof init.body === "string" ? init.body : undefined);
    this.inflight += 1;
    return new Promise((resolve, reject) => {
      const answer = (fn: () => void) => () => {
        this.inflight -= 1;
        if (!this.dead) fn();
      };
      const failed = () => {
        this.say(`← ${method} ${path} failed`);
        reject(new TypeError("Failed to fetch"));
      };
      if (fault.kind === "down") return void this.clock.setTimeout(answer(failed), fault.answer);
      this.clock.setTimeout(() => {
        const stored =
          fault.kind === "error"
            ? Promise.resolve({ status: 500, data: { error: { message: "The server failed." } } })
            : this.arrive(method, url, init.body);
        void stored.then((res) => {
          const reply = () => {
            this.say(`← ${method} ${path} ${String(res.status)}`);
            resolve(response(res, fault.kind === "bodyless"));
          };
          const late = Math.max(0, fault.answer - fault.arrive);
          this.clock.setTimeout(answer(fault.kind === "lost" ? failed : reply), late);
        });
      }, fault.arrive);
    });
  }

  private async arrive(method: string, url: string, raw: unknown): Promise<Answer> {
    const body =
      raw instanceof this.window.Blob
        ? await raw.text()
        : typeof raw === "string"
          ? (JSON.parse(raw) as unknown)
          : undefined;
    if (this.dead) return { status: 0 };
    const base = this.server.baseOf(method, url, body);
    if (base === this.server.d.version) this.hooks.write?.(base, method, url);
    return this.server.handle(method, url, body);
  }

  // The person's hands: each sets a control as a click, drag or pick would, with its events.
  private fire(el: Element, ...types: string[]): void {
    for (const type of types)
      el.dispatchEvent(new this.window.Event(type, { bubbles: true }) as unknown as Event);
  }
  choose(name: string, value: string): void {
    const radio = this.doc.querySelector<HTMLInputElement>(
      `input[name="${name}"][value="${value}"]`,
    );
    if (radio === null) return;
    // happy-dom's `:checked` still matches a radio drawn `checked` once another is chosen, and
    // the forms read the choice by `:checked`: the attribute moves with the choice, as no page
    // script reads it (only Advanced's radios read their default, and its page has none here).
    for (const other of this.doc.querySelectorAll(`input[name="${name}"]`))
      other.removeAttribute("checked");
    radio.setAttribute("checked", "");
    radio.checked = true;
    this.fire(radio, "input", "change");
  }
  /** A range, select or text field set; `blur: false` leaves a typed field without its change. */
  set(name: string, value: string, blur = true): void {
    const el = this.doc.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (el === null) return;
    el.value = value;
    this.fire(el, "input");
    if (blur) this.fire(el, "change");
  }
  blur(name: string): void {
    const el = this.doc.querySelector(`[name="${name}"]`);
    if (el !== null) this.fire(el, "change");
  }
  /** A logo picked in Make it yours's file field. */
  pickLogo(name: string, content: string): void {
    const input = this.doc.querySelector<HTMLInputElement>('input[name="logo_file"]');
    if (input === null) return;
    const list = new this.window.FileList();
    list.push(new this.window.File([content], name, { type: "image/png" }));
    (input as unknown as { files: unknown }).files = list;
    this.fire(input, "input", "change");
  }
  /** The logo field's picked file, if any. */
  get logoPicked(): string | undefined {
    return this.doc.querySelector<HTMLInputElement>('input[name="logo_file"]')?.files?.[0]?.name;
  }
  saveCss(text: string): void {
    const form = this.doc.querySelector<HTMLFormElement>('form[data-action="editor"]');
    if (form === null) return;
    (form.elements.namedItem("text") as HTMLTextAreaElement).value = text;
    form.requestSubmit();
  }
  /** A click; a person cannot click a button that is off. */
  click(selector: string, nth = 0): boolean {
    const el = this.doc.querySelectorAll<HTMLButtonElement>(selector)[nth];
    if (el === undefined || el.disabled) return false;
    el.click();
    return true;
  }
  /** What the page shows for a field now; undefined where it shows no value of its own. */
  shown(field: string): string | undefined {
    const [group, ...rest] = field.split(".");
    const key = rest.join(".");
    if (group === "brand" && (key === "roundness" || key === "font_pair"))
      return [...this.doc.querySelectorAll<HTMLInputElement>(`input[name="${key}"]`)].find(
        (el) => el.checked,
      )?.value;
    const name =
      group === "brand" ? key : group === "font" ? "body" : group === "css" ? "text" : key;
    if (group === "preset") return undefined;
    const el = this.doc.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (el === null) return undefined;
    return `${el.value}${el.dataset.unit ?? ""}`;
  }
}

function response(res: Answer, bodyless: boolean) {
  const broken = () => Promise.reject(new TypeError("network error"));
  return {
    status: res.status,
    ok: res.status >= 200 && res.status < 300,
    json: () => (bodyless ? broken() : Promise.resolve(res.data)),
    text: () => (bodyless ? broken() : Promise.resolve(res.text ?? JSON.stringify(res.data))),
  };
}

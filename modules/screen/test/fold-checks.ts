/// <reference lib="dom" />
/**
 * What every state of a folding list must hold (#1566), checked in the page (fold-table.ts): one
 * function, as `page.evaluate` sends it, so every helper is inside it.
 * - Nothing is drawn outside the box or over another of its texts.
 * - What is folded is counted, and the count is the true number.
 * - The run of show: what runs now is drawn or counted, never silently gone, and the next item's
 *   card is the next item.
 * - Playing now: every game named is drawn or counted, "+N more games" counts the games the server
 *   never listed too, and the folded line names only folded games.
 * - A paged list (#1568): checked on every page it turns; every row drawn on one of them or
 *   counted, and "+N more" counts the rows no page draws.
 */
export type Kind = "agenda" | "playing" | "paged";

interface Input {
  kind: Kind;
  id: string;
  nowMs: number;
  cases: { key: string; state: unknown; expect: Record<string, unknown> }[];
}

export async function drawAndCheck({ kind, id, nowMs, cases }: Input): Promise<string[]> {
  type Host = { serverNow(): number; reducedMotion(): boolean };
  type ScreenLike = { draw(s: unknown): HTMLElement; tick(): void };
  const w = window as unknown as {
    lanstageNow: number;
    lanstagePlayer: { Screen: new (host: Host) => ScreenLike };
  };
  const ROW = "lanstage-widget__row";
  const shown = (el: Element): boolean =>
    el.getClientRects().length > 0 &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const textOf = (el: Element | null | undefined): string =>
    (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const nameOf = (row: Element): string => textOf(row.querySelector(".lanstage-widget__name"));

  /** Each text's drawn rectangles, cut to what its own clipping parts inside the box let show. */
  type Text = { text: string; node: Node; r: DOMRect; line: number };
  function texts(box: HTMLElement): Text[] {
    const out: Text[] = [];
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el === null || textOf(el) === "" || (n.textContent ?? "").trim() === "") continue;
      if (!shown(el) || el.closest(".lanstage-fx-layer, .lanstage-widget__art") !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const raw of range.getClientRects()) {
        let r = DOMRect.fromRect(raw);
        for (let a: Element | null = el; a !== null && a !== box; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.overflowX === "visible" && s.overflowY === "visible") continue;
          const c = DOMRect.fromRect(a.getBoundingClientRect());
          // A clamped text draws its first lines only: the rest are laid out, never painted.
          const lines = parseInt(s.webkitLineClamp, 10);
          if (lines > 0) {
            const line = parseFloat(s.lineHeight) || 1.2 * parseFloat(s.fontSize);
            c.height = Math.min(c.height, parseFloat(s.paddingTop) + lines * line + 1);
          }
          const [x, y] = [Math.max(r.left, c.left), Math.max(r.top, c.top)];
          // Clipped away: an empty rect, kept empty (a DOMRect of a negative size turns over).
          r = new DOMRect(x, y, Math.max(0, Math.min(r.right, c.right) - x), Math.max(0, Math.min(r.bottom, c.bottom) - y)); // prettier-ignore
        }
        const line = parseFloat(getComputedStyle(el).lineHeight) || r.height;
        if (r.width > 0.5 && r.height > 0.5) out.push({ text: (n.textContent ?? "").trim(), node: n, r, line }); // prettier-ignore
      }
    }
    return out;
  }

  /** Texts past the box's edges, and texts drawn over one another. */
  function placed(box: HTMLElement): string[] {
    const b = box.getBoundingClientRect();
    const all = texts(box);
    const out = all
      .filter(({ r }) => r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) // prettier-ignore
      .map(({ text, r }) => `"${text}" drawn outside the box (${[r.left, r.top, r.right, r.bottom].map((v) => v.toFixed(0)).join(", ")} past ${[b.left, b.top, b.right, b.bottom].map((v) => v.toFixed(0)).join(", ")})`); // prettier-ignore
    // A text's ink, about: its line box, not its glyph box, which a face's tall metrics (a pixel
    // face's, a big figure's) reach into the next line with, less a tenth of it each way.
    const ink = ({ r, line }: Text): [number, number] => {
      const half = Math.min(r.height, line) / 2;
      const mid = (r.top + r.bottom) / 2;
      return [mid - 0.8 * half, mid + 0.8 * half];
    };
    for (const [i, a] of all.entries())
      for (const c of all.slice(i + 1)) {
        if (a.node === c.node) continue;
        const across = Math.min(a.r.right, c.r.right) - Math.max(a.r.left, c.r.left);
        const [[at, ab], [ct, cb]] = [ink(a), ink(c)];
        if (across > 2 && Math.min(ab, cb) - Math.max(at, ct) > 1)
          out.push(`"${a.text}" drawn over "${c.text}"`);
      }
    return out;
  }

  /** The "+N more" counts shown, wherever the box shows them (its list or its page footer). */
  const counts = (box: HTMLElement, re: RegExp): number[] =>
    [...box.querySelectorAll(`.${ROW}--more, .${ROW}--others .lanstage-widget__name`)]
      .filter(shown)
      .map((m) => re.exec(textOf(m))?.[1])
      .filter((n): n is string => n !== undefined)
      .map(Number);

  function agenda(box: HTMLElement, expect: Record<string, unknown>): string[] {
    const out: string[] = [];
    const list = box.querySelector(":scope > .lanstage-widget__body");
    const rows = [...(list?.querySelectorAll(`:scope > .${ROW}:not(.${ROW}--more)`) ?? [])];
    const folded = rows.filter((r) => !shown(r));
    const said = counts(box, /^\+(\d+) more/);
    if (said.length > 1) out.push(`${String(said.length)} "+N more" lines`);
    const total = said.reduce((a, b) => a + b, 0);
    if (total !== folded.length)
      out.push(`counts +${String(total)} for ${String(folded.length)} folded [${folded.map(nameOf).join(", ")}]`); // prettier-ignore
    for (const name of expect.now as string[]) {
      const row = rows.find((r) => nameOf(r) === name);
      if (row === undefined) out.push(`what runs now, "${name}", is not in the list`);
      else if (!shown(row) && total === 0) out.push(`what runs now, "${name}", is neither drawn nor counted`); // prettier-ignore
    }
    // The card: the row that draws "in 12 min" or is marked one (run-of-show-next.css), in a box
    // with its pages. A now row marked one draws as the card with no "in" (#1567, finding 1).
    const cards = rows.filter((r) => {
      const inn = r.querySelector(".lanstage-widget__in");
      return shown(r) && ((inn !== null && shown(inn)) || r.classList.contains(`${ROW}--card`));
    });
    const paged = box.querySelector(":scope > .lanstage-widget__pages") !== null;
    const next = expect.next as string | null;
    if (!paged && cards.length > 0) out.push(`a card [${cards.map(nameOf).join(", ")}] in a box without pages`); // prettier-ignore
    if (paged && next === null && cards.length > 0)
      out.push(`a card [${cards.map(nameOf).join(", ")}] with nothing next`);
    if (paged && next !== null) {
      if (cards.length !== 1 || nameOf(cards[0] as Element) !== next)
        out.push(`the card is [${cards.map(nameOf).join(", ")}], not the next item "${next}"`);
    }
    return out;
  }

  function playing(box: HTMLElement, expect: Record<string, unknown>): string[] {
    const out: string[] = [];
    const games = expect.games as { name: string; players: number }[];
    const unlisted = expect.unlisted as number;
    const others = expect.others as number | null;
    const rows = [...box.querySelectorAll(`.lanstage-widget__body > .${ROW}:not(.${ROW}--others)`)]; // prettier-ignore
    const folded = rows.filter((r) => !shown(r));
    const last = [...box.querySelectorAll(`.lanstage-widget__body > .${ROW}--others`)];
    const drawnLast = last.filter(shown);
    if (last.length > 1) out.push(`${String(last.length)} "Other games" rows`);
    for (const g of games) {
      const row = rows.find((r) => nameOf(r) === g.name);
      if (row === undefined) out.push(`"${g.name}" is not in the list`);
    }
    const said = counts(box, /^\+(\d+) more games$/);
    if (folded.length > 0) {
      const want = folded.length + unlisted;
      if (said.length !== 1 || said[0] !== want)
        out.push(`counts [${said.join(", ")}] more games for ${String(folded.length)} folded and ${String(unlisted)} never listed`); // prettier-ignore
      const players = (others ?? 0) + folded.reduce((n, r) => n + (games.find((g) => g.name === nameOf(r))?.players ?? 0), 0); // prettier-ignore
      const meta = textOf(drawnLast[0]?.querySelector(".lanstage-widget__meta"));
      if (parseFloat(meta) !== players) out.push(`the last row says "${meta}", not ${String(players)} playing`); // prettier-ignore
      // The folded games' line names folded games only, in order, and is never cut.
      const line = drawnLast[0]?.querySelector<HTMLElement>(".lanstage-widget__folded");
      if (line && shown(line)) {
        const named = textOf(line).replace(/ …$/, "").split(", ");
        const want2 = folded.map(nameOf).slice(0, named.length);
        if (named.join("|") !== want2.join("|")) out.push(`the folded line names [${named.join(", ")}], not [${want2.join(", ")}]`); // prettier-ignore
        if (line.scrollWidth > line.clientWidth + 1) out.push(`the folded line "${textOf(line)}" is cut`); // prettier-ignore
      }
    } else {
      if (said.length > 0) out.push(`"+${String(said[0])} more games" with nothing folded`);
      if (others !== null && drawnLast.length !== 1) out.push("the server's Other games is not drawn"); // prettier-ignore
    }
    return out;
  }

  /** A page is held 8 s at the default pace (fit-engine.ts, PAGE_MS; times.ts). */
  const PAGE_MS = 8000;

  /** Each page's problems, and the rows that no page draws, against the "+N more" count. */
  function paged(screen: ScreenLike, expect: Record<string, unknown>): string[] {
    const out: string[] = [];
    const names = expect.names as string[];
    const seen = new Set<string>();
    const said: number[] = [];
    const first = boxOf();
    const pages = Number(first?.dataset.fitPages ?? 1);
    for (let p = 0; p < pages; p++) {
      if (p > 0) {
        w.lanstageNow = nowMs + p * PAGE_MS;
        settle(screen);
      }
      const box = boxOf();
      if (box === null) return [...out, `page ${String(p + 1)}: no box drawn`];
      out.push(...placed(box).map((x) => `page ${String(p + 1)} of ${String(pages)}: ${x}`));
      for (const row of box.querySelectorAll(`.lanstage-widget__body > .${ROW}:not(.${ROW}--more)`))
        // prettier-ignore
        if (shown(row)) seen.add(nameOf(row));
      const more = counts(box, /^\+(\d+) more$/);
      if (more.length > 1)
        out.push(`page ${String(p + 1)}: ${String(more.length)} "+N more" lines`);
      said.push(...more);
    }
    const unseen = names.filter((n) => !seen.has(n));
    const total = said.reduce((a, b) => a + b, 0);
    if (total !== unseen.length)
      out.push(`counts +${String(total)} for ${String(unseen.length)} rows no page of ${String(pages)} draws [${unseen.slice(0, 4).join(", ")}${unseen.length > 4 ? ", …" : ""}]`); // prettier-ignore
    return out;
  }

  /** The entrances and fades ended, as on a screen a moment later. */
  function settle(screen: ScreenLike): void {
    // The fits measure the boxes at rest, and a tick can start a fade of its own.
    for (let i = 0; i < 2; i++) {
      screen.tick();
      for (const a of document.getAnimations())
        if (a.playState === "running" && Number.isFinite(a.effect?.getTiming().iterations))
          a.finish();
    }
  }

  let boxOf = (): HTMLElement | null => null;

  const found: string[] = [];
  for (const c of cases) {
    w.lanstageNow = nowMs;
    const screen = new w.lanstagePlayer.Screen({
      serverNow: () => w.lanstageNow,
      reducedMotion: () => false,
    });
    document.body.replaceChildren(screen.draw(c.state));
    await document.fonts.ready;
    // The slot's fade starts once its media are ready (slots.ts, enterSlot), a task later.
    await new Promise((resolve) => setTimeout(resolve, 0));
    settle(screen);
    boxOf = () => {
      const region = document.querySelector(`.lanstage-region--${id}`);
      return (
        region?.querySelector<HTMLElement>(":scope > .lanstage-widget.lanstage-is-active") ??
        region?.querySelector<HTMLElement>(":scope > .lanstage-widget") ??
        null
      );
    };
    const box = boxOf();
    if (box === null) {
      found.push(`${c.key}: no box drawn`);
      continue;
    }
    const problems =
      kind === "paged"
        ? paged(screen, c.expect)
        : [...placed(box), ...(kind === "agenda" ? agenda(box, c.expect) : playing(box, c.expect))]; // prettier-ignore
    found.push(...problems.map((p) => `${c.key}: ${p}`));
  }
  return found;
}

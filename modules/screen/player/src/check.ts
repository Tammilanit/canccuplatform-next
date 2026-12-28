/**
 * The kiosk check page, `/screen/check` (plan #109, S14; docs/screen-kiosk.md): what the crew
 * checks on a new kiosk before the doors open. The legacy's black and silent screens came from
 * browser flags, so each row says what is wrong and what to set, in the crew's words: no path,
 * flag, file or version (#1699; the kiosk guide names the flags).
 */
import { call } from "./api.js";
import type { Answer, Fetch } from "./api.js";
import { audioSettled, audioUnlocked, beep, unlockAudio } from "./audio.js";
import { el, frameHead, setClock } from "./frames.js";
import { STATE_PATH } from "./live.js";
import { isState } from "./state.js";

/** A device whose clock is further off than this is flagged `clock_drift` (contracts/screen.md). */
export const DRIFT_MS = 2000;
export const RECHECK_MS = 5000;

export interface Row {
  name: string;
  ok: boolean;
  value: string;
}

export interface CheckInput {
  viewport: { width: number; height: number; dpr: number };
  /** The server's clock minus this device's; null when the server did not answer. */
  offsetMs: number | null;
  device: Answer;
  /** Sound before any tap (only the autoplay flag allows that), and now. */
  audio: { withoutTap: boolean; now: boolean };
  offline: { available: boolean; active: boolean };
}

function viewportRow(v: CheckInput["viewport"]): Row {
  const w = Math.round(v.width * v.dpr);
  const h = Math.round(v.height * v.dpr);
  // Screens are designed for 1920×1080 and up, either way round (plan #109, S11).
  const ok = Math.max(w, h) >= 1920 && Math.min(w, h) >= 1080;
  const shape = h > w ? "portrait" : "landscape";
  const value = `${w}×${h} ${shape} (${v.width}×${v.height} at ${v.dpr}×)`;
  return {
    name: "Screen",
    ok,
    value: ok ? value : `${value}: below 1080p, set the display to 1920×1080 or more`,
  };
}

function clockRow(offsetMs: number | null): Row {
  if (offsetMs === null) return { name: "Clock", ok: false, value: "the server did not answer" };
  const s = (offsetMs / 1000).toFixed(1);
  const ok = Math.abs(offsetMs) <= DRIFT_MS;
  const value = `${offsetMs >= 0 ? "+" : ""}${s} s against the server`;
  return {
    name: "Clock",
    ok,
    value: ok ? value : `${value}: turn on network time (NTP) on this computer`,
  };
}

function deviceRow(answer: Answer): Row {
  const body = answer.body;
  if (answer.status === 200 && isState(body)) {
    const zone = body.zone?.name;
    return zone === undefined
      ? { name: "Device", ok: false, value: `paired as ${body.device.name}, not in a zone yet` }
      : { name: "Device", ok: true, value: `paired as ${body.device.name}, zone ${zone}` };
  }
  const why: Record<string, string> = {
    "401": "not paired: open the kiosk's start address again to pair it",
    "403":
      "not at the venue: connect it to the venue's network, or ask an organiser to let screens play from anywhere",
    "409": "moved, or its event has ended: open the kiosk's start address again to follow it",
    "0": "the server did not answer",
  };
  return {
    name: "Device",
    ok: false,
    value: why[String(answer.status)] ?? `the server answered ${answer.status}`,
  };
}

/** What fixes sound that needs a tap: the browser's autoplay flag, which the kiosk guide names. */
const SOUND_FIX = "set the kiosk's browser to play sound without a tap";

function soundRow(audio: CheckInput["audio"]): Row {
  if (audio.withoutTap) return { name: "Sound", ok: true, value: "plays without a tap" };
  if (audio.now) {
    return { name: "Sound", ok: false, value: `plays until the next reload only: ${SOUND_FIX}` };
  }
  return { name: "Sound", ok: false, value: `plays only after a tap: ${SOUND_FIX}` };
}

function offlineRow(offline: CheckInput["offline"]): Row {
  if (!offline.available) {
    return { name: "Offline", ok: false, value: "off: open the screen with its https address" };
  }
  return offline.active
    ? { name: "Offline", ok: true, value: "keeps the last screen for a start without internet" }
    : { name: "Offline", ok: false, value: "starts once this kiosk has shown its screen" };
}

export function checkRows(input: CheckInput): Row[] {
  return [
    viewportRow(input.viewport),
    clockRow(input.offsetMs),
    deviceRow(input.device),
    soundRow(input.audio),
    offlineRow(input.offline),
  ];
}

/** The server's clock against this one, from the state's `time` or else the `Date` header. */
export async function measure(
  fetchFn: Fetch,
  now: () => number,
): Promise<{ answer: Answer; offsetMs: number | null }> {
  const sent = now();
  const answer = await call(fetchFn, "GET", STATE_PATH);
  const mid = (sent + now()) / 2;
  const stateMs = isState(answer.body) ? Date.parse(answer.body.time) : NaN;
  const serverMs = Number.isNaN(stateMs) ? (answer.serverMs ?? NaN) : stateMs;
  return { answer, offsetMs: Number.isNaN(serverMs) ? null : Math.round(serverMs - mid) };
}

export interface CheckEnv {
  fetch: Fetch;
  root: HTMLElement;
  viewport: () => CheckInput["viewport"];
  offline: () => CheckInput["offline"];
  now?: () => number;
}

export class CheckPage {
  /** Read before anything on the page could have been tapped. */
  private readonly withoutTap = audioSettled();
  private readonly list = el("ul", "lanstage-selfcheck");
  /** The latest check started; a tap's check may overlap the timed one, and the later wins. */
  private latest = 0;
  /** The server's clock against this one and the event's time zone, once a check has read them. */
  private offsetMs = 0;
  private timeZone: string | undefined;

  constructor(private readonly env: CheckEnv) {}

  /**
   * The header's date and clock on the server's time: this page measures how far the kiosk's own
   * clock is off, so its header must not show that clock.
   */
  private clock(): void {
    setClock(this.env.root, (this.env.now ?? Date.now)() + this.offsetMs, this.timeZone);
  }

  async start(): Promise<void> {
    const page = el("main", "lanstage-frame lanstage-frame--check");
    page.dataset.frame = "check";
    const head = frameHead({ where: "Kiosk check" });
    const body = el("section", "lanstage-frame__body");
    const button = el("button", "lanstage-selfcheck__unlock", "Tap to test the sound");
    button.type = "button";
    button.addEventListener("click", () => {
      void unlockAudio().then(() => {
        beep();
        return this.run();
      });
    });
    body.append(el("h1", "lanstage-frame__title", "Kiosk check"), this.list, button);
    const foot = el("footer", "lanstage-frame__foot", "Checks again every 5 s");
    page.append(head, body, foot);
    this.env.root.replaceChildren(page);
    this.clock();
    setInterval(() => {
      this.clock();
    }, 1000);
    await this.again();
  }

  /** Each check starts once the last has ended: on a slow uplink an older answer never lands last. */
  private async again(): Promise<void> {
    await this.run().catch(() => undefined);
    setTimeout(() => void this.again(), RECHECK_MS);
  }

  private async run(): Promise<void> {
    const mine = ++this.latest;
    const { answer, offsetMs } = await measure(this.env.fetch, this.env.now ?? Date.now);
    const withoutTap = await this.withoutTap;
    if (mine !== this.latest) return;
    if (offsetMs !== null) this.offsetMs = offsetMs;
    if (isState(answer.body)) this.timeZone = answer.body.tenant.time_zone;
    this.clock();
    const rows = checkRows({
      viewport: this.env.viewport(),
      offsetMs,
      device: answer,
      audio: { withoutTap, now: audioUnlocked() },
      offline: this.env.offline(),
    });
    this.list.replaceChildren(
      ...rows.map((r) => {
        const row = el(
          "li",
          `lanstage-selfcheck__row lanstage-selfcheck__row--${r.ok ? "ok" : "warn"}`,
        );
        row.append(
          el("span", "lanstage-selfcheck__mark", r.ok ? "✓" : "!"),
          el("span", "lanstage-selfcheck__name", r.name),
          el("span", "lanstage-selfcheck__value", r.value),
        );
        return row;
      }),
    );
  }
}

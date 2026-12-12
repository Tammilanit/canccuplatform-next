/** What the kiosk's player is given: the page's address bar, its root, its clocks (player.ts). */
import type { Fetch } from "./api.js";
import type { Saved } from "./offline.js";
import type { ScreenState } from "./state.js";

export interface Nav {
  hash(): string;
  clearHash(): void;
  origin(): string;
  go(url: string): void;
  reload(): void;
}

export interface PlayerEnv {
  fetch: Fetch;
  nav: Nav;
  /** `<body>`: frames replace its content. */
  root: HTMLElement;
  bundle: string;
  /** Whether the page is a secure context, where `Secure` cookies stick (main.ts asks the browser). */
  secure?: () => boolean;
  /** Whether the browser asks for reduced motion; the default reads `prefers-reduced-motion`. */
  reducedMotion?: () => boolean;
  now?: () => number;
  random?: () => number;
  /** The last state kept for a boot without the server (offline.ts); none on the virtual screen. */
  offline?: {
    load(): Promise<Saved | null>;
    save(state: ScreenState): void;
    clear(): void;
    seen(): void;
  };
}

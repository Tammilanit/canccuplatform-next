/** Types for studio-zones.js, which the page loads as it is; only the tests read these. */
export interface ApiAnswer {
  ok: boolean;
  status: number;
  data: { key?: string; zones?: { key: string }[] } | null;
}
export interface Helpers {
  api: (method: string, url: string, body?: unknown) => Promise<ApiAnswer>;
  failure: (r: ApiAnswer) => string;
  show: (message: string) => void;
}
export function newZone(form: unknown, studio: Helpers, go: (url: string) => void): void;

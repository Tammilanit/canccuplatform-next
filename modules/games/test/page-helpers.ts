/** The Games page as a browser sends it: a page read, a plain form and a form with a file. */
import type { LightMyRequestResponse } from "fastify";
import type { World } from "./helpers.js";

const cookieOf = (who: string | null): Record<string, string> =>
  who === null ? {} : { cookie: `canccu_session=${who}` };

/** A page read; the module's own paths start at `/` (Caddy strips `/games`). */
export const open = (
  w: World,
  who: string | null,
  url: string,
  host = "demo.test",
): Promise<LightMyRequestResponse> =>
  w.app.inject({ method: "GET", url, headers: { host, ...cookieOf(who) } });

/** A plain form post; a list value repeats its field. */
export const post = (
  w: World,
  who: string | null,
  url: string,
  fields: Record<string, string | string[]> = {},
  host = "demo.test",
): Promise<LightMyRequestResponse> => {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields))
    for (const one of Array.isArray(v) ? v : [v]) body.append(k, one);
  return w.app.inject({
    method: "POST",
    url,
    headers: {
      host,
      ...cookieOf(who),
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: body.toString(),
  });
};

/** A form with one file, as multipart. */
export const upload = (
  w: World,
  who: string,
  url: string,
  file: { name: string; type: string; data: Buffer },
): Promise<LightMyRequestResponse> => {
  const boundary = "----canccu-games-test";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="art"\r\n` +
      `Content-Type: ${file.type}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      ...cookieOf(who),
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([head, file.data, tail]),
  });
};

/** Where a form's 303 goes, with its query. */
export const location = (r: LightMyRequestResponse): string => String(r.headers.location ?? "");

/** The page's text without tags, spaces folded: what a reader sees. */
export const text = (r: LightMyRequestResponse): string =>
  r.body
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

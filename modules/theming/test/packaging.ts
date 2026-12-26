/** Package zips of the demo themes and the requests of the package tests. */
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import type { LightMyRequestResponse } from "fastify";
import { VENUE_IP } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { packageZip } from "./zips.js";

const THEMES = new URL("../../../events/demo/themes/", import.meta.url).pathname;

/** A demo theme's files by package path, so a test can change one before zipping. */
export async function demoFiles(theme: string): Promise<Record<string, Buffer>> {
  const root = join(THEMES, theme);
  const out: Record<string, Buffer> = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = join(entry.parentPath, entry.name);
    out[relative(root, full)] = await readFile(full);
  }
  return out;
}

export const demoZip = async (theme: string): Promise<Buffer> => packageZip(await demoFiles(theme));

export function putPackage(
  h: Harness,
  zip: Buffer,
  opts: { version?: number; session?: string; host?: string } = {},
): Promise<LightMyRequestResponse> {
  const query = opts.version === undefined ? "" : `?draft_version=${opts.version}`;
  return h.app.inject({
    method: "PUT",
    url: `/api/theming/draft/package${query}`,
    headers: {
      host: opts.host ?? "alpha.test",
      "x-forwarded-for": VENUE_IP,
      cookie: `lanstage_session=${opts.session ?? "admin"}`,
      "content-type": "application/zip",
    },
    payload: zip,
  });
}

/**
 * `putPackage`, then a clean fit check of the version it made (#1592): for tests that publish an
 * imported package and are not about its check. Answers the upload's response.
 */
export async function putChecked(
  h: Harness,
  zip: Buffer,
  opts: { version?: number; session?: string; host?: string } = {},
): Promise<LightMyRequestResponse> {
  const res = await putPackage(h, zip, opts);
  if (res.statusCode !== 200) return res;
  const fit = await h.app.inject({
    method: "PUT",
    url: "/api/theming/draft/fit",
    headers: {
      host: opts.host ?? "alpha.test",
      "x-forwarded-for": VENUE_IP,
      cookie: `lanstage_session=${opts.session ?? "admin"}`,
    },
    payload: { draft_version: res.json<{ draft_version: number }>().draft_version, problems: [] },
  });
  if (fit.statusCode !== 200) throw new Error(`fit check refused: ${fit.body}`);
  return res;
}

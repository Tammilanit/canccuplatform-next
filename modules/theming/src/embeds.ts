/** Embed files by owner, `draft` or `r:<revision>` (contracts/theming.md, Embeds; migrations/002). */
import type { SqlClient } from "@lanstage/kit";
import { fileName, lockFiles } from "./files.js";
import type { EmbedExt, FileStore } from "./files.js";

/** The theme schema's embed file extensions, as stored (`jpeg` is stored as `jpg`). */
export const EMBED_EXTS: Record<string, EmbedExt> = {
  html: "html",
  js: "js",
  css: "css",
  json: "json",
  png: "png",
  jpg: "jpg",
  jpeg: "jpg",
  webp: "webp",
  svg: "svg",
  woff2: "woff2",
};

/**
 * Store one embed for `owner`: `files` maps package paths (`embeds/<name>/…`, the entry included)
 * to bytes already through the upload checks. Publish (#241) and package uploads (#244) call it;
 * a call that breaks the package rules is their bug, so it throws rather than reporting a problem.
 */
export async function putEmbed(
  client: SqlClient,
  store: FileStore,
  owner: string,
  name: string,
  entry: string,
  files: ReadonlyMap<string, Buffer>,
): Promise<void> {
  const folder = `embeds/${name}/`;
  if (!files.has(entry))
    throw new Error(`embed ${name}: the entry ${entry} is not among its files`);
  for (const [path, bytes] of files) {
    if (!path.startsWith(folder)) throw new Error(`embed ${name}: ${path} is outside ${folder}`);
    const ext = EMBED_EXTS[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
    if (ext === undefined) throw new Error(`embed ${name}: ${path} is no embed file type`);
    // The sandbox serves HTML only as the entry, and the entry only to a frame: one HTML per embed.
    if ((path === entry) !== (ext === "html")) {
      throw new Error(`embed ${name}: only the entry may be HTML, and it must be (${path})`);
    }
    // Held to the commit, so the sweep (upkeep.ts) never takes the file for an orphan meanwhile.
    await lockFiles(client, [fileName(bytes, ext)]);
    const file = await store.write(bytes, ext);
    await client.query(
      `INSERT INTO theming_embed_files (owner, embed, path, file, bytes, entry)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [owner, name, path.slice(folder.length), file, bytes.length, path === entry],
    );
  }
}

/**
 * What `owner`'s embed files are, as publish and a package upload compare them: `embed/path=file`,
 * sorted by code unit in JS, so a list built from a package compares equal (no SQL collation).
 */
export async function embedHoldings(client: SqlClient, owner: string): Promise<string[]> {
  const { rows } = await client.query(
    `SELECT embed || '/' || path || '=' || file AS e FROM theming_embed_files WHERE owner = $1`,
    [owner],
  );
  return (rows as { e: string }[]).map((r) => r.e).sort();
}

export interface EmbedRef {
  name: string;
  frame_url: string;
}

/** The embeds `owner` holds, by name, each with its entry's address under `base`. */
export async function listEmbeds(
  client: SqlClient,
  owner: string,
  base: string,
): Promise<EmbedRef[]> {
  const { rows } = await client.query(
    `SELECT embed, path FROM theming_embed_files WHERE owner = $1 AND entry ORDER BY embed`,
    [owner],
  );
  return (rows as { embed: string; path: string }[]).map((r) => ({
    name: r.embed,
    frame_url: `${base}${r.embed}/${r.path}`,
  }));
}

export interface EmbedFile {
  file: string;
  entry: boolean;
}

export async function findEmbedFile(
  client: SqlClient,
  owner: string,
  embed: string,
  path: string,
): Promise<EmbedFile | undefined> {
  const { rows } = await client.query(
    `SELECT file, entry FROM theming_embed_files WHERE owner = $1 AND embed = $2 AND path = $3`,
    [owner, embed, path],
  );
  return rows[0] as EmbedFile | undefined;
}

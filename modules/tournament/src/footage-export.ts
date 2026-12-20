/**
 * One export per event for the LAN video (D22, mockup 25 panel 7): every file, shown or not and a
 * rejected one too, and `links.csv` listing every item with its session, game, who and time. A tar
 * stream, written as it is read: the footage may be gigabytes, so nothing is held in memory.
 */
import { Readable } from "node:stream";
import type { SqlClient } from "@lanstage/kit";
import type { EventFiles } from "@lanstage/kit";
import { SELECT } from "./footage.js";
import type { Row } from "./footage.js";
import { relative } from "./footage-files.js";

const BLOCK = 512;

/** A ustar header for one regular file. */
function header(name: string, size: number, mtime: Date): Buffer {
  const h = Buffer.alloc(BLOCK);
  const put = (at: number, len: number, value: string) => {
    h.write(value.slice(0, len), at, len, "utf8");
  };
  const octal = (at: number, len: number, n: number) => {
    put(at, len, `${n.toString(8).padStart(len - 1, "0")}\0`);
  };
  put(0, 100, name);
  octal(100, 8, 0o644);
  octal(108, 8, 0);
  octal(116, 8, 0);
  octal(124, 12, size);
  octal(136, 12, Math.floor(mtime.getTime() / 1000));
  h.fill(" ", 148, 156);
  put(156, 1, "0");
  put(257, 6, "ustar\0");
  put(263, 2, "00");
  let sum = 0;
  for (const b of h) sum += b;
  put(148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
  return h;
}

const padding = (size: number) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

/** A CSV cell: quoted when needed, and never read as a formula by a spreadsheet. */
function cell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function linksCsv(rows: Row[]): string {
  const lines = [["session", "game", "who", "tagged", "time", "state", "file", "link", "copy"]];
  for (const r of rows)
    lines.push([
      r.session_name ?? "",
      r.game_name ?? "",
      r.name,
      r.tagged.map((t) => t.name).join("; "),
      r.created_at.toISOString(),
      r.state,
      r.file ?? "",
      r.link ?? "",
      // A link sent with its file needs no copy (`none`): only `failed` asked for the file.
      r.link === null
        ? ""
        : r.copy === "saved"
          ? "copy saved"
          : r.copy === "failed"
            ? "file asked"
            : "",
    ]);
  return `${lines.map((l) => l.map(cell).join(",")).join("\n")}\n`;
}

export async function exportRows(c: SqlClient): Promise<Row[]> {
  const { rows } = await c.query(`${SELECT} ORDER BY f.created_at, f.id`);
  return rows as unknown as Row[];
}

/** The tar: `footage/links.csv`, then each item's file and a converted clip's original. */
export function exportStream(files: EventFiles, rows: Row[], now: Date): Readable {
  async function* parts() {
    const csv = Buffer.from(linksCsv(rows));
    yield header("footage/links.csv", csv.length, now);
    yield csv;
    yield padding(csv.length);
    for (const r of rows) {
      for (const [file, dir] of [
        [r.file, "footage/"],
        [r.original_file, "footage/originals/"],
      ] as const) {
        if (file === null) continue;
        const opened = await files.open(relative(file));
        // A file lost from the storage is left out; its row stays in the list.
        if (opened === null) continue;
        yield header(`${dir}${file}`, opened.size, r.created_at);
        let sent = 0;
        for await (const chunk of opened.stream) {
          const b = chunk as Buffer;
          const room = opened.size - sent;
          if (room <= 0) break;
          const piece = b.length > room ? b.subarray(0, room) : b;
          sent += piece.length;
          yield piece;
        }
        // A file shorter than it said is filled up, so the archive stays readable.
        if (sent < opened.size) yield Buffer.alloc(opened.size - sent);
        yield padding(opened.size);
      }
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  return Readable.from(parts());
}

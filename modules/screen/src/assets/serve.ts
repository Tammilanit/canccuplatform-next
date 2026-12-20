/**
 * `GET /api/screen/files/{file}` (contracts/screen.md, Content and scheduling): for the event's
 * devices and for sessions with `screen.content.read`. The name must resolve to a file row of
 * the current tenant, and the path is built from that row, never joined from the request.
 * Byte ranges are served, so a screen can resume a video at its bookmark. A file that moved to the
 * event's own bucket (contracts/tenants.md, Event storage) is streamed through here whole: the
 * bucket is never shown to a screen, and a range then starts the file again.
 */
import { open } from "node:fs/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { errorBody } from "@lanstage/kit";
import type { EventFiles, RightsChecker } from "@lanstage/kit";
import type { Db } from "../db.js";
import { requireDevice } from "../device-access.js";
import { DEVICE_COOKIE, cookie, needs, notFound } from "../http.js";
import { filePath } from "./files.js";

const FILE_NAME = /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/;

/**
 * The one range a screen asks for (`bytes=a-b`, `bytes=a-`, `bytes=-n`): null serves the whole
 * file, as RFC 9110 has a server ignore a range it cannot parse or whose end comes before its
 * start; "unsatisfiable" is a range that starts past the end (or `bytes=-0`), answered 416.
 */
export function parseRange(
  header: string | undefined,
  size: number,
): [number, number] | null | "unsatisfiable" {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (match[1] === "" && match[2] === "")) return null;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    return suffix === 0 ? "unsatisfiable" : [Math.max(0, size - suffix), size - 1];
  }
  const start = Number(match[1]);
  if (match[2] !== "" && Number(match[2]) < start) return null;
  if (start >= size) return "unsatisfiable";
  return [start, match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1)];
}

/**
 * The event's devices, or sessions with `right` (`screen.content.read` by default): who may read
 * stored files and slides, and (with `screen.devices.read`) the stage's art.
 */
export function contentAccess(
  app: FastifyInstance,
  deps: { db: Db; rights: RightsChecker },
  right = "screen.content.read",
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  const device = requireDevice(deps.db);
  const session = needs(deps.rights, right);
  // A device cookie means a screen: it passes the device check or nothing, never a session's.
  return async (request, reply) => {
    if (cookie(request, DEVICE_COOKIE) !== undefined) {
      await device.call(app, request, reply);
      return;
    }
    for (const step of session) await step.call(app, request, reply);
  };
}

export function fileRoutes(
  app: FastifyInstance,
  deps: { db: Db; rights: RightsChecker; filesRoot: string; files: EventFiles },
): void {
  const access = contentAccess(app, deps);

  app.get("/api/screen/files/:file", { preHandler: access }, async (request, reply) => {
    const { file } = request.params as { file: string };
    if (!FILE_NAME.test(file)) throw notFound();
    const row = await deps.db.tenant(async (c) => {
      const { rows } = await c.query("SELECT name, mime_type FROM screen_files WHERE name = $1", [
        file,
      ]);
      return rows[0] as { name: string; mime_type: string } | undefined;
    });
    if (row === undefined) throw notFound();
    // An open handle keeps reading if the mover deletes the file meanwhile (unlink semantics).
    const handle = await open(filePath(deps.filesRoot, row.name), "r").catch(() => null);
    void reply
      .header("content-type", row.mime_type)
      .header("cache-control", "private, max-age=31536000, immutable")
      .header("x-content-type-options", "nosniff");
    if (handle === null) {
      const moved = await deps.files.open(`files/${row.name}`);
      if (moved === null) throw notFound();
      if (moved.size >= 0) void reply.header("content-length", moved.size);
      return reply.send(moved.stream);
    }
    const { size } = await handle.stat();
    const range = parseRange(request.headers.range, size);
    void reply.header("accept-ranges", "bytes");
    if (range === "unsatisfiable") {
      await handle.close();
      return reply
        .status(416)
        .header("content-range", `bytes */${size}`)
        .type("application/json")
        .send(errorBody("invalid_request", "The range is outside the file."));
    }
    if (range === null) {
      return reply.header("content-length", size).send(handle.createReadStream());
    }
    const [start, end] = range;
    return reply
      .status(206)
      .header("content-range", `bytes ${start}-${end}/${size}`)
      .header("content-length", end - start + 1)
      .send(handle.createReadStream({ start, end }));
  });
}

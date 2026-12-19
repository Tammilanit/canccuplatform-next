// The tournament screenshots' calls through Caddy (scripts/demo-screenshots-tournament.mjs): the
// API as the CI session or a player, a page's HTML, a picture body and a Share a moment form.
import { randomBytes } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { request } from "node:http";
import { DEMO_HOST, SCREEN, SESSION } from "../modules/screen/test/stack/client.mjs";

/** A call through Caddy as the CI session (or `cookie`), each write with a fresh key. */
export function api(method, path, body, cookie = SESSION) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        ...SCREEN,
        method,
        path,
        timeout: 10_000,
        headers: {
          host: DEMO_HOST,
          cookie,
          ...(method === "GET" ? {} : { "idempotency-key": randomBytes(12).toString("base64url") }),
          ...(payload === undefined ? {} : { "content-type": "application/json" }),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`${method} ${path} timed out`)));
    req.on("error", reject);
    req.end(payload);
  });
}

/** A portrait PNG (3:4) of soft stripes, standing in for a crew member's photo of a person. */
export function portraitPng(w = 120, h = 160) {
  const row = (y) => Buffer.from([0, ...Array.from({ length: w }, (_, x) => [40 + ((x + y) % 60), 90 + (y % 80), 160 - (x % 50)]).flat()]);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => row(y)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** A picture body, as the crew page sends it: the champion's photo, a score screen. */
export function putPhoto(tournament, slot, png, o = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        ...SCREEN,
        method: o.method ?? "PUT",
        path: o.path ?? `/api/tournament/tournaments/${tournament}/photos/${slot}`,
        timeout: 10_000,
        headers: { host: DEMO_HOST, cookie: o.cookie ?? SESSION, "content-type": "image/png", "idempotency-key": randomBytes(12).toString("base64url") },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    req.on("error", reject);
    req.end(png);
  });
}

/** A page's HTML as `cookie` sees it. */
export function page(path, cookie) {
  return new Promise((resolve, reject) => {
    const req = request({ ...SCREEN, method: "GET", path, timeout: 10_000, headers: { host: DEMO_HOST, cookie } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve(text));
    });
    req.on("error", reject);
    req.end();
  });
}

/** A Share a moment form, as the hub's page sends it: `fields` and one file. */
export function share(cookie, fields, file) {
  const boundary = `lanstage${randomBytes(8).toString("hex")}`;
  const part = (head, body) => Buffer.concat([Buffer.from(`--${boundary}\r\n${head}\r\n\r\n`), body, Buffer.from("\r\n")]);
  const body = Buffer.concat([
    ...fields.map(([name, value]) => part(`Content-Disposition: form-data; name="${name}"`, Buffer.from(value))),
    part(`Content-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}`, file.bytes),
    Buffer.from(`--${boundary}--\r\n`),
  ]);
  return new Promise((resolve, reject) => {
    const headers = { host: DEMO_HOST, cookie, "content-type": `multipart/form-data; boundary=${boundary}`, "idempotency-key": randomBytes(12).toString("base64url") };
    const req = request({ ...SCREEN, method: "POST", path: "/api/tournament/footage", timeout: 10_000, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

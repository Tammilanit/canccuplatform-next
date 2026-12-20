/** What the footage tests share: multipart bodies, clip bytes and a session with players. */
import { createSession, signUp } from "./helpers.js";
import type { SessionJson, World } from "./helpers.js";

/** An MP4's first box as a phone writes it: enough for the type check. */
export const mp4 = (marker = "H264"): Buffer =>
  Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.from(marker)]);

export interface Part {
  name: string;
  value: string | Buffer;
  filename?: string;
  type?: string;
}

/** A multipart/form-data body, as a browser or the bot sends one. */
export function multipart(parts: Part[]): { payload: Buffer; type: string } {
  const boundary = "----lanstage-test-boundary";
  const chunks: Buffer[] = [];
  for (const p of parts) {
    const file = p.filename === undefined ? "" : `; filename="${p.filename}"`;
    const type =
      p.filename === undefined ? "" : `\r\nContent-Type: ${p.type ?? "application/octet-stream"}`;
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"${file}${type}\r\n\r\n`,
      ),
      Buffer.isBuffer(p.value) ? p.value : Buffer.from(p.value),
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
}

/** A footage upload as `who` on the event's hostname. */
export async function share(
  w: World,
  who: string,
  parts: Part[],
  o: { url?: string; key?: string; host?: string } = {},
) {
  const body = multipart(parts);
  return w.app.inject({
    method: "POST",
    url: o.url ?? "/api/tournament/footage",
    headers: {
      host: o.host ?? "demo.test",
      cookie: `lanstage_session=${who}`,
      "content-type": body.type,
      "idempotency-key": o.key ?? `f-${String(Math.random()).slice(2)}`,
    },
    payload: body.payload,
  });
}

export const fileOf = (name: string, value: Buffer, type: string): Part => ({
  name: "file",
  value,
  filename: name,
  type,
});

/** A session with three players signed up, started ten minutes ago. */
export async function startedSession(w: World): Promise<SessionJson> {
  const s = await createSession(w, { label: "Heat" });
  await signUp(w, s.id, "p1", "p2", "p3");
  return s;
}

export interface FootageJson {
  id: string;
  session: { id: string; name: string } | null;
  kind: string;
  source: string;
  state: string;
  reason: string | null;
  link: string | null;
  copy: string;
  url: string | null;
  type: string | null;
  bytes: number;
  codec: string;
  sound: boolean;
  pinned: boolean;
  sender: { user_id: string | null; name: string };
  tagged: { user_id: string; name: string }[];
  created_at: string;
  decided_at: string | null;
}

// A bot answer the demo stack's bot cannot give (it is bound to no guild), put on the event's bus
// as the bot would send it (packages/kit-ts/src/bus.ts: field `event`, the envelope as JSON), for
// the shots of what the crew sees after it (#1118). Valkey is reached by its Compose name from
// Caddy's network namespace, where the shots run; plain RESP, as the image has no Valkey client.
import { randomUUID } from "node:crypto";
import { connect } from "node:net";

const VALKEY = { host: process.env.LANSTAGE_DEMO_VALKEY ?? "valkey", port: 6379 };

const encode = (args) =>
  `*${args.length}\r\n${args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join("")}`;

/** One reply from `buf` at `at`: [value, next offset], or null while it is not all there. */
function parse(buf, at = 0) {
  const end = buf.indexOf("\r\n", at);
  if (end < 0) return null;
  const head = buf.toString("utf8", at, end);
  const rest = end + 2;
  if (head[0] === "+" || head[0] === ":") return [head.slice(1), rest];
  if (head[0] === "-") throw new Error(`valkey: ${head.slice(1)}`);
  const n = Number(head.slice(1));
  if (head[0] === "$") {
    if (n < 0) return [null, rest];
    return buf.length < rest + n + 2 ? null : [buf.toString("utf8", rest, rest + n), rest + n + 2];
  }
  const items = [];
  let next = rest;
  for (let i = 0; i < n; i++) {
    const got = parse(buf, next);
    if (got === null) return null;
    items.push(got[0]);
    next = got[1];
  }
  return [items, next];
}

function command(...args) {
  return new Promise((resolve, reject) => {
    const socket = connect(VALKEY, () => socket.write(encode(args)));
    let buf = Buffer.alloc(0);
    socket.setTimeout(10_000, () => socket.destroy(new Error(`valkey: ${args[0]} timed out`)));
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        const got = parse(buf);
        if (got === null) return;
        socket.end();
        resolve(got[0]);
      } catch (err) {
        socket.destroy();
        reject(err);
      }
    });
    socket.on("error", reject);
  });
}

/** The event's tenant id: the one tenant whose matches stream the seed's runs wrote. */
async function tenantOf() {
  const found = new Set();
  let cursor = "0";
  do {
    const [next, keys] = await command("SCAN", cursor, "MATCH", "t:*:events:matches", "COUNT", "1000");
    for (const key of keys) found.add(key.split(":")[1]);
    cursor = next;
  } while (cursor !== "0");
  if (found.size !== 1) throw new Error(`the demo stack has ${found.size} matches tenant streams, not one`);
  return [...found][0];
}

/**
 * A `bot.*` event of the event's tenant, as the bot module sends it. A shard with no tournament
 * run (no matches stream to find the tenant by) names its tenant: the demo event's is `demo`.
 */
export async function sendAsBot(type, data, tenantId) {
  const tenant = tenantId ?? (await tenantOf());
  const event = { id: randomUUID(), type, version: 1, time: new Date().toISOString(), source: "bot", tenant, data };
  await command("XADD", `t:${tenant}:events:bot`, "*", "event", JSON.stringify(event));
}

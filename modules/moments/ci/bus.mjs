// A domain event straight onto a module's tenant stream in Valkey, as that module sends it (the
// kit's bus: one `event` field), for the Moments checks scripts/demo-stack-test runs in the screen
// container, where Valkey is `valkey:6379`. In RESP, so the checks need no client library.
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { connect } from "node:net";

// `at` is for the tests: the checks always reach the stack's Valkey.
export function xadd(
  tenant,
  module,
  type,
  data,
  at = { host: "valkey", port: 6379, timeoutMs: 5000 },
) {
  const e = {
    id: randomUUID(),
    type,
    version: 1,
    time: new Date().toISOString(),
    source: module,
    tenant,
    data,
  };
  const args = ["XADD", `t:${tenant}:events:${module}`, "*", "event", JSON.stringify(e)];
  const cmd = `*${args.length}\r\n${args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join("")}`;
  return new Promise((resolve, reject) => {
    let replied = false;
    const s = connect(at.port, at.host, () => s.write(cmd));
    // A Valkey that takes the connection and never answers fails the check, not the CI job's
    // timeout: neither `data` nor `error` would ever fire.
    s.setTimeout(at.timeoutMs, () => s.destroy(new Error("XADD timed out")));
    s.once("data", (d) => {
      replied = true;
      s.end();
      if (d.toString().startsWith("-")) reject(new Error(`XADD: ${d}`));
      else resolve();
    });
    s.on("error", reject);
    s.on("close", () => {
      if (!replied) reject(new Error("XADD: the connection closed without a reply"));
    });
  });
}

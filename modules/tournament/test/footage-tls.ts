// A throwaway self-signed certificate for a local HTTPS server in tests; it protects nothing.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "lanstage-tls-"));
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-keyout",
    join(dir, "k.pem"),
    "-out",
    join(dir, "c.pem"),
  ],
  { stdio: "ignore" },
);
export const tls = {
  key: readFileSync(join(dir, "k.pem")),
  cert: readFileSync(join(dir, "c.pem")),
};

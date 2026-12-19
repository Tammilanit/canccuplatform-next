/**
 * The outbound address guard, the TypeScript side of tenants' `storage_guard.py`
 * (contracts/tenants.md, Event storage). A module that fetches an address an organiser typed
 * would otherwise be a way into the Docker network (SSRF): `tenants:8080`, Postgres, the cloud
 * metadata address, a Tailscale peer. So the target must be https on 443 and every address its
 * name resolves to public, checked at every request, and the request goes to the very address
 * that was checked (a name that turns to `10.0.0.5` later, DNS rebinding, is refused then).
 *
 * A name on the event's LAN (RFC 1918, CGNAT and Tailscale, link-local, ULA) is told apart, so a
 * caller can say so; it is fetched only when a superadmin approved that exact hostname for the
 * event (contracts/tenants.md, Approved LAN hostnames). Link-local is never fetched: it holds the
 * cloud metadata address.
 */
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

/** A host name's addresses; [] when it has none. */
export type Resolve = (host: string) => Promise<string[]>;

export const resolveHost: Resolve = async (host) => {
  try {
    return [...new Set((await lookup(host, { all: true })).map((a) => a.address))];
  } catch {
    return [];
  }
};

const list = (v4: string[], v6: string[]): BlockList => {
  const out = new BlockList();
  for (const c of v4) {
    const [a = "", bits = "32"] = c.split("/");
    out.addSubnet(a, Number(bits), "ipv4");
  }
  for (const c of v6) {
    const [a = "", bits = "128"] = c.split("/");
    out.addSubnet(a, Number(bits), "ipv6");
  }
  return out;
};

/** The event's LAN that an approval may open: RFC 1918, CGNAT (Tailscale's IPv4 too), ULA. */
const LAN = list(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"], ["fc00::/7"]);
/** On the LAN too, but never fetched: the cloud metadata address lives here. */
const LINK_LOCAL = list(["169.254.0.0/16"], ["fe80::/10"]);
/** Neither public nor the LAN: never fetched (is_global's exceptions in tenants' guard). */
const NEVER = list(
  [
    "0.0.0.0/8",
    "127.0.0.0/8",
    "192.0.0.0/24",
    "192.0.2.0/24",
    "198.18.0.0/15",
    "198.51.100.0/24",
    "203.0.113.0/24",
    "224.0.0.0/4",
    "240.0.0.0/4",
  ],
  ["::/127", "64:ff9b::/96", "100::/64", "2001::/23", "2001:db8::/32", "ff00::/8"],
);

/** The address as checked: IPv4-mapped IPv6 counts as IPv4, a zone is dropped. */
function plain(ip: string): { ip: string; type: "ipv4" | "ipv6" } | null {
  const bare = ip.split("%", 1)[0] ?? "";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare)?.[1];
  const addr = mapped ?? bare;
  const family = isIP(addr);
  if (family === 0) return null;
  return { ip: addr, type: family === 4 ? "ipv4" : "ipv6" };
}

const inList = (l: BlockList, ip: string): boolean => {
  const p = plain(ip);
  return p !== null && l.check(p.ip, p.type);
};

export const isLanAddress = (ip: string): boolean => inList(LAN, ip) || inList(LINK_LOCAL, ip);

export function isPublicAddress(ip: string): boolean {
  const p = plain(ip);
  if (p === null) return false;
  return !isLanAddress(p.ip) && !inList(NEVER, p.ip);
}

export type OutboundCheck =
  | { ok: true; address: string; lan: boolean }
  | { ok: false; reason: "blocked" | "lan" | "unreachable" };

export interface OutboundOptions {
  resolve?: Resolve;
  /** The platform's own hostnames: never a target. */
  refusedHosts?: Iterable<string>;
  /** The one LAN hostname a superadmin approved for the event, if any. */
  approvedLanHost?: string | null;
}

const hostOf = (h: string): string =>
  h
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");

/** Whether `url` may be asked, and at which address; `lan` names a private address. */
export async function checkOutbound(url: URL, o: OutboundOptions = {}): Promise<OutboundCheck> {
  const host = hostOf(url.hostname);
  const approved = o.approvedLanHost != null && hostOf(o.approvedLanHost) === host;
  const httpsOk = url.protocol === "https:" && (url.port === "" || url.port === "443");
  // An approved LAN wiki may be plain http on its default port: venue servers often are.
  const httpOk = approved && url.protocol === "http:" && url.port === "";
  const refused = new Set([...(o.refusedHosts ?? [])].map(hostOf));
  if (
    !(httpsOk || httpOk) ||
    url.username !== "" ||
    url.password !== "" ||
    host === "" ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    refused.has(host)
  ) {
    return { ok: false, reason: "blocked" };
  }
  const addresses = isIP(host) !== 0 ? [host] : await (o.resolve ?? resolveHost)(host);
  if (addresses.length === 0) return { ok: false, reason: "unreachable" };
  if (addresses.some((a) => !isPublicAddress(a) && !isLanAddress(a))) {
    return { ok: false, reason: "blocked" };
  }
  const first = addresses[0] as string;
  if (addresses.every(isPublicAddress)) {
    return httpOk ? { ok: false, reason: "blocked" } : { ok: true, address: first, lan: false };
  }
  // One private answer among public ones is the LAN: the next lookup may pick it.
  if (!approved || addresses.some((a) => inList(LINK_LOCAL, a)))
    return { ok: false, reason: "lan" };
  return { ok: true, address: addresses.find((a) => !isPublicAddress(a)) as string, lan: true };
}

/**
 * A plain GET of `url` at the checked `address`: no credentials, no redirect followed, the body
 * never read (the status code only); null on a timeout, a refused connection or no route.
 */
export function httpStatus(
  url: URL,
  address: string,
  o: { timeoutMs: number },
): Promise<number | null> {
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      req.destroy();
      resolve(v);
    };
    const req = send(
      url,
      {
        method: "GET",
        headers: { "user-agent": "lanstage-link-check", accept: "text/html" },
        // The connection goes to the address the guard checked, never to a second lookup.
        lookup: (_host, opts, cb) => {
          const family = isIP(address);
          if ((opts as { all?: boolean }).all) cb(null, [{ address, family }]);
          else (cb as (e: null, a: string, f: number) => void)(null, address, family);
        },
        servername: isIP(url.hostname) === 0 ? url.hostname : undefined,
        agent: false,
      },
      (res) => {
        finish(res.statusCode ?? null);
      },
    );
    const timer = setTimeout(() => {
      finish(null);
    }, o.timeoutMs);
    req.on("error", () => {
      finish(null);
    });
    req.end();
  });
}

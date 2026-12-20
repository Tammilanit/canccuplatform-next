/**
 * Links to footage (D22): accepted only from the hosts the event allows, and copied when the host
 * hands out the file itself. Why a host list: the platform fetches only from places the event
 * trusts, never an address someone typed. The fetch also refuses any host that resolves to a
 * private, loopback or link-local address and checks every redirect again, so a host the crew adds
 * cannot point the module into the stack's own network.
 */
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { lookup as dnsLookup } from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import type { LookupFunction } from "node:net";
import { KitError } from "@lanstage/kit";

/** The mockup's list: YouTube, Twitch clips, Medal and Steam's pages and content links. */
export const DEFAULT_HOSTS = [
  "youtube.com",
  "youtu.be",
  "clips.twitch.tv",
  "medal.tv",
  "steamcommunity.com",
  "cdn.steamusercontent.com",
];

/** A copy is given up after this long: the sender is asked for the file instead. */
const COPY_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;

export type LinkCopy = { type: string; bytes: number } | { failed: string };
/** Fetches `url` into the file `to`, within `maxBytes`; never throws. */
export type FetchLink = (
  url: string,
  o: { maxBytes: number; hosts: readonly string[]; to: string },
) => Promise<LinkCopy>;

const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * A host for the list, lower case: a public name with a dot. An address, `localhost` or a
 * one-word name (the stack's services are called so) is refused.
 */
export function hostOf(value: unknown): string {
  const host =
    typeof value === "string"
      ? value
          .trim()
          .toLowerCase()
          .replace(/^www\./, "")
      : "";
  if (!HOST.test(host) || host.endsWith(".localhost") || host.endsWith(".internal"))
    throw new KitError(`hosts: "${String(value)}" is not a public host name.`, {
      status: 400,
      code: "invalid_request",
    });
  return host;
}

/** The host itself or one under it (`www.youtube.com`, `m.youtube.com`). */
export const allowedHost = (host: string, hosts: readonly string[]): boolean =>
  hosts.some((h) => host === h || host.endsWith(`.${h}`));

/** The link as kept, or 400 `link_not_allowed` naming why (D22: a clear message). */
export function checkLink(value: string, hosts: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw notAllowed("That is not a link.");
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "")
    throw notAllowed("Only https links are taken.");
  if (!allowedHost(url.hostname.toLowerCase(), hosts))
    throw notAllowed(
      `Links from ${url.hostname} are not taken here. Send a YouTube, Twitch, Medal or Steam link, or the file.`,
    );
  return url;
}

const notAllowed = (message: string) =>
  new KitError(message, { status: 400, code: "link_not_allowed" });

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
  ["::ffff:0:0", 96],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv6");

/** Whether a resolved address is one the platform's own network could answer on. */
export function privateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  return PRIVATE.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * DNS as usual, but an answer in a private range fails the connection. Node's happy-eyeballs
 * connect asks for `all: true` and wants an array back; a single-address caller wants a string.
 */
export const lookupWith = (isPrivate: (address: string) => boolean): LookupFunction =>
  ((
    host: string,
    options: { all?: boolean },
    done: (err: Error | null, address?: unknown, family?: number) => void,
  ) => {
    dnsLookup(host, { ...options, all: true }, (err, found) => {
      if (err !== null) {
        done(err);
        return;
      }
      const list = found as { address: string; family: number }[];
      if (list.length === 0 || list.some((a) => isPrivate(a.address))) {
        done(new Error("private address"));
        return;
      }
      if (options.all === true) done(null, list);
      else done(null, list[0]?.address, list[0]?.family);
    });
  }) as unknown as LookupFunction;

const publicOnly = lookupWith(privateAddress);

/** The real fetch: https only, the host list and the address check on every hop. */
export const fetchLink: FetchLink = async (start, o) => {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      parsed = checkLink(url, o.hosts);
    } catch {
      return { failed: "host_not_allowed" };
    }
    const answer = await get(parsed, o);
    if ("redirect" in answer) {
      url = new URL(answer.redirect, parsed).toString();
      continue;
    }
    return answer;
  }
  return { failed: "too_many_redirects" };
};

function get(
  url: URL,
  o: { maxBytes: number; to: string },
): Promise<LinkCopy | { redirect: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: LinkCopy | { redirect: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if ("failed" in v) void rm(o.to, { force: true });
      resolve(v);
    };
    const request = https.get(url, { lookup: publicOnly, headers: { accept: "image/*,video/*" } });
    const timer = setTimeout(() => {
      request.destroy();
      finish({ failed: "timeout" });
    }, COPY_TIMEOUT_MS);
    request.on("error", () => {
      finish({ failed: "unreachable" });
    });
    request.on("response", (response) => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && typeof location === "string") {
        response.resume();
        finish({ redirect: location });
        return;
      }
      const type =
        (response.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      // A page (YouTube, Twitch, Medal) is no copy: only a host that hands out the file is copied.
      if (status !== 200 || !(type.startsWith("image/") || type.startsWith("video/"))) {
        response.resume();
        finish({ failed: status === 200 ? "not_a_file" : `http_${String(status)}` });
        return;
      }
      if (Number(response.headers["content-length"] ?? 0) > o.maxBytes) {
        response.destroy();
        finish({ failed: "too_large" });
        return;
      }
      const out = createWriteStream(o.to);
      let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > o.maxBytes) {
          response.destroy();
          out.destroy();
          finish({ failed: "too_large" });
        }
      });
      response.pipe(out);
      out.on("finish", () => {
        finish({ type, bytes });
      });
      out.on("error", () => {
        finish({ failed: "write_failed" });
      });
      response.on("error", () => {
        finish({ failed: "unreachable" });
      });
    });
  });
}

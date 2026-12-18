import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkOutbound, httpStatus, isLanAddress, isPublicAddress } from "../src/outbound.js";

const at =
  (...addresses: string[]) =>
  () =>
    Promise.resolve(addresses);

describe("the outbound address guard", () => {
  it.each([
    ["127.0.0.1"],
    ["::1"],
    ["10.1.2.3"],
    ["172.16.0.1"],
    ["192.168.1.1"],
    ["169.254.169.254"],
    ["fe80::1"],
    ["100.64.0.1"],
    ["100.101.102.103"],
    ["fd7a:115c:a1e0::1"],
    ["fc00::1"],
    ["224.0.0.1"],
    ["ff02::1"],
    ["0.0.0.0"],
    ["::"],
    ["::ffff:10.0.0.1"],
    ["240.0.0.1"],
    ["not an address"],
  ])("refuses %s as public", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it("takes public addresses", () => {
    expect(isPublicAddress("93.184.215.14")).toBe(true);
    expect(isPublicAddress("2606:4700::6810:84e5")).toBe(true);
    expect(isPublicAddress("::ffff:93.184.215.14")).toBe(true);
  });

  it("names the event's LAN: RFC 1918, CGNAT, Tailscale, link-local, ULA", () => {
    for (const ip of ["10.0.0.5", "172.20.1.1", "192.168.0.9", "100.64.1.1", "169.254.1.1"]) {
      expect(isLanAddress(ip)).toBe(true);
    }
    for (const ip of ["fe80::2", "fd00::5", "fd7a:115c:a1e0::9"])
      expect(isLanAddress(ip)).toBe(true);
    for (const ip of ["127.0.0.1", "224.0.0.1", "93.184.215.14", "::1"]) {
      expect(isLanAddress(ip)).toBe(false);
    }
  });

  const check = (url: string, resolve: () => Promise<string[]>, o = {}) =>
    checkOutbound(new URL(url), { resolve, refusedHosts: ["signin.example.org"], ...o });

  it("lets https on 443 to a public name through, to the address it checked", async () => {
    expect(await check("https://wiki.example.org/wiki/Main", at("93.184.215.14"))).toEqual({
      ok: true,
      address: "93.184.215.14",
      lan: false,
    });
  });

  it("refuses http, other ports, credentials, the platform's own names and localhost", async () => {
    const pub = at("93.184.215.14");
    for (const url of [
      "http://wiki.example.org/",
      "https://wiki.example.org:8443/",
      "https://user:pw@wiki.example.org/",
      "https://signin.example.org/",
      "https://SIGNIN.example.org./",
      "https://localhost/",
      "https://app.localhost/",
    ]) {
      expect(await check(url, pub)).toEqual({ ok: false, reason: "blocked" });
    }
  });

  it("refuses loopback, multicast and the unspecified address whatever is approved", async () => {
    for (const ip of ["127.0.0.1", "::1", "224.0.0.1", "0.0.0.0"]) {
      expect(
        await check("https://wiki.example.org/", at(ip), { approvedLanHost: "wiki.example.org" }),
      ).toEqual({ ok: false, reason: "blocked" });
    }
  });

  it("a private address is the event's LAN: never fetched unless that exact name is approved", async () => {
    const lan = at("10.0.0.5");
    expect(await check("https://wiki.example.org/", lan)).toEqual({ ok: false, reason: "lan" });
    expect(
      await check("https://wiki.example.org/", lan, { approvedLanHost: "other.example.org" }),
    ).toEqual({ ok: false, reason: "lan" });
    expect(
      await check("https://wiki.example.org/", lan, { approvedLanHost: "wiki.example.org" }),
    ).toEqual({ ok: true, address: "10.0.0.5", lan: true });
    // An approved LAN wiki may be plain http.
    expect(
      await check("http://wiki.example.org/", lan, { approvedLanHost: "wiki.example.org" }),
    ).toEqual({ ok: true, address: "10.0.0.5", lan: true });
  });

  it("one private answer among public ones is the LAN; link-local is never fetched", async () => {
    expect(await check("https://wiki.example.org/", at("93.184.215.14", "192.168.1.4"))).toEqual({
      ok: false,
      reason: "lan",
    });
    expect(
      await check("https://wiki.example.org/", at("169.254.169.254"), {
        approvedLanHost: "wiki.example.org",
      }),
    ).toEqual({ ok: false, reason: "lan" });
  });

  it("a name without addresses is unreachable", async () => {
    expect(await check("https://wiki.example.org/", at())).toEqual({
      ok: false,
      reason: "unreachable",
    });
  });
});

describe("the status of a page", () => {
  let port = 0;
  const seen: { headers: Record<string, unknown>; url: string }[] = [];
  const server = createServer((req, res) => {
    seen.push({ headers: req.headers, url: req.url ?? "" });
    if (req.url === "/moved") {
      res.writeHead(302, { location: "/gone" }).end();
    } else if (req.url === "/slow") {
      setTimeout(() => res.writeHead(200).end("late"), 2000);
    } else res.writeHead(req.url === "/gone" ? 404 : 200).end("x".repeat(100_000));
  });
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("asks the checked address with the page's host, no credentials, and keeps only the status", async () => {
    const url = new URL(`http://wiki.example.org:${port}/wiki/Racing_League`);
    expect(await httpStatus(url, "127.0.0.1", { timeoutMs: 1000 })).toBe(200);
    const last = seen.at(-1);
    expect(last?.headers.host).toBe(`wiki.example.org:${port}`);
    expect(last?.headers.cookie).toBeUndefined();
    expect(last?.headers.authorization).toBeUndefined();
  });

  it("follows no redirect", async () => {
    const url = new URL(`http://wiki.example.org:${port}/moved`);
    const before = seen.length;
    expect(await httpStatus(url, "127.0.0.1", { timeoutMs: 1000 })).toBe(302);
    expect(seen.length).toBe(before + 1);
  });

  it("a timeout or a refused connection has no status", async () => {
    expect(
      await httpStatus(new URL(`http://w.example.org:${port}/slow`), "127.0.0.1", {
        timeoutMs: 100,
      }),
    ).toBeNull();
    expect(
      await httpStatus(new URL("http://w.example.org:1/"), "127.0.0.1", { timeoutMs: 500 }),
    ).toBeNull();
  });
});

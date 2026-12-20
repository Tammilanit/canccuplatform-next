// @vitest-environment happy-dom
/**
 * The signed-out Devices page's script (static/studio-signin.js, #783): it keeps the kiosk QR's
 * code for after sign-in and goes on to sign in, or names plain http.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(join(import.meta.dirname, "../static/studio-signin.js"), "utf8");

function run(hash: string, secure = true) {
  document.body.innerHTML = `<a href="/admin/sign-in?next=x" data-sign-in>Sign in</a>
    <p data-insecure hidden>open it with https</p>`;
  sessionStorage.clear();
  const went: string[] = [];
  const location = { hash, replace: (to: string) => went.push(to) };
  // The page's own classic script, with the page's location and window handed in.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const page = new Function("location", "window", SCRIPT) as (l: unknown, w: unknown) => void;
  page(location, { isSecureContext: secure });
  return { went, kept: sessionStorage.getItem("lanstage-studio-pair") };
}

describe("the signed-out Devices script", () => {
  it("keeps the QR's code and goes on to sign in", () => {
    const { went, kept } = run("#pair=k7q4-9wxp");
    expect(kept).toBe("K7Q49WXP");
    expect(went).toEqual([expect.stringContaining("/admin/sign-in?next=x")]);
  });

  it("still goes on to sign in when the QR address's escapes are broken", () => {
    const { went, kept } = run("#pair=%E0");
    expect(kept).toBeNull();
    expect(went.length).toBe(1);
  });

  it("names plain http instead of going on", () => {
    const { went } = run("", false);
    expect(went).toEqual([]);
    expect(document.querySelector<HTMLElement>("[data-insecure]")?.hidden).toBe(false);
  });
});

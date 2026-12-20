import { describe, expect, it } from "vitest";
import { errorView } from "../src/error-view.js";

const s = (h: { toString(): string }): string => h.toString();
const ORGANISER = { userName: "Demo Organiser", rights: new Set(["theming.theme.write"]) };

describe("errorView", () => {
  it("never shows the right a page needs", () => {
    const view = s(
      errorView(
        { status: 403, code: "missing_right", message: "needs right theming.theme.write" },
        {
          session: ORGANISER,
          page: "the Theme studio",
          event: "Demo Event",
        },
      ),
    );
    expect(view).toContain("No access");
    expect(view).toContain("doesn&#39;t include the Theme studio");
    expect(view).not.toContain("theming.theme.write");
  });
  it.each([
    [404, "not_found", "Not found"],
    [403, "admin_access_restricted", "Venue network only"],
    [409, "event_archived", "Event archived"],
    [503, "tenants_unavailable", "Something went wrong"],
  ])("%i %s is %s", (status, code, title) => {
    const view = s(errorView({ status, code, message: "raw detail" }, { session: ORGANISER }));
    expect(view).toContain(title);
    expect(view).not.toContain("raw detail");
  });
  it("says off the venue network that the organiser chose it, without Wi-Fi or a VPN (#778)", () => {
    const view = s(errorView({ status: 403, code: "admin_access_restricted", message: "x" }, {}));
    expect(view).toContain(
      "This event&#39;s organiser pages open only from the venue&#39;s network.",
    );
    expect(view).toContain("Ask an organiser if you need in.");
    expect(view).not.toMatch(/VPN|Wi-Fi/);
  });
  it("offers the way back on a not-found page without a session", () => {
    const back = { href: "/theming/studio/", label: "Back to the Theme studio" };
    const view = s(errorView({ status: 404, code: "not_found", message: "x" }, { back }));
    expect(view).toContain('href="/theming/studio/">Back to the Theme studio</a>');
  });
  it("offers the way back, not a retry, after a form post", () => {
    const back = { href: "/theming/studio/", label: "Back to the Theme studio" };
    const failed = { status: 500, code: "internal_error", message: "x" };
    const view = s(errorView(failed, { session: ORGANISER, back }));
    expect(view).not.toContain("Try again</a>");
    expect(view).toContain("Back to the Theme studio</a>");
    const retried = s(
      errorView(failed, { session: ORGANISER, back, retry: "/theming/studio/?a=1" }),
    );
    expect(retried).toContain("Try again</a>");
    expect(retried).not.toContain("Back to the Theme studio</a>");
  });
  it("says a refused change in the module's own words", () => {
    const view = s(
      errorView({ status: 400, code: "invalid_request", message: "Pick a colour." }, {}),
    );
    expect(view).toContain("Couldn&#39;t do that");
    expect(view).toContain("Pick a colour.");
  });
});

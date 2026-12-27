// What can't be brought back asks on the page first (#1671; packages/ui askAttrs, which the shell's
// undo.js reads): deleting a clip or a photo from the crew's queue, its file with it, and revoking
// the AI reader's key. Kept, undo.js sends nothing; done, the form goes as before (its own tests:
// pages-footage.test.ts and reader.test.ts), so here the forms must carry the question.
import { describe, expect, it } from "vitest";
import type { FootageView } from "../src/footage.js";
import type { PageCtx } from "../src/pages/kit.js";
import { queueView } from "../src/pages/footage-views.js";
import { readerCard } from "../src/pages/reader-views.js";
import type { ReaderStatus } from "../src/reader-key.js";

const item = (o: Partial<FootageView>): FootageView => ({
  id: "ft_1",
  session: null,
  kind: "clip",
  source: "hub",
  state: "approved",
  reason: null,
  link: null,
  copy: "none",
  url: "/tournament/footage/ft_1/file",
  type: "video/mp4",
  bytes: 2_000_000,
  codec: "ok",
  sound: false,
  pinned: false,
  sender: { user_id: "u_1", name: "Mika" },
  tagged: [],
  created_at: "2026-03-14T18:00:00.000Z",
  decided_at: null,
  ...o,
});

/** The form around the button labelled `label`: its opening tag and the button's own. */
function formOf(page: string, label: string): string {
  const at = page.search(new RegExp(`>\\s*${label}\\s*</button>`));
  expect(at).toBeGreaterThan(0);
  return page.slice(page.lastIndexOf("<form", at), at);
}

describe("what can't be brought back asks first (#1671)", () => {
  it.each([
    ["clip", "approved", "Delete the clip"],
    ["photo", "rejected", "Delete the photo"],
  ] as const)("deleting a %s with its file asks, naming what goes", (kind, state, act) => {
    const page = String(
      queueView({
        state,
        footage: [item({ kind, state })],
        counts: { pending: 0, approved: 1, rejected: 1 },
        zone: "UTC",
      }),
    );
    const form = formOf(page, "Delete");
    expect(form).toContain("data-lanstage-ask");
    expect(form).toContain(`data-ask-title="Delete this ${kind}?"`);
    expect(form).toContain(`data-ask-act="${act}"`);
    expect(form).toContain("Its file is deleted. This can&#39;t be undone.");
    // Its other taps still act at once.
    expect(formOf(page, state === "approved" ? "Pin" : "Approve")).not.toContain(
      "data-lanstage-ask",
    );
  });

  it("deleting a link with no copy asks too, without a file to name", () => {
    const page = String(
      queueView({
        state: "approved",
        footage: [item({ url: null, link: "https://example.test/v", copy: "failed" })],
        counts: { pending: 0, approved: 1, rejected: 0 },
        zone: "UTC",
      }),
    );
    const form = formOf(page, "Delete");
    expect(form).toContain("data-lanstage-ask");
    expect(form).not.toContain("Its file is deleted");
  });

  it("revoking the reader's key asks", () => {
    const status = {
      provider: "Anthropic",
      model: "a model",
      enabled: true,
      available: true,
      daily_reads: 100,
      reads_today: 0,
      key: { set: true, last4: "abcd", rejected: false, set_by: { name: "Mika" } },
    } as unknown as ReaderStatus;
    const ctx = {
      session: { rights: new Set(["admin.integrations.write"]) },
    } as unknown as PageCtx;
    const form = formOf(String(readerCard(status, ctx)), "Revoke the key");
    expect(form).toContain('data-ask-title="Revoke the key?"');
    expect(form).toContain('data-ask-act="Revoke the key"');
    expect(formOf(String(readerCard(status, ctx)), "Save the key")).not.toContain(
      "data-lanstage-ask",
    );
  });
});

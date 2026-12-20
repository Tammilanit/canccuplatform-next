/**
 * Notify's `tournament` topic (contracts/notify.md; D11, #948): the registration is exactly the
 * contract's JSON block, Notify's own validation takes it (its tests), and it is sent at start
 * until Notify takes it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { TOURNAMENT_TOPIC, registerTopic } from "../src/topic.js";

const NOTIFY_MD = new URL("../../../contracts/notify.md", import.meta.url);

function contractBlock(): unknown {
  const md = readFileSync(NOTIFY_MD, "utf8");
  const from = md.indexOf("The `tournament` registration in full");
  const start = md.indexOf("```json", from) + "```json".length;
  return JSON.parse(md.slice(start, md.indexOf("```", start)));
}

const service = new ServiceIdentity({ module: "tournament", key: "k".repeat(32) });

describe("the tournament topic", () => {
  it("is the contract's registration, word for word", () => {
    expect(TOURNAMENT_TOPIC).toEqual(contractBlock());
  });

  it("has the reopening and the last call (D11), and where to go is urgent and personal", () => {
    const events = TOURNAMENT_TOPIC.triggers.map((t) => `${t.event}:${t.part}`);
    expect(events).toEqual(
      expect.arrayContaining([
        "tournament.registration.reopened:event",
        "tournament.registration.last_call:event",
        "tournament.registration.last_call:personal",
        "tournament.player.where_to_go:personal",
      ]),
    );
    const where = TOURNAMENT_TOPIC.triggers.filter(
      (t) => t.event === "tournament.player.where_to_go",
    );
    expect(where.every((t) => "urgent" in t && t.urgent)).toBe(true);
  });

  it("is sent until Notify takes it, through passing refusals", async () => {
    const answers = [null, 503, 401, 200];
    const sent: string[] = [];
    const ok = await registerTopic("http://notify:8080/", service, {
      fetch: (url) => {
        sent.push(url instanceof Request ? url.url : url.toString());
        const status = answers.shift();
        return status === null || status === undefined
          ? Promise.reject(new Error("down"))
          : Promise.resolve(new Response("{}", { status }));
      },
      sleep: () => Promise.resolve(),
    });
    expect(ok).toBe(true);
    expect(sent).toHaveLength(4);
    expect(sent[0]).toBe("http://notify:8080/internal/notify/topic-types/tournament");
  });

  it("gives up on a refusal for good", async () => {
    const ok = await registerTopic("http://notify:8080", service, {
      fetch: () => Promise.resolve(new Response("{}", { status: 400 })),
      sleep: () => Promise.resolve(),
    });
    expect(ok).toBe(false);
  });
});

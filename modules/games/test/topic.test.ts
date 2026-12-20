/**
 * Notify's `game` topic (contracts/notify.md; D11, U5, U6, #1263): the registration is exactly the
 * contract's JSON block, Notify's own tests take it through its validation and delivery, and it
 * is sent at start until Notify takes it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { GAME_TOPIC, registerTopic } from "../src/topic.js";

const NOTIFY_MD = new URL("../../../contracts/notify.md", import.meta.url);

function contractBlock(): unknown {
  const md = readFileSync(NOTIFY_MD, "utf8");
  const from = md.indexOf("The `game` registration in full");
  const start = md.indexOf("```json", from) + "```json".length;
  return JSON.parse(md.slice(start, md.indexOf("```", start)));
}

const service = new ServiceIdentity({ module: "games", key: "k".repeat(32) });

describe("the game topic", () => {
  it("is the contract's registration, word for word", () => {
    expect(GAME_TOPIC).toEqual(contractBlock());
  });

  it("reaches the game's followers among members, and expires with the surge or in 30 minutes", () => {
    const [t] = GAME_TOPIC.triggers;
    expect(t).toMatchObject({
      event: "games.surge.started",
      audience: { value: "attendees" },
      recipients: { entity_field: "data.game.id" },
      expires_after_minutes: 30,
      expires_on: { event: "games.surge.ended", entity_field: "data.game.id" },
    });
    expect(GAME_TOPIC.parts.personal.entity.merged.event).toBe("games.game.merged");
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
    expect(sent[0]).toBe("http://notify:8080/internal/notify/topic-types/game");
  });

  it("gives up on a refusal for good", async () => {
    const ok = await registerTopic("http://notify:8080", service, {
      fetch: () => Promise.resolve(new Response("{}", { status: 400 })),
      sleep: () => Promise.resolve(),
    });
    expect(ok).toBe(false);
  });
});

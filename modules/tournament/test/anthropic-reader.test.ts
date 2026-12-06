/**
 * The score-screen reader on Anthropic against a fake `fetch` (no test calls the provider): the
 * request holds the picture and fixed instructions with the game's name only; the answer is checked
 * as outside input; a refused key, a refusal and a failure each end as the reader's own error.
 */
import { describe, expect, it } from "vitest";
import { MODEL, anthropicReader } from "../src/anthropic-reader.js";
import { ReaderFailed, ReaderKeyRejected } from "../src/reader.js";

interface Sent {
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function fakeFetch(answer: { status?: number; body: unknown }, sent: Sent[] = []): typeof fetch {
  return (_url: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    sent.push({
      headers,
      body: JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<
        string,
        unknown
      >,
    });
    return Promise.resolve(Response.json(answer.body, { status: answer.status ?? 200 }));
  };
}

const message = (text: string, stop = "end_turn") => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: MODEL,
  content: [{ type: "text", text }],
  stop_reason: stop,
  stop_details: null,
  usage: { input_tokens: 1500, output_tokens: 300 },
});

const PICTURE = Buffer.from("picture-bytes");
const read = (answer: { status?: number; body: unknown }, sent: Sent[] = []) =>
  anthropicReader("sk-ant-test", { fetch: fakeFetch(answer, sent) }).scoreScreen(
    PICTURE,
    "image/png",
    "Demo Arena",
  );
const failure = (answer: { status?: number; body: unknown }) =>
  read(answer).then(
    () => null,
    (e: unknown) => e,
  );

describe("the Anthropic score-screen reader", () => {
  it("sends the picture and fixed instructions with the game's name to Claude Haiku 5.5", async () => {
    const sent: Sent[] = [];
    const answer = {
      readable: true,
      reason: null,
      players: [
        {
          name: " NOVA_x ",
          team: "Red",
          place: 1,
          kills: 24,
          deaths: 3,
          assists: null,
          score: null,
          unsure: false,
        },
        {
          name: "",
          team: null,
          place: 2,
          kills: 1,
          deaths: 1,
          assists: 1,
          score: 1,
          unsure: false,
        },
        {
          name: "P_S1x",
          team: null,
          place: 999,
          kills: 2.5,
          deaths: null,
          assists: null,
          score: null,
          unsure: true,
        },
      ],
      teams: [{ name: "Red", score: 13, place: 1 }],
    };
    const r = await read({ body: message(JSON.stringify(answer)) }, sent);
    expect(r.reading).toEqual({
      players: [
        { name: "NOVA_x", team: "Red", place: 1, stats: { kills: 24, deaths: 3 }, unsure: false },
        { name: "P_S1x", team: null, place: null, stats: {}, unsure: true },
      ],
      teams: [{ name: "Red", score: 13, place: 1 }],
    });
    expect(r.usage).toEqual({ input_tokens: 1500, output_tokens: 300 });
    const body = sent[0]?.body as {
      model: string;
      messages: { content: { type: string; text?: string; source?: { data: string } }[] }[];
    };
    expect(body.model).toBe("claude-haiku-5-5");
    expect(sent[0]?.headers.authorization).toBe("Bearer sk-ant-test");
    const content = body.messages[0]?.content ?? [];
    expect(content.map((x) => x.type)).toEqual(["image", "text"]);
    expect(content[0]?.source?.data).toBe(PICTURE.toString("base64"));
    expect(content[1]?.text).toContain('"Demo Arena"');
  });

  it("a picture the model cannot read is unreadable, with its reason", async () => {
    const e = await failure({
      body: message(
        JSON.stringify({
          readable: false,
          reason: "Cut off: take the whole screen.",
          players: [],
          teams: [],
        }),
      ),
    });
    expect(e).toBeInstanceOf(ReaderFailed);
    expect(e).toMatchObject({ reason: "unreadable", message: "Cut off: take the whole screen." });
  });

  it("a refused key, a refusal, a cut-off answer and a provider failure are the reader's own errors", async () => {
    const api = (status: number, type: string) => ({
      status,
      body: { type: "error", error: { type, message: "no" } },
    });
    expect(await failure(api(401, "authentication_error"))).toBeInstanceOf(ReaderKeyRejected);
    expect(await failure({ body: message("{}", "refusal") })).toMatchObject({ reason: "declined" });
    expect(await failure({ body: message("{", "max_tokens") })).toMatchObject({ reason: "failed" });
    expect(await failure(api(529, "overloaded_error"))).toMatchObject({ reason: "service_down" });
    expect(await failure(api(400, "invalid_request_error"))).toMatchObject({ reason: "failed" });
  });
});

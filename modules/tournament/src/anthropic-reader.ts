/**
 * The score-screen reader on Anthropic's Claude Haiku 5.5, as pizza's (modules/pizza/src/
 * anthropic-reader.ts): one request per screen with the picture and fixed instructions, a
 * structured answer, no retries and a bounded wait, so a slow or failing provider never holds the
 * scoring page; a refused key is reported once, never tried in a loop.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Reader, ReadUsage } from "./reader.js";
import { READ_TIMEOUT_MS, ReaderFailed, ReaderKeyRejected } from "./reader.js";
import { SCREEN_SCHEMA, screenReadOf, screenText, unreadable } from "./reader-schema.js";

export const MODEL = "claude-haiku-5-5";

/** The out-of-credit answers: a used-up balance (400, or 402) and the account's spend limit (429). */
const NO_CREDIT = /credit balance|usage limit|spend limit/i;

function failureOf(err: unknown): Error {
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  )
    return new ReaderKeyRejected();
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new ReaderFailed("timeout");
  if (err instanceof Anthropic.APIConnectionError) return new ReaderFailed("service_down");
  if (err instanceof Anthropic.APIError) {
    const message = typeof err.apiMessage === "string" ? err.apiMessage : "";
    if (err.status === 402 || err.type === "billing_error" || NO_CREDIT.test(message))
      return new ReaderFailed("out_of_credit");
    if (err.status === 429) {
      const headers = err.headers as Headers | undefined;
      const after = Number(headers?.get("retry-after") ?? "");
      const retryAfterS = Number.isInteger(after) && after > 0 && after <= 120 ? after : 10;
      return new ReaderFailed("rate_limited", { retryAfterS });
    }
    if (typeof err.status === "number" && err.status >= 500)
      return new ReaderFailed("service_down");
  }
  return new ReaderFailed("failed");
}

/** `fetch` is for the tests, which never reach the provider. */
export function anthropicReader(apiKey: string, o: { fetch?: typeof fetch } = {}): Reader {
  const client = new Anthropic({
    apiKey,
    maxRetries: 0,
    ...(o.fetch === undefined ? {} : { fetch: o.fetch }),
  });
  return {
    scoreScreen: async (image, type, game) => {
      let res: Anthropic.Message;
      try {
        res = await client.messages.create(
          {
            model: MODEL,
            max_tokens: 8000,
            output_config: {
              effort: "low",
              format: { type: "json_schema", schema: SCREEN_SCHEMA },
            },
            messages: [
              {
                role: "user",
                content: [
                  {
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: type as "image/jpeg" | "image/png" | "image/webp",
                      data: image.toString("base64"),
                    },
                  },
                  { type: "text", text: screenText(game) },
                ],
              },
            ],
          },
          { timeout: READ_TIMEOUT_MS },
        );
      } catch (err) {
        throw failureOf(err);
      }
      const usage: ReadUsage = {
        input_tokens: res.usage.input_tokens,
        output_tokens: res.usage.output_tokens,
      };
      if (res.stop_reason === "refusal") throw new ReaderFailed("declined", { usage });
      // A cut-off answer is no reading: the crew scores by hand instead.
      if (res.stop_reason !== "end_turn") throw new ReaderFailed("failed", { usage });
      const block = res.content.find((b) => b.type === "text");
      let raw: unknown;
      try {
        raw = JSON.parse(block?.type === "text" ? block.text : "");
      } catch {
        throw new ReaderFailed("failed", { usage });
      }
      const why = unreadable(raw);
      if (why !== null) throw new ReaderFailed("unreadable", { message: why, usage });
      return { reading: screenReadOf(raw), usage };
    },
  };
}

/** The bot's Finals read as the Finals rules take it (#1723): off, no answer, or the season. */
import { expect, it } from "vitest";
import { finalsNowOf, httpFinals } from "../src/finals-read.js";

it("reads the season and the Finals tab's times, null while Finals is off", () => {
  expect(finalsNowOf({ finals: null })).toBeNull();
  expect(finalsNowOf({ finals: { season: { id: "4", state: "active", name: "X" }, screens: { result_seconds: 90 }, teams: [] } })).toEqual({ season: { id: "4", state: "active" }, screens: { result_seconds: 90 } }); // prettier-ignore
  for (const body of [null, {}, { finals: { season: { id: 4 } } }, { finals: "x" }])
    expect(finalsNowOf(body)).toBeUndefined();
});

it("asks as the module moments and takes a failed answer as none", async () => {
  const asked: string[] = [];
  const service = { headers: (to: string) => ({ "x-to": to }) } as never;
  const ok = httpFinals("http://bot:8080/", service, ((url: string, init: RequestInit) => {
    asked.push(`${url} ${String((init.headers as Record<string, string>)["x-to"])}`);
    return Promise.resolve(new Response(JSON.stringify({ finals: null })));
  }) as never);
  expect(await ok("t 1")).toBeNull();
  expect(asked).toEqual(["http://bot:8080/internal/bot/finals?tenant_id=t%201 bot"]);
  const down = httpFinals("http://bot:8080", service, (() => Promise.resolve(new Response("", { status: 503 })))); // prettier-ignore
  expect(await down("t")).toBeUndefined();
});

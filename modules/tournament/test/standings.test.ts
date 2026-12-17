// Season points and standings (D2, D3), the points table changed after publishing, the grand
// final's finalists (E5) and the champions page with its photos (U16, D9).
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { KitError } from "@canccu/kit";
import sharp from "sharp";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  errorCode,
  freshDatabase,
  json,
  key,
  signUp,
  world,
  type SessionJson,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

interface Row {
  rank: number;
  tied: boolean;
  person: { name: string };
  points: number;
  firsts: number;
  played: number;
  is_finalist: boolean;
}

const standings = async (t: string) =>
  json(await w.call(null, "GET", `/api/tournament/tournaments/${t}/standings`)).standings as Row[];
const names = (rows: Row[]) =>
  rows.map((r) => `${String(r.rank)} ${r.person.name} ${String(r.points)}`);

/** A finished solo session: the players in finishing order. */
async function played(order: string[], o: Record<string, unknown> = {}): Promise<SessionJson> {
  const s = await createSession(w, o);
  await signUp(w, s.id, ...order);
  await w.matches.lock(s.run_id);
  // Sign-ups at one moment are kept by user id: place each as `order` says.
  const run = w.matches.runs.get(s.run_id);
  const places = (run?.entrants ?? []).map((e) => order.indexOf(e.user_id?.slice(2) ?? "") + 1);
  await w.matches.settle(s.run_id, places);
  return s;
}

describe.skipIf(!DATABASE_URL)("standings and the final", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("D3: points, then first places, then sessions played, then the tie-break game", async () => {
    const a = await played(["p1", "p2", "p3"]);
    await played(["p2", "p1"]);
    await played(["p4"]);
    // p1 and p2: 5 points, one first each, two played; p3: 1; p4: 3 and one first.
    let rows = await standings(a.tournament_id);
    expect(names(rows)).toEqual(["1 Player 1 5", "1 Player 2 5", "3 Player 4 3", "4 Player 3 1"]);
    expect(rows[0]).toMatchObject({ tied: true, firsts: 1, played: 2, is_finalist: false });
    const tie = await w.call(
      "lead",
      "PUT",
      `/api/tournament/tournaments/${a.tournament_id}/tie-break`,
      {
        user_ids: ["u_p2", "u_p1"],
      },
    );
    expect(tie.statusCode).toBe(200);
    for (const route of ["tie-break", "finalists"]) {
      const dup = await w.call(
        "lead",
        "PUT",
        `/api/tournament/tournaments/${a.tournament_id}/${route}`,
        { user_ids: ["u_p1", "u_p1", "u_p2"] },
      );
      expect(dup.statusCode).toBe(400);
      expect(dup.json<{ error: { code: string } }>().error.code).toBe("invalid_request");
    }
    rows = await standings(a.tournament_id);
    expect(names(rows).slice(0, 2)).toEqual(["1 Player 2 5", "2 Player 1 5"]);
    expect(w.typed("tournament.leaderboard.changed").at(-1)?.data.top).toHaveLength(4);
  });

  test("a new points table after publishing needs a reason and corrects every session", async () => {
    const s = await played(["p1", "p2", "p3"]);
    const path = `/api/tournament/tournaments/${s.tournament_id}`;
    const table = { points: { ranks: [10, 6], rest: 2 } };
    expect(errorCode(await w.call("lead", "PATCH", path, { settings: table }))).toBe(
      "invalid_request",
    );
    const ok = await w.call("lead", "PATCH", path, { settings: table, reason: "Bigger stakes." });
    expect(ok.statusCode).toBe(200);
    expect(names(await standings(s.tournament_id))).toEqual([
      "1 Player 1 10",
      "2 Player 2 6",
      "3 Player 3 2",
    ]);
    expect(w.typed("tournament.result.corrected")[0]?.data).toMatchObject({
      session_id: s.id,
      reason: "Bigger stakes.",
      results: [{ points: 10 }, { points: 6 }, { points: 2 }],
    });
    const history = json(await w.call("lead", "GET", `${path}/history`)).history as {
      action: string;
      reason: string | null;
    }[];
    expect(history[0]).toMatchObject({ action: "tournament.changed", reason: "Bigger stakes." });
  });

  test("a save that keeps the points table needs no reason and corrects nothing", async () => {
    const s = await played(["p1", "p2", "p3"]);
    const path = `/api/tournament/tournaments/${s.tournament_id}`;
    // The Settings page always sends the table, and jsonb hands it back in another key order.
    const same = { points: { ranks: [3, 2], rest: 1, no_show: 0 }, lobby_minutes: 10 };
    const before = w.typed("tournament.result.corrected").length;
    const ok = await w.call("lead", "PATCH", path, { settings: same });
    expect(ok.statusCode).toBe(200);
    const again = await w.call("lead", "PATCH", path, { settings: same });
    expect(again.statusCode).toBe(200);
    expect(w.typed("tournament.result.corrected").length).toBe(before);
  });

  test("the final: finalists proposed from the standings, confirmed by the lead, its only players", async () => {
    const s = await played(["p1", "p2", "p3", "p4", "p5"]);
    const t = s.tournament_id;
    const final = await createSession(w, {
      is_final: true,
      mode: "solo_rounds",
      rounds: 2,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(290).toISOString(),
    });
    expect(
      errorCode(
        await w.call("p1", "PUT", `/api/tournament/sessions/${final.id}/registration/me`, {
          registered: true,
        }),
      ),
    ).toBe("final_by_invitation");
    const proposal = json(
      await w.call("lead", "GET", `/api/tournament/tournaments/${t}/finalists`),
    );
    expect((proposal.proposed as { name: string }[]).map((p) => p.name)).toEqual([
      "Player 1",
      "Player 2",
      "Player 3",
      "Player 4",
    ]);
    expect(proposal.confirmed).toEqual([]);
    const ok = await w.call("lead", "PUT", `/api/tournament/tournaments/${t}/finalists`, {
      user_ids: ["u_p1", "u_p2", "u_p3", "u_p5"],
    });
    expect(ok.statusCode).toBe(200);
    expect(json(ok).confirmed).toMatchObject([
      { name: "Player 1" },
      { name: "Player 2" },
      { name: "Player 3" },
      { name: "Player 5" },
    ]);
    const players = json(
      await w.call("mika", "GET", `/api/tournament/sessions/${final.id}/players`),
    );
    expect(
      (players.players as { user_id: string; added_by: string }[]).map((p) => [
        p.user_id,
        p.added_by,
      ]),
    ).toEqual([
      ["u_p1", "finalist"],
      ["u_p2", "finalist"],
      ["u_p3", "finalist"],
      ["u_p5", "finalist"],
    ]);
    const rows = await standings(t);
    expect(rows.filter((r) => r.is_finalist).map((r) => r.person.name)).toEqual([
      "Player 1",
      "Player 2",
      "Player 3",
      "Player 5",
    ]);
    expect(
      errorCode(
        await w.call("mika", "PUT", `/api/tournament/tournaments/${t}/finalists`, {
          user_ids: ["u_p1"],
        }),
      ),
    ).toBe("missing_right");
    // E5: a later result changes the standings, never the confirmed finalists.
    await played(["p4", "p6"]);
    expect(
      json(await w.call("lead", "GET", `/api/tournament/tournaments/${t}/finalists`))
        .confirmed as unknown[],
    ).toHaveLength(4);
    // The final's points do not count toward the standings.
    await w.matches.lock(final.run_id);
    await w.matches.settle(final.run_id);
    expect(names(await standings(t))[0]).toBe("1 Player 4 4");
  });

  test("the champions page: the final's top three with photos, each session's winners", async () => {
    const s = await played(["p1", "p2"], { label: "Opener" });
    const t = s.tournament_id;
    const final = await createSession(w, {
      is_final: true,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(290).toISOString(),
    });
    await w.call("lead", "PUT", `/api/tournament/tournaments/${t}/finalists`, {
      user_ids: ["u_p2", "u_p1"],
    });
    await w.matches.lock(final.run_id);
    await w.matches.settle(final.run_id);
    const jpeg = await sharp({
      create: { width: 64, height: 48, channels: 3, background: "#3ddcff" },
    })
      .withMetadata({ exif: { IFD0: { Copyright: "Demo" } } })
      .jpeg()
      .toBuffer();
    const put = await w.app.inject({
      method: "PUT",
      url: `/api/tournament/tournaments/${t}/photos/winner`,
      headers: {
        host: "demo.test",
        cookie: "canccu_session=lead",
        "content-type": "image/jpeg",
        "idempotency-key": key(),
      },
      payload: jpeg,
    });
    expect(put.statusCode).toBe(200);
    const page = json(await w.call(null, "GET", `/api/tournament/tournaments/${t}/champions`));
    expect(page.final).toMatchObject({
      session: { id: final.id },
      podium: [
        { rank: 1, name: "Player 2" },
        { rank: 2, name: "Player 1" },
      ],
    });
    const photo = (page.photos as { slot: string; url: string }[])[0];
    expect(photo?.slot).toBe("winner");
    expect(page.sessions).toMatchObject([
      { session: { id: s.id }, winners: [{ name: "Player 1" }] },
    ]);
    const img = await w.call(null, "GET", photo?.url ?? "");
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/jpeg");
    const meta = await sharp(img.rawPayload).metadata();
    expect(meta.exif).toBeUndefined();
    const gif = await w.app.inject({
      method: "PUT",
      url: `/api/tournament/tournaments/${t}/photos/moment`,
      headers: {
        host: "demo.test",
        cookie: "canccu_session=lead",
        "content-type": "image/gif",
        "idempotency-key": key(),
      },
      payload: Buffer.from("GIF89a"),
    });
    expect(gif.statusCode).toBe(415);
    const del = await w.call("lead", "DELETE", `/api/tournament/tournaments/${t}/photos/winner`);
    expect(del.statusCode).toBe(204);
    expect((await w.call(null, "GET", photo?.url ?? "")).statusCode).toBe(404);
  });

  test("a champions photo in the event's bucket is served, and its delete reaches the bucket", async () => {
    const t = (await played(["p1", "p2"], { label: "Opener" })).tournament_id;
    w.files.moves = true;
    const jpeg = await sharp({
      create: { width: 32, height: 24, channels: 3, background: "#ff3ddc" },
    })
      .jpeg()
      .toBuffer();
    const before = w.reserved;
    const put = await w.app.inject({
      method: "PUT",
      url: `/api/tournament/tournaments/${t}/photos/winner`,
      headers: {
        host: "demo.test",
        cookie: "canccu_session=lead",
        "content-type": "image/jpeg",
        "idempotency-key": key(),
      },
      payload: jpeg,
    });
    expect(put.statusCode).toBe(200);
    expect(w.files.offers.map((o) => [o.tenant, o.path.split("/")[0]])).toEqual([
      ["demo", "photos"],
    ]);
    expect(await w.files.moveAll()).toBe(1);
    const page = json(await w.call(null, "GET", `/api/tournament/tournaments/${t}/champions`));
    const photo = (page.photos as { url: string }[])[0];
    const img = await w.call(null, "GET", photo?.url ?? "");
    expect(img.statusCode).toBe(200);
    expect((await sharp(img.rawPayload).metadata()).width).toBe(32);
    const del = await w.call("lead", "DELETE", `/api/tournament/tournaments/${t}/photos/winner`);
    expect(del.statusCode).toBe(204);
    expect(w.files.forgotten).toHaveLength(1);
    expect(w.files.bucket.size).toBe(0);
    // Released as for a local photo: tenants counts a moved one's bytes again when it is removed.
    expect(w.reserved).toBe(before);
  });

  test("replacing a champions photo while tenants is down answers the save and drops the old one", async () => {
    const t = (await played(["p1", "p2"], { label: "Opener" })).tournament_id;
    const photo = (colour: string) =>
      sharp({ create: { width: 32, height: 24, channels: 3, background: colour } })
        .jpeg()
        .toBuffer();
    const putWinner = async (payload: Buffer) =>
      w.app.inject({
        method: "PUT",
        url: `/api/tournament/tournaments/${t}/photos/winner`,
        headers: {
          host: "demo.test",
          cookie: "canccu_session=lead",
          "content-type": "image/jpeg",
          "idempotency-key": key(),
        },
        payload,
      });
    const before = w.reserved;
    expect((await putWinner(await photo("#ff3ddc"))).statusCode).toBe(200);
    const dir = join(w.deps.filesDir, "demo", "tournament", "photos");
    const [old] = await readdir(dir);
    w.files.remove = () =>
      Promise.reject(new KitError("tenants down", { status: 503, code: "tenants_unavailable" }));
    const second = await putWinner(await photo("#3ddcff"));
    expect(second.statusCode).toBe(200);
    // The answer goes out at the commit; the old file is dropped after it.
    await vi.waitFor(async () => {
      const left = await readdir(dir);
      expect(left).toHaveLength(1);
      expect(left).not.toContain(old);
      // Only the new photo's bytes stay held.
      const kept = await stat(join(dir, left[0] ?? ""));
      expect(w.reserved - before).toBe(kept.size);
    });
  });
});

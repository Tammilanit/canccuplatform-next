/**
 * The footage pages (#951): the hub's "Share a moment" and the crew's queue tab. The upload is read
 * here, not sent on through the API as the other forms are: a clip may be 200 MB, so it streams to
 * the volume once, and the same write as the API's keeps it (footage-add.ts).
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError } from "@lanstage/kit";
import { html } from "@lanstage/ui";
import type { SqlClient } from "@lanstage/kit";
import { addFootage, incomingOf, maxBytes } from "../footage-add.js";
import { receive } from "../footage-files.js";
import { STATES, exportSize, mineOf, queueOf, settingsOf } from "../footage.js";
import type { State } from "../footage.js";
import { SIGN_IN, checkWritable, maybeSignedIn, member, tenantOf } from "../http.js";
import { PREFIX, back, crewCtx, crewPage, isLead, viaApi } from "./kit.js";
import type { ApiAnswer } from "./kit.js";
import { organiserView, queueView } from "./footage-views.js";
import { hubPage } from "./hub-page.js";
import { refusalIn, wordsFor } from "./messages.js";
import { shareView } from "./share-views.js";
import type { SessionPick } from "./share-views.js";
import type { AppDeps } from "../http.js";

type Q = { Querystring: { session?: string; state?: string }; Params: { id: string } };

/** The sessions of the evening one may send footage from: not cancelled, within 12 hours. */
async function sessionsNow(c: SqlClient, now: Date): Promise<SessionPick[]> {
  const { rows } = await c.query(
    `SELECT id, CASE WHEN label = '' THEN game_name ELSE game_name || ' ' || label END AS name, starts_at
     FROM tournament_sessions WHERE status <> 'cancelled'
       AND starts_at BETWEEN $1::timestamptz - interval '12 hours' AND $1::timestamptz + interval '12 hours'
     ORDER BY starts_at, id`,
    [now],
  );
  return (rows as { id: string; name: string; starts_at: Date }[]).map((r) => ({
    id: r.id,
    name: r.name,
    starts_at: r.starts_at.toISOString(),
  }));
}

/** The one a page opens on: the one asked for, else the latest that started, else the next. */
const defaultOf = (all: SessionPick[], asked: string | undefined, now: Date) =>
  all.find((s) => s.id === asked) ??
  [...all].reverse().find((s) => Date.parse(s.starts_at) <= now.getTime()) ??
  all[0];

const ACTIONS: Record<string, Record<string, unknown> | null> = {
  approve: { state: "approved" },
  pin: { pinned: true },
  unpin: { pinned: false },
  show_now: { show_now: true },
  sound: { sound: true },
  mute: { sound: false },
  delete: null,
};

const DONE: Record<string, string> = {
  approve: "Approved: it can show on the screens.",
  reject: "Rejected. The file is kept for the export.",
  pin: "Pinned: it holds the screen while a session is scored.",
  unpin: "Unpinned.",
  show_now: "It shows on the screens next.",
  sound: "It plays with low sound.",
  mute: "It plays muted.",
  delete: "Deleted, with its file.",
};

export function footagePages(app: FastifyInstance, deps: AppDeps): void {
  const signIn = (reply: Parameters<typeof back>[0]) =>
    reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(`${PREFIX}footage`)}`, 303);

  app.get<Q>("/footage", async (request, reply) => {
    const me = await maybeSignedIn(deps, request);
    if (me === null) return signIn(reply);
    await member(deps, request, `${PREFIX}footage`);
    const now = deps.now();
    const data = await deps.db.tenant(async (c) => {
      const sessions = await sessionsNow(c, now);
      const chosen = defaultOf(sessions, request.query.session, now);
      const { rows } = await c.query(
        `SELECT DISTINCT ON (user_id) user_id, name FROM tournament_registrations
         WHERE session_id = $1 AND user_id IS NOT NULL AND user_id <> $2
         ORDER BY user_id, registered_at DESC`,
        [chosen?.id ?? "", me.userId],
      );
      const players = (rows as { user_id: string; name: string }[]).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return {
        sessions,
        chosen,
        players,
        mine: await mineOf(c, me.userId),
        settings: await settingsOf(c),
      };
    });
    const t = await wordsFor(deps, request);
    return hubPage(request, reply, deps, {
      title: t("hub.share"),
      session: me,
      t,
      body: shareView({ ...data, zone: tenantOf(request).time_zone, t }),
    });
  });

  app.post("/footage", async (request: FastifyRequest, reply) => {
    checkWritable(request);
    const me = await maybeSignedIn(deps, request);
    if (me === null) return signIn(reply);
    await member(deps, request, `${PREFIX}footage`);
    const limit = await deps.db.tenant((c) => settingsOf(c)).then(maxBytes);
    let session = "";
    let answer: ApiAnswer;
    try {
      const received = await receive(request, deps.filesDir, limit);
      session = received.fields.session_id?.[0] ?? "";
      // The form's own key, so a form sent twice keeps one item (E2).
      request.headers["idempotency-key"] = received.fields.idempotency_key?.[0] ?? randomUUID();
      const inc = incomingOf(received, {
        user_id: me.userId,
        discord_user_id: null,
        name: me.userName,
      });
      const a = await addFootage(deps, request, `user:${me.userId}`, {
        ...inc,
        source: "hub",
        source_ref: null,
      });
      answer = { status: a.status, body: a.body as Record<string, unknown> };
    } catch (err) {
      if (!(err instanceof KitError)) throw err;
      answer = { status: err.status, body: { error: { code: err.code, message: err.message } } };
    }
    const path = `footage?session=${encodeURIComponent(session)}`;
    const t = await wordsFor(deps, request);
    return back(reply, path, refusalIn(t, answer), t("done.footage"));
  });

  app.get<Q>("/crew/footage", async (request, reply) => {
    const c = await crewCtx(deps, request);
    const state = (
      STATES.includes(request.query.state as State) ? request.query.state : "pending"
    ) as State;
    const lead = isLead(c);
    const data = await deps.db.tenant(async (x) => ({
      queue: await queueOf(x, state),
      settings: await settingsOf(x),
      size: await exportSize(x),
    }));
    return crewPage(request, reply, deps, c, {
      title: "Clips and photos",
      tab: "footage",
      description:
        "What the people taking part send: approve it for the screens, or not. Everything is kept for the LAN video.",
      body: html`${queueView({ state, ...data.queue, zone: c.zone })}${lead ? organiserView(data) : ""}`,
    });
  });

  app.post<Q>("/crew/footage/settings", async (request, reply) => {
    const b = (request.body ?? {}) as Record<string, string>;
    const hosts = (b.hosts ?? "").split(/\s+/).filter((h) => h !== "");
    const a = await viaApi(app, request, "PUT", "/api/tournament/footage/settings", {
      hosts,
      clip_mb: Number(b.clip_mb),
      photo_mb: Number(b.photo_mb),
      shows_per_hour: Number(b.shows_per_hour),
    });
    return back(reply, "crew/footage", a, "Saved.");
  });

  app.post<Q>("/crew/footage/:id", async (request, reply) => {
    const b = (request.body ?? {}) as Record<string, string>;
    const action = b.action ?? "";
    const url = `/api/tournament/footage/${encodeURIComponent(request.params.id)}`;
    const body =
      action === "reject" ? { state: "rejected", reason: b.reason ?? "" } : ACTIONS[action];
    if (body === undefined) return back(reply, "crew/footage", { status: 400, body: {} });
    const a = await viaApi(app, request, body === null ? "DELETE" : "PUT", url, body ?? undefined);
    return back(reply, `crew/footage?state=${b.state ?? "pending"}`, a, DONE[action]);
  });
}

/**
 * The ask at Start scoring (D22; contracts/tournament.md, Footage): the sessions with a match being
 * scored now that `userId` plays in, which the hub's My sessions asks them for photos and clips
 * from; the other members have none to send (#1253).
 */
export async function scoringNow(
  c: SqlClient,
  userId: string,
): Promise<{ id: string; name: string }[]> {
  const { rows } = await c.query(
    `SELECT id, CASE WHEN label = '' THEN game_name ELSE game_name || ' ' || label END AS name
     FROM tournament_sessions s WHERE status <> 'cancelled' AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(coalesce(run->'matches', '[]'::jsonb)) m WHERE m->>'state' = 'scoring')
     AND EXISTS (
       SELECT 1 FROM tournament_registrations r
       WHERE r.session_id = s.id AND r.user_id = $1 AND r.state = 'registered')
     ORDER BY starts_at, id`,
    [userId],
  );
  return rows as { id: string; name: string }[];
}

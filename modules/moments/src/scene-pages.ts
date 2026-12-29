/**
 * The Scenes page's routes (contracts/moments.md, Scenes, Pages): every change goes on to the API
 * as the same person (viaApi), so it has the API's rights, checks, revision and audit.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { READ, SCENES_TAKE, SETTINGS, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { PREFIX, page, pageNeeds, refusal, viaApi, zoneNames } from "./page-kit.js";
import { bandsOf } from "./scene-eval.js";
import { agendaItems, loadCrew, loadScenes, sceneZones } from "./scene-store.js";
import type { Scene } from "./scenes.js";
import {
  blankScene,
  draftStep,
  formProblem,
  freeKey,
  insertAt,
  num,
  one,
  sceneFromForm,
} from "./scene-form.js";
import type { Raw } from "./scene-form.js";
import { scenesPageView } from "./scene-views.js";
import type { ZoneSceneView } from "./scene-views.js";
import { knownZones } from "./store.js";
import { zonedToUtc } from "./announce/pages.js";

const DAY_MS = 86_400_000;
/** The chart shows at most this many days of a long event. */
const MAX_DAYS = 7;

/** The days the chart draws: the event's, at most a week, else today in the event's time zone. */
export function chartSpan(
  event: { starts_at?: string | null; ends_at?: string | null } | null,
  now: Date,
  timeZone: string,
): { from: number; to: number } {
  const from = Date.parse(event?.starts_at ?? "");
  const to = Date.parse(event?.ends_at ?? "");
  if (!Number.isNaN(from) && !Number.isNaN(to) && to > from)
    return { from, to: Math.min(to, from + MAX_DAYS * DAY_MS) };
  // en-CA writes the date as YYYY-MM-DD; midnight to midnight, so a daylight-saving day keeps its length.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  const next = new Date(Date.parse(`${today}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  const start = zonedToUtc(`${today}T00:00`, timeZone)?.getTime() ?? now.getTime();
  return { from: start, to: zonedToUtc(`${next}T00:00`, timeZone)?.getTime() ?? start + DAY_MS };
}

export function scenePages(pages: FastifyInstance, deps: AppDeps): void {
  const back = (reply: FastifyReply, path: string, key: "done" | "error", text: string) =>
    reply.redirect(
      `${PREFIX}${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`,
      303,
    );
  const has = (r: FastifyRequest, right: string) => r.session?.rights.has(right) === true;
  const raw = (r: FastifyRequest) => (r.body ?? {}) as Raw;
  /** Saves the list a change makes of the stored one, at the form's revision. */
  const putList = async (r: FastifyRequest, change: (s: Scene[]) => Scene[] | string) => {
    const f = raw(r);
    const { scenes } = await deps.db.tenant((c) => loadScenes(c));
    const next = change([...scenes]);
    if (typeof next === "string") return { status: 400, body: { error: { message: next } } };
    return viaApi(pages, r, "PUT", "/api/moments/scenes", {
      scenes: next,
      revision: num(f.revision),
    });
  };
  const write = { preHandler: pageNeeds(deps, SETTINGS) };

  /**
   * The page; `draft` is the editor's unsaved scene after a round trip (`/scenes/draft`) or a
   * refused save, with the revision its form was opened at: the editor keeps that one, so a save
   * after another organiser's change still meets the conflict (#1709).
   */
  const show = async (
    request: FastifyRequest,
    reply: FastifyReply,
    q: Record<string, string | undefined>,
    draft?: { scene: Scene; isNew: boolean; revision: number | undefined; error?: string },
  ) => {
    const ctx = tenantOf(request);
    const now = deps.now();
    const state = await deps.db.tenant(async (c) => ({
      list: await loadScenes(c),
      zones: await knownZones(c),
      now: (await sceneZones(c)) as unknown as ZoneSceneView[],
      crew: await loadCrew(c),
      items: await agendaItems(c),
    }));
    const chartZone =
      q.zone !== undefined && state.zones.includes(q.zone) ? q.zone : (state.zones[0] ?? "");
    const event = await deps.tenants
      .event(request.headers.host, request.headers.cookie)
      .catch(() => null);
    const days = bandsOf(state.list.scenes, {
      timeZone: ctx.time_zone,
      items: state.items,
      zone: chartZone,
      ...chartSpan(event, now, ctx.time_zone),
    });
    const crew = state.crew !== null && state.crew.until > now ? state.crew : null;
    const writable = has(request, SETTINGS) && ctx.status !== "archived";
    const stored = state.list.scenes.find((s) => s.key === q.edit) ?? null;
    const edit = !writable ? null : (draft?.scene ?? (q.new === "1" ? blankScene() : stored));
    // The list names the kinds too, so they are read for every view; the layouts only for the
    // editor. Each answers null when its module is down, and the page keeps the stored words.
    const [kinds, layouts] = await Promise.all([
      deps.kinds?.(ctx.tenant_id).catch(() => null) ?? Promise.resolve(null),
      edit === null ? Promise.resolve(null) : deps.screen.layouts(ctx.tenant_id),
    ]);
    return page(request, reply, deps, {
      title: "Scenes",
      tab: "scenes",
      description: "Scenes change the screens by themselves as the day goes on.",
      body: scenesPageView({
        scenes: state.list.scenes,
        revision: state.list.revision,
        editRevision: draft?.revision,
        zones: state.zones,
        now: state.now,
        crew: crew === null ? null : { ...crew, until: crew.until.toISOString() },
        days,
        chartZone,
        edit,
        editNew: draft?.isNew ?? (q.new === "1" && stored === null),
        canWrite: writable,
        canTake: has(request, SCENES_TAKE) && ctx.status !== "archived",
        timeZone: ctx.time_zone,
        zoneName: await zoneNames(deps, request),
        kinds,
        layouts,
        done: q.done,
        error: draft?.error ?? q.error,
      }),
    });
  };

  pages.get<{ Querystring: Record<string, string | undefined> }>(
    "/scenes",
    { preHandler: pageNeeds(deps, READ) },
    (request, reply) => show(request, reply, request.query),
  );

  /** The editor's scene from its form: the stored one it edits, or a new one. */
  const fromForm = async (f: Raw) => {
    const { list, zones } = await deps.db.tenant(async (c) => ({
      list: await loadScenes(c),
      zones: await knownZones(c),
    }));
    const isNew = one(f.new) === "yes";
    const before = isNew ? blankScene() : list.scenes.find((s) => s.key === one(f.key));
    if (before === undefined) return null;
    // A layout stored for a zone the event no longer has keeps its picker, so it saves unchanged.
    const layoutZones = [...new Set([...zones, ...Object.keys(before.then.layouts)])];
    return { isNew, list, scene: sceneFromForm(f, before, layoutZones) };
  };

  // Adding or removing a reason without a script: the draft drawn again, nothing saved.
  pages.post("/scenes/draft", write, async (request, reply) => {
    const f = raw(request);
    const got = await fromForm(f);
    if (got === null) return back(reply, "scenes", "error", "That scene is gone: open it again.");
    const kinds = (await deps.kinds?.(tenantOf(request).tenant_id).catch(() => null)) ?? [];
    const scene = draftStep(
      f,
      got.scene,
      kinds.map((k) => k.key),
    );
    return show(
      request,
      reply,
      { edit: scene.key },
      { scene, isNew: got.isNew, revision: num(f.revision) },
    );
  });

  pages.post("/scenes/save", write, async (request, reply) => {
    const f = raw(request);
    const got = await fromForm(f);
    if (got === null) return back(reply, "scenes", "error", "That scene is gone: open it again.");
    const problem = formProblem(got.scene);
    if (problem !== null)
      return show(
        request,
        reply,
        { edit: got.scene.key },
        { ...got, revision: num(f.revision), error: problem },
      );
    let key = got.scene.key;
    const a = await putList(request, (scenes) => {
      if (got.isNew) {
        key = freeKey(scenes, got.scene.name);
        scenes.splice(insertAt(scenes), 0, { ...got.scene, key });
        return scenes;
      }
      const at = scenes.findIndex((s) => s.key === key);
      if (at < 0) return "That scene is gone: open it again.";
      scenes[at] = got.scene;
      return scenes;
    });
    if (a.status >= 400)
      return show(
        request,
        reply,
        { edit: key },
        { ...got, revision: num(f.revision), error: refusal(a) },
      );
    return reply.redirect(
      `${PREFIX}scenes?edit=${encodeURIComponent(key)}&done=${encodeURIComponent("Scene saved: every zone follows it at once.")}`,
      303,
    );
  });

  pages.post("/scenes/move", write, async (request, reply) => {
    const f = raw(request);
    const a = await putList(request, (scenes) => {
      const at = scenes.findIndex((s) => s.key === one(f.key));
      const to = at + (num(f.by) === -1 ? -1 : 1);
      if (at < 0 || to < 0 || to >= scenes.length) return "It cannot move that way.";
      const [s] = scenes.splice(at, 1);
      scenes.splice(to, 0, s as Scene);
      return scenes;
    });
    return a.status >= 400
      ? back(reply, "scenes", "error", refusal(a))
      : back(reply, "scenes", "done", "Order saved.");
  });

  pages.post("/scenes/delete", write, async (request, reply) => {
    const key = one(raw(request).key);
    const a = await putList(request, (scenes) => scenes.filter((s) => s.key !== key));
    return a.status >= 400
      ? back(reply, "scenes", "error", refusal(a))
      : back(reply, "scenes", "done", "Scene deleted.");
  });

  pages.post("/scenes/reset", write, async (request, reply) => {
    const a = await viaApi(pages, request, "POST", "/api/moments/scenes/reset", {
      revision: num(raw(request).revision),
    });
    return a.status >= 400
      ? back(reply, "scenes", "error", refusal(a))
      : back(reply, "scenes", "done", "The presets are back.");
  });

  pages.post<{ Params: { scene_key: string } }>(
    "/scenes/:scene_key/take",
    { preHandler: pageNeeds(deps, SCENES_TAKE) },
    async (request, reply) => {
      const from = one(raw(request).from) === "scenes" ? "scenes" : "on-air";
      const a = await viaApi(
        pages,
        request,
        "POST",
        `/api/moments/scenes/${encodeURIComponent(request.params.scene_key)}/take`,
        {},
      );
      if (a.status >= 400) return back(reply, from, "error", refusal(a));
      const crew = a.body.crew as { scene_key: string } | null;
      return back(
        reply,
        from,
        "done",
        crew === null ? "Back to the autopilot." : "On, on every zone.",
      );
    },
  );
}

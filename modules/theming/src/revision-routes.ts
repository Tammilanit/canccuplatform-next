/** Publish, restore, the history and the pinned read (contracts/theming.openapi.yaml, draft and revisions). */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ServiceForbidden, isTenantId, requireTenant, withTenant } from "@lanstage/kit";
import type {
  Bus,
  Logger,
  RightsChecker,
  SqlClient,
  StorageQuota,
  TenantResolver,
} from "@lanstage/kit";
import type { Audit } from "./audit.js";
import { hasError } from "./checks.js";
import type { Manifest } from "./checks.js";
import { assertFits } from "./fit-check.js";
import { StyleError } from "./css.js";
import type { Db } from "./db.js";
import { draftProblems, loadDraft, lockDraft, removeDraft } from "./drafts.js";
import type { FileStore } from "./files.js";
import {
  WRITE,
  actorOf,
  assertWritable,
  invalidRequest,
  needs,
  notFound,
  positiveInt,
  versionConflict,
} from "./http.js";
import { currentRevision, embedsDiffer, lockHistory, writeRevision } from "./publish.js";
import type { ProfileSource } from "./profile.js";
import { pruneQuietly } from "./retention.js";
import { fillTokens } from "./tokens.js";
import type { Published, PublishInput } from "./publish.js";
import { currentTheme, resolvedRevision } from "./theme.js";

export interface RevisionDeps {
  db: Db;
  files: FileStore;
  storage: StorageQuota;
  rights: RightsChecker;
  bus: Bus;
  audit: Audit;
  profile: ProfileSource;
  log: Logger;
}

const EMBEDS = "theming.embeds.write";

/** `{"<field>": <positive integer>}` and nothing else. */
function bodyInt(body: unknown, field: string): number {
  const b = body as Record<string, unknown> | null | undefined;
  const value = b?.[field];
  const extra = b !== null && typeof b === "object" && Object.keys(b).some((k) => k !== field);
  if (extra || !Number.isInteger(value) || (value as number) < 1) {
    throw invalidRequest(`The body is {"${field}": a positive integer}.`);
  }
  return value as number;
}

interface SummaryRow {
  revision: number;
  manifest: Manifest;
  published_at: Date;
  actor_user_id: string | null;
  restored_from: number | null;
  cloned_from: unknown;
  pinned: boolean;
}

const SUMMARY = `SELECT r.revision, r.manifest, r.published_at, r.actor_user_id, r.restored_from,
                        r.cloned_from, p.tenant_id IS NOT NULL AS pinned
                   FROM theming_revisions r
                   LEFT JOIN theming_pins p
                          ON r.revision IN (p.theme_revision, p.restores_revision)`;

/** RevisionSummary, and Revision with `manifest`. */
function revisionBody(row: SummaryRow, withManifest: boolean): Record<string, unknown> {
  return {
    revision: row.revision,
    name: row.manifest.name,
    mode: row.manifest.mode === "advanced" ? "advanced" : "simple",
    published_at: row.published_at.toISOString(),
    actor_user_id: row.actor_user_id,
    ...(row.restored_from === null ? {} : { restored_from: row.restored_from }),
    ...(row.cloned_from === null ? {} : { cloned_from: row.cloned_from }),
    pinned: row.pinned,
    ...(withManifest ? { manifest: row.manifest } : {}),
  };
}

async function oneRevision(c: SqlClient, revision: number): Promise<Record<string, unknown>> {
  const { rows } = await c.query(`${SUMMARY} WHERE r.revision = $1`, [revision]);
  const row = rows[0] as SummaryRow | undefined;
  if (row === undefined) throw notFound();
  return revisionBody(row, true);
}

/** RevisionList: the history newest first, below `before`; the Studio's history page reads it too. */
export async function revisionList(
  c: SqlClient,
  before: number | undefined,
  limit: number,
): Promise<{ current_revision: number; revisions: Record<string, unknown>[] }> {
  const { rows } = await c.query(
    `${SUMMARY} WHERE $1::integer IS NULL OR r.revision < $1 ORDER BY r.revision DESC LIMIT $2`,
    [before ?? null, limit],
  );
  return {
    current_revision: await currentRevision(c),
    revisions: (rows as unknown as SummaryRow[]).map((r) => revisionBody(r, false)),
  };
}

export function revisionRoutes(app: FastifyInstance, deps: RevisionDeps): void {
  const writer = { preHandler: needs(deps.rights, WRITE) };

  /** Publish or restore: the revision, its audit entry, then (after commit) its event. */
  async function publish(
    request: FastifyRequest,
    /** What would be published, read without locks; undefined when there is nothing (404 follows). */
    sourceOf: (c: SqlClient) => Promise<{ source: string; manifest: Manifest } | undefined>,
    write: (
      c: SqlClient,
      base: Omit<PublishInput, "manifest" | "source" | "restoredFrom">,
    ) => Promise<Published>,
  ): Promise<Record<string, unknown>> {
    const actor = actorOf(request);
    // Whoever changes embeds needs the embeds right as well, also through a publish or restore.
    // Checked before any lock: the check may call admin, which must never hold up the event's history.
    const embedsAllowed = await deps.db.tenant(async (c) => {
      const s = await sourceOf(c);
      return s !== undefined && embedsDiffer(c, s.source, s.manifest);
    });
    if (embedsAllowed) await deps.rights.check(request.headers.cookie, EMBEDS);
    const zeroTokens = fillTokens((await deps.profile(requireTenant())) ?? {});
    const [published, body] = await deps.db.tenant(async (c) => {
      const p = await write(c, { actor, embedsAllowed, zeroTokens });
      // Appended before commit, so no revision exists unaudited. The reverse can happen: if the
      // commit then fails, the log holds an entry for a number the next publish takes again.
      const restored =
        p.restoredFrom === null ? {} : { restored_from: { old: null, new: p.restoredFrom } };
      await deps.audit({
        tenant_id: requireTenant(),
        actor_user_id: actor,
        action: p.restoredFrom === null ? "theming.theme.published" : "theming.theme.restored",
        target: { type: "theme_revision", id: String(p.revision) },
        changes: {
          revision: { old: p.previous, new: p.revision },
          ...restored,
          ...(p.embeds === undefined ? {} : { embeds: p.embeds }),
        },
      });
      return [p, await oneRevision(c, p.revision)] as const;
    });
    // After commit: a lost event must not turn a committed revision into an error the client
    // retries (it would meet no_draft or a conflict). Surfaces still catch up through `current`.
    await deps.bus
      .publish(
        "theming.theme.published",
        {
          revision: published.revision,
          restored_from: published.restoredFrom,
          cloned_from: null,
          changed: published.changed,
          tokens_css_url: published.tokensCss,
          css_url: published.css,
          embed_color: published.embedColor,
          actor_user_id: actor,
        },
        { version: 1 },
      )
      .catch((err: unknown) => {
        deps.log.error({ err, revision: published.revision }, "theming.theme.published not sent");
      });
    // The new revision may push the oldest past the newest 20.
    await pruneQuietly(deps);
    return body;
  }

  app.post("/api/theming/draft/publish", writer, async (request, reply) => {
    assertWritable(request);
    const version = bodyInt(request.body, "draft_version");
    try {
      const fromDraft = async (c: SqlClient) => {
        const draft = await loadDraft(c);
        return draft && { source: "draft", manifest: draft.manifest };
      };
      const body = await publish(request, fromDraft, async (c, base) => {
        const draft = await lockDraft(c, version);
        // Checked again: the stored problems may come from an older module version.
        const problems = await draftProblems(c, deps.files, draft.manifest);
        if (hasError(problems)) throw new Invalid(problems);
        // After the errors: a draft that can never be published is not sent to the fit check.
        assertFits(draft);
        const current = await lockHistory(c);
        const p = await writeRevision(c, deps.files, current, {
          ...base,
          manifest: draft.manifest,
          source: "draft",
          restoredFrom: null,
        });
        await removeDraft(c);
        return p;
      });
      return await reply.status(201).send(body);
    } catch (err) {
      return invalid(reply, err, "The draft has errors; fix them first.");
    }
  });

  app.post<{ Params: { revision: string } }>(
    "/api/theming/revisions/:revision/restore",
    writer,
    async (request, reply) => {
      assertWritable(request);
      const from = positiveInt(request.params.revision, "revision") as number;
      const expected = bodyInt(request.body, "current_revision");
      const fromRevision = async (c: SqlClient) => {
        const { rows } = await c.query(
          `SELECT manifest FROM theming_revisions WHERE revision = $1`,
          [from],
        );
        const row = rows[0] as { manifest: Manifest } | undefined;
        return row && { source: `r:${from}`, manifest: row.manifest };
      };
      try {
        const body = await publish(request, fromRevision, async (c, base) => {
          const current = await lockHistory(c);
          const source = await fromRevision(c);
          if (source === undefined) throw notFound();
          if (current !== expected) throw versionConflict("theme");
          return writeRevision(c, deps.files, current, {
            ...base,
            manifest: source.manifest,
            source: `r:${from}`,
            restoredFrom: from,
          });
        });
        return await reply.status(201).send(body);
      } catch (err) {
        // A revision whose CSS or templates the checks of this version refuse.
        return invalid(reply, err, "The revision has errors under this version's checks.");
      }
    },
  );

  app.get<{ Querystring: { before?: string; limit?: string } }>(
    "/api/theming/revisions",
    writer,
    async (request) => {
      const before = positiveInt(request.query.before, "before");
      const limit = positiveInt(request.query.limit, "limit") ?? 20;
      if (limit > 100) throw invalidRequest("limit is at most 100.");
      return deps.db.tenant((c) => revisionList(c, before, limit));
    },
  );

  app.get<{ Params: { revision: string } }>(
    "/api/theming/revisions/:revision",
    writer,
    async (request) => {
      const revision = positiveInt(request.params.revision, "revision") as number;
      return deps.db.tenant((c) => oneRevision(c, revision));
    },
  );
}

/** A draft with errors: publish answers 422 with them, and the transaction writes nothing. */
class Invalid extends Error {
  constructor(readonly problems: unknown[]) {
    super("theme_invalid");
  }
}

/**
 * 422 `theme_invalid` for a draft with errors, or CSS or a template that does not compile (both
 * thrown before anything is written); any other error goes on.
 */
function invalid(reply: FastifyReply, err: unknown, message: string): FastifyReply {
  if (!(err instanceof Invalid) && !(err instanceof StyleError)) throw err;
  const problems = err instanceof Invalid ? err.problems : [err.problem];
  return reply.status(422).send({ error: { code: "theme_invalid", message, problems } });
}

export interface InternalDeps {
  db: Db;
  tenants: TenantResolver;
  profile: ProfileSource;
}

export function onlyScreen(request: FastifyRequest): void {
  if (request.service !== "screen")
    throw new ServiceForbidden(`module ${String(request.service)} may not call this`);
}

/** The bot reads the current theme too, for its embeds' colour (contracts/theming.md, L8). */
function onlyScreenOrBot(request: FastifyRequest): void {
  if (request.service !== "bot") onlyScreen(request);
}

/**
 * For the screen module's server, which draws the event's screens: the current theme in every
 * info-page mode, and a pinned revision (contracts/screen.md, Widgets and Pins).
 */
export function internalRoutes(app: FastifyInstance, deps: InternalDeps): void {
  // No info-page check: screen's container is no venue address and has no session, so the guests'
  // read would refuse it in `venue_only` and `sign_in`, and those screens would lose the event's look.
  app.get<{ Querystring: { tenant_id?: string } }>(
    "/internal/theming/current",
    async (request, reply) => {
      onlyScreenOrBot(request);
      const tenant = request.query.tenant_id;
      if (tenant === undefined || !isTenantId(tenant)) {
        throw invalidRequest("A tenant_id is required.");
      }
      if ((await deps.tenants.byId(tenant)) === null) throw notFound();
      // As the public read: screens switch on theming.theme.published, this read only catches up.
      void reply.header("cache-control", "no-cache");
      return withTenant(tenant, () => currentTheme(deps.db, deps.profile));
    },
  );

  app.get<{ Params: { revision: string }; Querystring: { tenant_id?: string } }>(
    "/internal/theming/revisions/:revision",
    async (request) => {
      onlyScreen(request);
      const revision = positiveInt(request.params.revision, "revision");
      const tenant = request.query.tenant_id;
      if (revision === undefined || tenant === undefined || !isTenantId(tenant)) {
        throw invalidRequest("A revision and a tenant_id are required.");
      }
      if ((await deps.tenants.byId(tenant)) === null) throw notFound();
      const theme = await withTenant(tenant, () =>
        deps.db.tenant((c) => resolvedRevision(c, revision)),
      );
      if (theme === undefined) throw notFound();
      return theme;
    },
  );
}

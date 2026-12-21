/** The tests' Postgres: the test database, a fresh schema on it, and the C-collated one beside it. */
import pg from "pg";
import { runMigrations } from "@lanstage/kit";
import { requireTestDatabase } from "@lanstage/kit/testing";
import { MIGRATIONS_DIR } from "../src/db.js";

/** Tests run only on a database named `*_test` (the harness refuses any other). */
export const DATABASE_URL = process.env.LANSTAGE_DATABASE_URL;

const TABLES = [
  "tournament_removed",
  "tournament_file_drops",
  "tournament_test_runs",
  "tournament_test_cleanups",
  "tournament_footage_settings",
  "tournament_footage",
  "tournament_dev_readings",
  "tournament_reads",
  "tournament_reader",
  "tournament_result_versions",
  "tournament_game_names",
  "tournament_sheets",
  "tournament_screens",
  "tournament_seen",
  "tournament_history",
  "tournament_photos",
  "tournament_finalists",
  "tournament_points",
  "tournament_matches",
  "tournament_join_requests",
  "tournament_interests",
  "tournament_registrations",
  "tournament_sessions",
  "tournament_tournaments",
  "tournament_idempotency",
  "tournament_outbox",
  "tournament_outbox_tenants",
  "tournament_tenants",
  "tournament_migrations",
];

export const TRUNCATE = `TRUNCATE ${TABLES.filter((t) => t !== "tournament_migrations").join(", ")}`;

/**
 * Makes the C-collated database `name`, or takes the one there. Two runs against one shared
 * Postgres may make it at once: the loser's "already exists" (42P04, or 23505 when both passed
 * the catalogue check) means it is there. One made by hand with another collation is refused,
 * or the #1021 tests would pass without testing C. The provider is named: on a cluster whose
 * default is `builtin`, the database made would otherwise be refused, and made again the same.
 */
export async function cDatabase(admin: pg.Client, name: string): Promise<void> {
  const made = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [name]);
  if (made.rowCount === 0)
    await admin
      .query(
        `CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER libc LOCALE 'C'`,
      )
      .catch((e: unknown) => {
        if (!["42P04", "23505"].includes((e as { code?: string }).code ?? "")) throw e;
      });
  const { rows } = await admin.query<{ datcollate: string; datlocprovider: string }>(
    `SELECT datcollate, datlocprovider FROM pg_database WHERE datname = $1`,
    [name],
  );
  const db = rows[0];
  if (db?.datcollate !== "C" || db.datlocprovider !== "c")
    throw new Error(
      `${name}'s collation is ${db?.datlocprovider ?? "?"}/${db?.datcollate ?? "?"}, not C: drop it, the tests make it again`,
    );
}

/**
 * The tests' database beside `*_test`, named `*_c_test`, whose default collation is C: there
 * Postgres's `lower()` leaves a non-ASCII letter as it is, so a name lowercased in JS and one
 * lowercased in SQL no longer meet (#1021). Made once, like the test database itself.
 */
async function cCollated(): Promise<string> {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  try {
    await requireTestDatabase(admin);
    const { rows } = await admin.query(
      `SELECT regexp_replace(current_database(), '_test$', '_c_test') AS name`,
    );
    const name = (rows[0] as { name: string }).name;
    await cDatabase(admin, name);
    const url = new URL(DATABASE_URL ?? "");
    url.pathname = `/${name}`;
    return url.toString();
  } finally {
    await admin.end();
  }
}

/** `collation: "C"` runs on the C-collated database (`cCollated`) instead of the test one. */
export async function freshDatabase(o: { collation?: "C" } = {}): Promise<pg.Pool> {
  const url = o.collation === "C" ? await cCollated() : DATABASE_URL;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    await requireTestDatabase(admin);
    await admin.query(`DROP TABLE IF EXISTS ${TABLES.join(", ")} CASCADE`);
    await runMigrations(admin, MIGRATIONS_DIR, { ledger: "tournament_migrations", lock: 11 });
  } finally {
    await admin.end();
  }
  return new pg.Pool({ connectionString: url, max: 20 });
}

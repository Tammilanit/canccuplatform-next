// The C-collated test database (#1021's tests run on it): made once, refused when it is not C, and
// made by two runs at once against one shared Postgres without either failing.
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DATABASE_URL, cDatabase } from "./database.js";

describe.skipIf(!DATABASE_URL)("the C-collated test database", () => {
  let admin: pg.Client;
  let base = "";
  const made: string[] = [];
  const named = (suffix: string) => {
    const name = `${base}_${suffix}_${String(process.pid)}_c_test`;
    made.push(name);
    return name;
  };
  const collation = async (name: string) =>
    (
      await admin.query<{ datcollate: string }>(
        `SELECT datcollate FROM pg_database WHERE datname = $1`,
        [name],
      )
    ).rows[0]?.datcollate;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: DATABASE_URL });
    await admin.connect();
    base = (await admin.query<{ db: string }>(`SELECT current_database() AS db`)).rows[0]?.db ?? "";
  });
  afterAll(async () => {
    for (const name of made) await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.end();
  });

  test("is made with the C collation and taken as it is the next time", async () => {
    const name = named("fresh");
    await cDatabase(admin, name);
    expect(await collation(name)).toBe("C");
    await cDatabase(admin, name);
    expect(await collation(name)).toBe("C");
  });

  // Postgres 17's builtin provider is on every server, where a locale such as en_US may not be
  // (#1416); its C is not libc's, so `lower()` is not what the #1021 tests mean by C.
  test("one made by another locale provider is refused, not used as if it were C", async () => {
    const name = named("other");
    await admin.query(
      `CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C' LOCALE 'C'`,
    );
    await expect(cDatabase(admin, name)).rejects.toThrow(/not C/);
  });

  test("two runs making it at once both go on", async () => {
    const name = named("race");
    const clients = [0, 1, 2, 3].map(() => new pg.Client({ connectionString: DATABASE_URL }));
    await Promise.all(clients.map((c) => c.connect()));
    try {
      await Promise.all(clients.map((c) => cDatabase(c, name)));
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
    expect(await collation(name)).toBe("C");
  });
});

/**
 * The privacy sweep's search (`findStoredValues`): skipped unless LANSTAGE_DATABASE_URL is set. It
 * reads the columns from information_schema, so a column added later is searched too.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findStoredValues, requireTestDatabase } from "../src/testing.js";

const url = process.env.LANSTAGE_DATABASE_URL;
const ROLE = "lanstage_kit_sweep_test";

describe.skipIf(!url)("findStoredValues", () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await requireTestDatabase(client);
    await client.query(`
      DROP TABLE IF EXISTS kit_sweep_people, kit_sweep_log, kitxsweep_other;
      CREATE TABLE kit_sweep_people (id integer, name text, tag varchar(40), code char(12), data jsonb, raw json, aliases text[]);
      CREATE TABLE kit_sweep_log (n integer, note text);
      CREATE TABLE kitxsweep_other (note text);
      INSERT INTO kit_sweep_people VALUES
        (4242, 'Nova Quill', 'u_nova', NULL, '{"people": [{"user_id": "u_nova"}]}', NULL, NULL),
        (1, 'Someone', NULL, 'u_nova', NULL, '{"by": "NOVA QUILL"}', '{x,u_nova}');
      INSERT INTO kit_sweep_log VALUES (4242, 'nothing here');
      INSERT INTO kitxsweep_other VALUES ('u_nova');
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${ROLE}') THEN
          CREATE ROLE ${ROLE} NOLOGIN;
        END IF;
      END $$;
      GRANT SELECT ON kit_sweep_people, kit_sweep_log TO ${ROLE};
    `);
  });

  afterAll(async () => {
    await client.query(`DROP TABLE IF EXISTS kit_sweep_people, kit_sweep_log, kitxsweep_other`);
    await client.end();
  });

  it("names each text, varchar, char, json, jsonb and array column holding a value, case-insensitively", async () => {
    const hits = await findStoredValues(client, {
      tablePrefix: "kit_sweep_",
      values: ["u_nova", "Nova Quill", "4242"],
    });
    expect(hits).toEqual([
      { table: "kit_sweep_people", column: "aliases", value: "u_nova", rows: 1 },
      { table: "kit_sweep_people", column: "code", value: "u_nova", rows: 1 },
      { table: "kit_sweep_people", column: "data", value: "u_nova", rows: 1 },
      { table: "kit_sweep_people", column: "name", value: "Nova Quill", rows: 1 },
      { table: "kit_sweep_people", column: "raw", value: "Nova Quill", rows: 1 },
      { table: "kit_sweep_people", column: "tag", value: "u_nova", rows: 1 },
    ]);
  });

  it("takes the prefix literally: its _ is no wildcard", async () => {
    const hits = await findStoredValues(client, { tablePrefix: "kit_sweep_", values: ["u_nova"] });
    expect(hits.map((h) => h.table)).not.toContain("kitxsweep_other");
  });

  it("finds nothing once the values are gone", async () => {
    const hits = await findStoredValues(client, {
      tablePrefix: "kit_sweep_",
      values: ["u_gone", "Gone Person"],
    });
    expect(hits).toEqual([]);
  });

  it("refuses an empty value, which every column would hold", async () => {
    await expect(
      findStoredValues(client, { tablePrefix: "kit_sweep_", values: ["u_nova", ""] }),
    ).rejects.toThrow(RangeError);
  });

  it("refuses a prefix that names no table, so a typo cannot pass", async () => {
    await expect(
      findStoredValues(client, { tablePrefix: "kit_swept_", values: ["u_nova"] }),
    ).rejects.toThrow(/no table/);
  });

  it("refuses a role that row-level security would hide rows from", async () => {
    await client.query(`SET ROLE ${ROLE}`);
    try {
      await expect(
        findStoredValues(client, { tablePrefix: "kit_sweep_", values: ["u_nova"] }),
      ).rejects.toThrow(/every row/);
    } finally {
      await client.query(`RESET ROLE`);
    }
  });
});

/**
 * The contract's `UserId` (contracts/theming.openapi.yaml) takes the ids a draft's `updated_by` and
 * a revision's `actor_user_id` carry: admin hands out `u_` and a UUID (#1657), and the old ids stay
 * valid. The tenants contract holds the same pattern (#1661).
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Contract {
  components: { schemas: { UserId: { pattern: string } } };
}
const read = (file: string) =>
  parse(readFileSync(new URL(`../../../contracts/${file}`, import.meta.url), "utf8")) as Contract;

const pattern = new RegExp(read("theming.openapi.yaml").components.schemas.UserId.pattern);

describe("the contract's UserId", () => {
  it("takes admin's UUID ids and the old ones", () => {
    for (const id of [`u_${randomUUID()}`, "u_123", "u_admin", `u_${"a".repeat(40)}`]) {
      expect(pattern.test(id), id).toBe(true);
    }
  });

  it("refuses what is no user id", () => {
    for (const id of ["123", "u_", "u_a b", "u_a/b", `u_${"a".repeat(65)}`, "x_abc"]) {
      expect(pattern.test(id), id).toBe(false);
    }
  });

  it("is the tenants contract's pattern", () => {
    expect(pattern.source).toBe(read("tenants.openapi.yaml").components.schemas.UserId.pattern);
  });
});

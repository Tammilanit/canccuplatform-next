// The new zone's key, made from its name in the form (#1706 point 7; static/studio-zone-key.js):
// lowercase, `_` between words, letters without their marks, a number when taken, and one that
// both screen's zone key and the run of show's accept.
import { describe, expect, it } from "vitest";
import { zoneKey } from "../static/studio-zone-key.js";
import { ZONE_KEY_RE } from "../src/zone-input.js";

/** contracts/agenda.openapi.yaml, ZoneKey: what the run of show takes for an item's zone. */
const AGENDA_ZONE_KEY = /^[a-z0-9_][a-z0-9_-]{0,31}$/;
const valid = (key: string) => ZONE_KEY_RE.test(key) && AGENDA_ZONE_KEY.test(key);

describe("a new zone's key from its name", () => {
  it("drops a letter's marks: Café is cafe", () => {
    expect(zoneKey("Café", [])).toBe("cafe");
    expect(zoneKey("Äänekoski Öljy Šaňa", [])).toBe("aanekoski_oljy_sana");
  });

  it("joins words with _, and gives a taken key the next number: Main hall twice", () => {
    expect(zoneKey("Main hall", ["entrance"])).toBe("main_hall");
    expect(zoneKey("Main hall", ["entrance", "main_hall"])).toBe("main_hall_2");
    expect(zoneKey("Main hall", ["main_hall", "main_hall_2"])).toBe("main_hall_3");
    expect(zoneKey("  Main -- hall!  ", [])).toBe("main_hall");
  });

  it("makes one of a name with no Latin letters", () => {
    expect(zoneKey("Сцена", [])).toBe("zone");
    expect(zoneKey("会場", ["zone"])).toBe("zone_2");
    expect(zoneKey("🎮🎮", ["zone", "zone_2"])).toBe("zone_3");
    expect(zoneKey("Б", [])).toBe("zone");
  });

  it("keeps a very long name's key at 32, also with its number", () => {
    const name = "The very long name of the hall at the far end of the venue";
    const key = zoneKey(name, []);
    expect(key).toBe("the_very_long_name_of_the_hall_a");
    expect(key).toHaveLength(32);
    const again = zoneKey(name, [key]);
    expect(again).toBe("the_very_long_name_of_the_hall_2");
    expect(valid(again)).toBe(true);
    // A cut that ends on a word's gap ends on the word, never on `_`.
    expect(zoneKey("Abcdefghij abcdefghij abcdefghij x", [])).toBe(
      "abcdefghij_abcdefghij_abcdefghij",
    );
    expect(zoneKey("Abcdefghij abcdefghij abcdefghi xy", [])).toBe(
      "abcdefghij_abcdefghij_abcdefghi",
    );
  });

  it("gives a one-letter name a key long enough, and keeps digits", () => {
    expect(zoneKey("A", [])).toBe("zone_a");
    expect(zoneKey("2", [])).toBe("zone_2");
    expect(zoneKey("Hall 2", [])).toBe("hall_2");
  });

  it("always answers a key both contracts accept", () => {
    const names = [
      "Café",
      "Main hall",
      "Сцена",
      "A",
      "_x_",
      "Ølbar & Æble",
      "Straße",
      "x".repeat(80),
    ];
    for (const name of names) {
      const first = zoneKey(name, []);
      expect(valid(first), `${name} → ${first}`).toBe(true);
      expect(valid(zoneKey(name, [first])), name).toBe(true);
    }
    expect(zoneKey("Ølbar & Æble", [])).toBe("olbar_aeble");
    expect(zoneKey("Straße", [])).toBe("strasse");
  });
});

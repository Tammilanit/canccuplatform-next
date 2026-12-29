/*
 * A new zone's key, made from its name in the Zones page's form (#1706): lowercase, `_` between
 * words, letters without their marks, a number when the key is taken, and one both screen's
 * `ZoneKey` (2 to 32, starting with a letter or digit) and the run of show's (`ZoneKey`, agenda)
 * accept, so an item can name the zone. A name with no Latin letter or digit is `zone`.
 */

const MAX = 32;
/** Letters that lose no mark but are written as others in a key. */
const SPELLED = { ß: "ss", æ: "ae", ø: "o", œ: "oe", ð: "d", þ: "th", ł: "l", đ: "d", ı: "i" };

const cut = (text, length) => text.slice(0, length).replace(/_+$/, "");

/** `name`'s key, the first of `name`, `name_2`, `name_3`, … not in `taken`. */
export function zoneKey(name, taken) {
  const words = String(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßæøœðþłđı]/g, (ch) => SPELLED[ch])
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const base = words === "" ? "zone" : words.length < 2 ? `zone_${words}` : cut(words, MAX);
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const end = `_${n}`;
    const key = `${cut(base, MAX - end.length)}${end}`;
    if (!used.has(key)) return key;
  }
}

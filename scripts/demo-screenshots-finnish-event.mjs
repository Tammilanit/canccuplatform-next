// The demo event in Finnish for the Finnish shots (#1604; the product owner, 2026-12-25): while
// they are taken, its programme (titles, places, descriptions), its zones' names, the ticker and
// the crew's latest message read in Finnish, so any English left in a Finnish shot is a text a page misses.
// Made-up names only. The kinds need nothing: a starter kind reads in the page's language by
// itself, and the organisers' own kinds stay as written. Everything is put back afterwards, so
// the English shots after it see the event as it was. Game, team and session names are the
// organisers' and players' own and stay as they are.
import { expect } from "../modules/screen/test/stack/client.mjs";
import { TICKER } from "../modules/screen/test/stack/fixture.mjs";
import { moments } from "./demo-screenshots-moments.mjs";

/** English → Finnish for the demo event's own words: the shots' run of show (schedule's ITEMS),
 * the dev seed's (modules/agenda's DEMO_RUN), their places and the zones. */
export const FINNISH = new Map([
  ["Board games corner", "Lautapelinurkka"],
  ["Dinner", "Illallinen"],
  ["Demo Game Cup, semis", "Demo Game Cup, välierät"],
  ["Demo Game Cup, final", "Demo Game Cup, finaali"],
  ["Movie night", "Elokuvailta"],
  ["Doors open", "Ovet aukeavat"],
  ["Tournament: group stage", "Turnaus: alkulohkot"],
  ["Pizza order", "Pizzatilaus"],
  ["Raffle", "Arvonta"],
  ["Breakfast", "Aamiainen"],
  ["Tournament: finals", "Turnaus: loppuottelut"],
  ["Closing ceremony", "Päättäjäiset"],
  ["Best of three. Watch it at the stage or on the main hall screen.", "Paras kolmesta. Katso lavalla tai pääsalin näytöltä."], // prettier-ignore
  ["Lounge", "Oleskelutila"],
  ["Café", "Kahvila"],
  ["Stage", "Lava"],
  ["Main stage", "Päälava"],
  ["Main entrance", "Pääovi"],
  ["Food table", "Ruokapöytä"],
  ["Main hall", "Pääsali"],
  ["Main", "Pääsali"],
  ["Entrance", "Sisäänkäynti"],
  // The run of show's items the screens count down to (now-seed's), the ticker's lines
  // (fixture.mjs, TICKER) and the handed states' own words: voice rooms, the pickup line.
  ["Pub quiz", "Pubivisa"],
  ["Demo Game Cup, grand final", "Demo Game Cup, suurfinaali"],
  ["Pizza orders close at 20:00", "Pizzatilaukset sulkeutuvat klo 20.00"],
  ["Lost and found at the info desk", "Löytötavarat infopisteellä"],
  ["Grand final on stage tonight", "Suurfinaali lavalla tänä iltana"],
  ["Lobby", "Aula"],
  ["Lobby 2", "Aula 2"],
  ["Match 3", "Ottelu 3"],
  ["Collect at the café", "Noutopiste: Kahvila"],
]);

/** The crew's message in Finnish, newer than the English one (demo-screenshots-now-seed.mjs). */
const MESSAGE = { title: "Palkintoarvonta lavalla", body: "Ota arpasi mukaan" };

const fields = ["title", "location", "description"];
const get = async (demo, path, what) => expect(await demo.call("GET", path), 200, what).body;

/** The programme's own items, quietly (`announce: false`): a cancelled item cannot be edited,
 * and a session's item is the tournament's (`managed_by`). */
async function programme(demo, done) {
  for (const item of (await get(demo, "/api/agenda/items", "the programme")).items) {
    if (item.managed_by || item.status === "cancelled") continue;
    const fi = Object.fromEntries(fields.flatMap((f) => (FINNISH.has(item[f]) ? [[f, FINNISH.get(item[f])]] : []))); // prettier-ignore
    if (Object.keys(fi).length === 0) continue;
    const edit = async (to, what) => {
      const { revision } = await get(demo, `/api/agenda/items/${item.id}`, "an item");
      const body = { revision, announce: false, ...to };
      expect(await demo.call("PATCH", `/api/agenda/items/${item.id}`, { body }), 200, what);
    };
    await edit(fi, `${item.title} in Finnish`);
    const back = Object.fromEntries(Object.keys(fi).map((f) => [f, item[f]]));
    done(() => edit(back, `${item.title} put back`));
  }
}

async function zones(demo, done) {
  for (const zone of (await get(demo, "/api/screen/zones", "the zones")).zones) {
    if (!FINNISH.has(zone.name)) continue;
    const rename = async (name) => {
      const now = await get(demo, `/api/screen/zones/${zone.key}`, "a zone");
      const put = await demo.call("PUT", `/api/screen/zones/${zone.key}`, { body: { ...now, name } }); // prettier-ignore
      expect(put, 200, `the zone ${zone.key} as ${name}`);
    };
    await rename(FINNISH.get(zone.name));
    done(() => rename(zone.name));
  }
}

async function message(demo, done) {
  const r = await moments("POST", "/api/moments/announcements", { ...MESSAGE, level: "info", channels: { screen: true }, duration_seconds: 900 }); // prettier-ignore
  if (r.status !== 201) throw new Error(`the crew's message in Finnish: HTTP ${r.status}`);
  done(async () => {
    const off = await moments("POST", `/api/moments/announcements/${r.body.id}/withdraw`, {});
    if (off.status !== 200) throw new Error(`withdrawing the Finnish message: HTTP ${off.status}`);
  });
}

/** The ticker's lines in Finnish, the shots' English ones (fixture.mjs) put back after. */
async function ticker(demo, done) {
  await demo.setTicker(TICKER.split(" · ").map((line) => FINNISH.get(line) ?? line).join(" · "));
  done(() => demo.setTicker(TICKER));
}

/** `fn` run on the demo event made Finnish, which is put back after, also when a step or `fn`
 * throws: each change is put back, newest first. */
export async function asFinnishEvent(demo, fn) {
  const backs = [];
  const done = (back) => backs.push(back);
  try {
    for (const step of [programme, zones, ticker, message]) await step(demo, done);
    return await fn();
  } finally {
    for (const back of backs.reverse()) await back();
  }
}

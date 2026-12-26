// The demo event in Finnish for the Finnish shots (#1604; the product owner, 2026-12-25): while
// they are taken, its programme (titles, places, descriptions), its zones' and screens' names, the
// ticker, the crew's latest message, the tournaments' names, the warm-up session's label, a
// rejected clip's reason, the crew's notes on a game and the menus' toppings read in Finnish, so
// any English left in a Finnish shot is a text a page misses (#1606). Made-up names only. The
// kinds need nothing: a starter kind reads in the page's language by itself, and the organisers'
// own kinds stay as written. Everything is put back afterwards, so the English shots after it see
// the event as it was. Game, team, player and pizza names are the organisers' and players' own
// and stay as they are.
import { expect } from "../modules/screen/test/stack/client.mjs";
import { TICKER } from "../modules/screen/test/stack/fixture.mjs";
import { moments } from "./demo-screenshots-moments.mjs";
import { api } from "./demo-screenshots-tournament-http.mjs";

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
  // The screens' stack fixture's day (modules/screen/test/stack/day.mjs).
  ["Opening ceremony", "Avajaiset"],
  ["Demo Game Cup, group stage", "Demo Game Cup, alkulohkot"],
  ["Demo Game Cup, grand final", "Demo Game Cup, suurfinaali"],
  ["Demo Game Cup, awards", "Demo Game Cup, palkintojenjako"],
  ["Pub quiz", "Pubivisa"],
  // The schedule's cancelled item, which cannot be edited: the schedule's pass puts it in Finnish.
  ["Cosplay", "Asukilpailu"],
  // The event's first tournament (modules/tournament's default) and a rejected clip's reason
  // (demo-screenshots-tournament.mjs).
  ["Tournament", "Turnaus"],
  ["Too blurry to read the score", "Liian epätarkka, tulosta ei saa luettua"],
  // The menus' toppings and what is on each pizza (events/demo/profile.yaml, the pizza shots).
  ["tomato, mozzarella", "tomaatti, mozzarella"],
  ["tomato, mozzarella, pepperoni", "tomaatti, mozzarella, pepperoni"],
  ["kebab, onion, chili", "kebab, sipuli, chili"],
  ["tomato, mushroom, pepper, olives", "tomaatti, herkkusieni, paprika, oliivit"],
  ["mushroom, mozzarella", "herkkusieni, mozzarella"],
  ["beef, béchamel", "naudanliha, béchamel"],
  ["truffle, mushroom, mozzarella", "tryffeli, herkkusieni, mozzarella"],
  ["mozzarella, rosemary", "mozzarella, rosmariini"],
  ["folded", "taitettu"],
  ["Ham", "Kinkku"],
  ["Pineapple", "Ananas"],
  ["Olives", "Oliivit"],
  // The run of show's items the screens count down to (now-seed's), the ticker's lines
  // (fixture.mjs, TICKER) and the handed states' own words: voice rooms, the pickup line.
  ["Pizza orders close at 20:00", "Pizzatilaukset sulkeutuvat klo 20.00"],
  ["Lost and found at the info desk", "Löytötavarat infopisteellä"],
  ["Grand final on stage tonight", "Suurfinaali lavalla tänä iltana"],
  ["Lobby", "Aula"],
  ["Lobby 2", "Aula 2"],
  ["Collect at the café", "Noutopiste: Kahvila"],
  // The shots' screens (modules/screen/test/stack/screens.mjs) and the demo event's warm-up
  // session (events/demo/tournament.yaml), whose name the handed states also write whole.
  ["Hall left", "Salin vasen"],
  ["Café TV", "Kahvilan näyttö"],
  ["Warm-up", "lämmittely"],
  ["Demo Game Warm-up", "Demo Game lämmittely"],
]);

/** The crew's notes on a game (demo-screenshots-games.mjs, -games-crew.mjs), in both languages. */
export const GAME_NOTE = {
  en: [
    "**Server:** pilots.example.org:27015",
    "Password: ask at the info desk",
    "",
    "Round 1 starts on the hour.",
    "- Team size 5",
    "- No voice chat in the lobby",
  ].join("\n"),
  fi: [
    "**Palvelin:** pilots.example.org:27015",
    "Salasana: kysy infotiskiltä",
    "",
    "Kierros 1 alkaa tasalta.",
    "- Joukkueen koko 5",
    "- Ei puhekanavaa aulassa",
  ].join("\n"),
};
export const RACING_NOTE = {
  en: "Server: racing.example.org:27015\nPassword: ask at the info desk\n\nRound 1 starts on the hour.",
  fi: "Palvelin: racing.example.org:27015\nSalasana: kysy infotiskiltä\n\nKierros 1 alkaa tasalta.",
};
export const KART_NOTE = { en: "Bring a controller.", fi: "Ota oma ohjain mukaan." };
const NOTES = new Map([GAME_NOTE, RACING_NOTE, KART_NOTE].map((n) => [n.en, n.fi]));
export const fi = (text) => FINNISH.get(text) ?? text;

/** The crew's message in Finnish, newer than the English one (demo-screenshots-now-seed.mjs). */
const MESSAGE = { title: "Palkintoarvonta lavalla", body: "Ota arpasi mukaan" };

const fields = ["title", "location", "description"];
const get = async (demo, path, what) => expect(await demo.call("GET", path), 200, what).body;
/** A module's list, or nothing when the module is off for the event or does not answer. */
async function list(demo, path, key) {
  const r = await demo.call("GET", path);
  return r.status === 200 ? r.body[key] : [];
}
/** A write through the tournament's client (a fresh idempotency key each), any 2xx. */
async function write(method, path, body, what) {
  const r = await api(method, path, body);
  if (r.status >= 300) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
}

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

/** The paired screens' names, which a screen's own frames (Identify, the test pattern) show. */
async function devices(demo, done) {
  for (const d of await list(demo, "/api/screen/devices", "devices")) {
    if (!FINNISH.has(d.name)) continue;
    const rename = async (name) => expect(await demo.call("PATCH", `/api/screen/devices/${d.id}`, { body: { name } }), 200, `the screen as ${name}`); // prettier-ignore
    await rename(FINNISH.get(d.name));
    done(() => rename(d.name));
  }
}

/** The sessions' own labels ("Warm-up"): a session's name is its game's and its label. */
async function sessions(demo, done) {
  for (const s of await list(demo, "/api/tournament/sessions", "sessions")) {
    if (!FINNISH.has(s.label)) continue;
    const relabel = (label) => write("PATCH", `/api/tournament/sessions/${s.id}`, { label }, `the session as ${label}`); // prettier-ignore
    await relabel(FINNISH.get(s.label));
    done(() => relabel(s.label));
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

async function tournaments(demo, done) {
  for (const t of await list(demo, "/api/tournament/tournaments", "tournaments")) {
    if (!FINNISH.has(t.name)) continue;
    const rename = (name) => write("PATCH", `/api/tournament/tournaments/${t.id}`, { name }, `the tournament as ${name}`); // prettier-ignore
    await rename(FINNISH.get(t.name));
    done(() => rename(t.name));
  }
}

async function rejected(demo, done) {
  for (const f of await list(demo, "/api/tournament/footage?state=rejected", "footage")) {
    if (!FINNISH.has(f.reason)) continue;
    const reject = (reason) => write("PUT", `/api/tournament/footage/${f.id}`, { state: "rejected", reason }, `the reason as ${reason}`); // prettier-ignore
    await reject(FINNISH.get(f.reason));
    done(() => reject(f.reason));
  }
}

async function notes(demo, done) {
  for (const g of await list(demo, "/api/games/catalogue", "games")) {
    if (!g.has_note) continue;
    const { note } = await get(demo, `/api/games/catalogue/${g.id}/note`, "a game's note");
    if (!NOTES.has(note)) continue;
    const save = (text) => write("PUT", `/api/games/catalogue/${g.id}/note`, { note: text }, `${g.name}'s note`); // prettier-ignore
    await save(NOTES.get(note));
    done(() => save(note));
  }
}

/** A menu as `PUT …/menu` takes it, from the menu a pizzeria's answer carries, with what is on
 * each pizza and the toppings' names by `say`; a pizza's own name stays. */
export function menuBody(menu, say) {
  const line = (e, name = e.name) => ({ name, description: e.description === null ? null : say(e.description), price: e.price_cents }); // prettier-ignore
  return {
    items: menu.items.map((i) => ({ number: i.number, ...line(i), ...(i.category ? { category: i.category } : {}) })), // prettier-ignore
    base: menu.base === null ? null : { ...line(menu.base), included_toppings: menu.base.included_toppings, extra_topping_price: menu.base.extra_topping_cents }, // prettier-ignore
    toppings: menu.toppings.map((t) => ({ ...line(t, say(t.name)), tier: t.tier })),
  };
}

async function menus(demo, done) {
  for (const { id } of await list(demo, "/api/pizza/pizzerias", "pizzerias")) {
    const p = await get(demo, `/api/pizza/pizzerias/${id}`, "a pizzeria");
    const put = (body, what) => write("PUT", `/api/pizza/pizzerias/${id}/menu`, body, `${p.name}'s menu ${what}`); // prettier-ignore
    const finnish = menuBody(p.menu, fi);
    if (JSON.stringify(finnish) === JSON.stringify(menuBody(p.menu, (t) => t))) continue;
    await put(finnish, "in Finnish");
    done(() => put(menuBody(p.menu, (t) => t), "put back"));
  }
}

/** `fn` run on the demo event made Finnish, which is put back after, also when a step or `fn`
 * throws: each change is put back, newest first. */
export async function asFinnishEvent(demo, fn) {
  const backs = [];
  const done = (back) => backs.push(back);
  try {
    for (const step of [programme, zones, devices, ticker, message, tournaments, sessions, rejected, notes, menus]) await step(demo, done); // prettier-ignore
    return await fn();
  } finally {
    for (const back of backs.reverse()) await back();
  }
}

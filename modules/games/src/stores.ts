/**
 * Store links (contracts/games.md, Links and notes): from the list's `third_party_skus`, only
 * where the store's link form resolves to a real page. Checked on 2026-12-18 against real and
 * made-up ids: Steam's app page, Xbox's store page (also for Discord's `microsoft` skus) and
 * Google Play's details page resolve, and answer 404 for an id that is not there. Epic's skus are
 * namespaces or code names, not the page's slug, so no form gives a page; Ubisoft and Battle.net
 * have no page form for their ids. Those are not built.
 */
export interface StoreLink {
  store: string;
  url: string;
}

/** The stores an organiser's own link may name (contracts/games.openapi.yaml, StoreLink). */
export const STORES = [
  "steam",
  "xbox",
  "google_play",
  "epic",
  "gog",
  "battle_net",
  "ubisoft",
  "other",
];

const FORMS: { store: string; from: string[]; id: RegExp; url: (id: string) => string }[] = [
  {
    store: "xbox",
    from: ["xbox", "microsoft"],
    id: /^[0-9A-Z]{12}$/,
    url: (id) => `https://www.xbox.com/games/store/x/${id}`,
  },
  {
    store: "google_play",
    from: ["google_play"],
    id: /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/,
    url: (id) => `https://play.google.com/store/apps/details?id=${id}`,
  },
];

const skuId = (s: Record<string, unknown>): string | null => {
  const v = s.id ?? s.sku;
  return typeof v === "string" ? v.trim() : null;
};

/** One link per store: Steam from the game's Steam id, then the others from the list's skus. */
export function listStoreLinks(steam: string | undefined, skus: unknown[] | null): StoreLink[] {
  const out: StoreLink[] = [];
  if (steam !== undefined && /^[0-9]{1,10}$/.test(steam)) {
    out.push({ store: "steam", url: `https://store.steampowered.com/app/${steam}` });
  }
  for (const form of FORMS) {
    for (const raw of skus ?? []) {
      if (typeof raw !== "object" || raw === null) continue;
      const s = raw as Record<string, unknown>;
      const id = skuId(s);
      if (!form.from.includes(String(s.distributor)) || id === null || !form.id.test(id)) continue;
      out.push({ store: form.store, url: form.url(id) });
      break;
    }
  }
  return out;
}

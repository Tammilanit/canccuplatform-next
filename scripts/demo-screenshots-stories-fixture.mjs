// What the storyboards' shots (scripts/demo-screenshots-stories.mjs) add to the demo event and
// undo after: run-of-show items and the demo film (`made`), the item a preset's test-fire takes,
// and Premiere set up with the film and reset.
import { readFileSync } from "node:fs";
import { moments } from "./demo-screenshots-moments.mjs";
import { FILM } from "./demo-screenshots-stories-pages.mjs";

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const ok = (r, status, what) => {
  if (r.status !== status)
    throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

/** What the run adds to the demo event, and undoes after. */
export function made(demo) {
  const items = [];
  const assets = [];
  return {
    async item(title, kind, fromMinutes, minutes, location) {
      const body = {
        title,
        kind,
        ...(location === null ? {} : { location }),
        visibility: "public",
        starts_at: iso(Date.now() + fromMinutes * 60_000),
        ends_at: iso(Date.now() + (fromMinutes + minutes) * 60_000),
      };
      const item = ok(
        await demo.call("POST", "/api/agenda/items", { body }),
        201,
        `adding ${title}`,
      );
      items.push(item);
      return item;
    },
    async film() {
      const boundary = "lanstage-premiere-shot";
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="demo-film.mp4"\r\n` +
            "content-type: application/octet-stream\r\n\r\n",
        ),
        readFileSync(FILM),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const type = `multipart/form-data; boundary=${boundary}`;
      const asset = ok(
        await demo.call("POST", "/api/screen/assets", { body, type }),
        201,
        "uploading the demo film",
      );
      assets.push(asset.id);
      return asset;
    },
    async undo() {
      for (const { id, revision } of items.splice(0))
        await demo.call(
          "DELETE",
          `/api/agenda/items/${id}?revision=${revision}`,
        );
      for (const id of assets.splice(0))
        await demo.call("DELETE", `/api/screen/assets/${id}`);
    },
  };
}

/** The item a preset's test-fire takes: the fixture's next one of the kind, or one made here. */
export async function itemsFor(demo, quiet) {
  const { items } = ok(
    await demo.call("GET", "/api/agenda/items"),
    200,
    "the run of show",
  );
  const now = Date.now();
  const ahead = items
    .filter((i) => i.status === "scheduled" && i.visibility === "public")
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const next = (kind) =>
    ahead.find((i) => i.kind === kind && Date.parse(i.starts_at) > now) ??
    ahead.find((i) => i.kind === kind);
  return (pick) =>
    pick === undefined
      ? null
      : pick === "quiet"
        ? quiet
        : pick === "any"
          ? (next("activity") ?? ahead[0])
          : next(pick);
}

/** Premiere on the demo event: its kind, an item, the film in its video step, an after-card. */
export async function setUpPremiere(demo, add) {
  const kind = await demo.call("PUT", "/api/agenda/kinds/premiere", {
    body: { name: "Premiere" },
  });
  if (kind.status !== 200 && kind.status !== 201 && kind.status !== 409)
    ok(kind, 201, "adding the kind premiere");
  const item = await add.item(
    "Demo Event: the film",
    "premiere",
    180,
    30,
    "Main hall",
  );
  const film = await add.film();
  const doc = ok(
    await moments("GET", "/api/moments/storyboards"),
    200,
    "the storyboards",
  );
  const stories = doc.stories.map((s) => {
    if (s.key !== "premiere") return s;
    const [countdown, video, after] = s.round.steps;
    return {
      ...s,
      enabled: true,
      round: {
        ...s.round,
        steps: [
          countdown,
          { ...video, content: { asset_id: film.id } },
          {
            ...after,
            content: { ...after.content, subtitle: "Again at 21:00 on Stage" },
          },
        ],
      },
    };
  });
  ok(
    await moments("PUT", "/api/moments/storyboards", {
      stories,
      revision: doc.revision,
    }),
    200,
    "turning Premiere on with the demo film",
  );
  return item;
}

export async function resetPremiere() {
  const doc = await moments("GET", "/api/moments/storyboards");
  if (doc.status !== 200) return;
  await moments("POST", "/api/moments/storyboards/reset", {
    key: "premiere",
    revision: doc.body.revision,
  });
}

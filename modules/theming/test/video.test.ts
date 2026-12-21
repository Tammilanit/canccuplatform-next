/**
 * Video backgrounds (contracts/theming.md, The theme package and The two backgrounds; plan
 * issue-784 D19): MP4 and WebM by content, at most 20 MB and one a theme, served like images, and
 * a video backdrop only over its picture, which is its poster.
 */
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { defaultManifest } from "../src/drafts.js";
import { sendFile } from "../src/routes.js";
import { schemaErrors } from "../src/schema.js";
import { checkUpload } from "../src/uploads.js";
import { draftFiles, png } from "./drafting.js";
import type { DraftBody } from "./drafting.js";
import { mp4, webm } from "./videos.js";
import { DATABASE_URL, get, send } from "./helpers.js";

const MB = 1024 * 1024;
const codeOf = (c: Awaited<ReturnType<typeof checkUpload>>): string | undefined =>
  c.ok ? undefined : c.problem.code;

describe("a range past a file's end", () => {
  it("is an empty 416 that no cache keeps and that names no type, even for a revision's file", async () => {
    const app = Fastify();
    app.get("/f", (_request, reply) =>
      sendFile(reply, "a.mp4", mp4(), "public, max-age=31536000, immutable"),
    );
    const res = await app.inject({ url: "/f", headers: { range: "bytes=999999-" } });
    expect(res.statusCode).toBe(416);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-type"]).toBeUndefined();
    expect(res.headers["content-disposition"]).toBeUndefined();
    expect(res.headers["content-range"]).toBe(`bytes */${mp4().length}`);
    await app.close();
  });
});

describe("a video upload", () => {
  it("takes an MP4 or a WebM by its content", async () => {
    const a = await checkUpload("videos/loop.mp4", mp4());
    expect(a.ok && a.ext).toBe("mp4");
    const b = await checkUpload("videos/loop.webm", webm());
    expect(b.ok && b.ext).toBe("webm");
  });

  it("refuses HTML named .mp4, a WebM named .mp4 and another brand", async () => {
    expect(codeOf(await checkUpload("videos/x.mp4", Buffer.from("<html><script>1</script>")))).toBe(
      "file_type",
    );
    expect(codeOf(await checkUpload("videos/x.mp4", webm()))).toBe("file_type");
    const qt = mp4();
    qt.write("qt  ", 8, "latin1");
    qt.write("qt  qt  ", 16, "latin1");
    expect(codeOf(await checkUpload("videos/x.mp4", qt))).toBe("file_type");
    expect(codeOf(await checkUpload("videos/x.mov", mp4()))).toBe("file_type");
  });

  it("refuses 20 MB and a byte", async () => {
    expect((await checkUpload("videos/x.mp4", mp4(20 * MB - 32))).ok).toBe(true);
    expect(codeOf(await checkUpload("videos/x.mp4", mp4(20 * MB - 31)))).toBe("file_too_large");
  });

  it("needs the picture as the video's poster", () => {
    const manifest = (backdrop: Record<string, unknown>) => ({
      ...defaultManifest(),
      brand: { primary: "#3ddcff", accent: "#b98cff", scheme: "dark", backdrop },
    });
    expect(schemaErrors(manifest({ video: "videos/loop.mp4" })).length).toBeGreaterThan(0);
    expect(schemaErrors(manifest({ video: "videos/loop.mp4", image: "images/still.png" }))).toEqual(
      [],
    );
    expect(schemaErrors(manifest({ video: "images/loop.mp4", image: "images/still.png" })).length)
      .toBeGreaterThan(0); // prettier-ignore
  });
});

describe.skipIf(!DATABASE_URL)("a video in the draft", () => {
  const t = draftFiles();

  it("takes one video, keeps the mode, and makes a second a problem", async () => {
    const fresh = await t.fresh();
    const one = await t.put("videos/a.mp4", fresh.draft_version, mp4());
    expect(one.statusCode).toBe(200);
    expect(one.json<DraftBody>().mode).toBe("simple");
    expect(one.json<DraftBody>().problems).toEqual([]);
    const two = await t.put("videos/b.webm", one.json<DraftBody>().draft_version, webm());
    expect(two.json<DraftBody>().problems).toContainEqual(
      expect.objectContaining({ severity: "error", code: "file_too_large", path: "videos/b.webm" }),
    );
  });

  it("takes a video of 20 MB, above the 5 MB of other files", async () => {
    const fresh = await t.fresh();
    const big = await t.put("videos/a.mp4", fresh.draft_version, mp4(20 * MB - 32));
    expect(big.statusCode).toBe(200);
    expect(big.json<DraftBody>().problems).toEqual([]);
    const image = await t.put("images/x.png", big.json<DraftBody>().draft_version, mp4(6 * MB));
    expect(image.statusCode).toBe(413);
  });

  it("serves it with nosniff, same-origin CORP and inline, and sets it as the backdrop", async () => {
    const fresh = await t.fresh();
    const video = await t.put("videos/a.mp4", fresh.draft_version, mp4());
    const still = await t.put(
      "images/still.png",
      video.json<DraftBody>().draft_version,
      await png("#223344", 16),
    );
    const name = await t.fileAt("videos/a.mp4");
    expect(name).toMatch(/^[0-9a-f]{64}\.mp4$/);
    const res = await get(t.h, `/theming/draft/${name}`, { session: "admin" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("video/mp4");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(res.headers["content-disposition"]).toBe("inline");

    const brand = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: still.json<DraftBody>().draft_version,
      primary: "#3ddcff",
      accent: "#b98cff",
      scheme: "dark",
    });
    const parts = await send(t.h, "PATCH", "/api/theming/draft/parts", {
      draft_version: brand.json<{ draft: DraftBody }>().draft.draft_version,
      backdrop_image: "images/still.png",
      backdrop_video: "videos/a.mp4",
    });
    expect(parts.statusCode).toBe(200);
    const set = parts.json<DraftBody & { manifest: { brand: { backdrop: unknown } } }>();
    expect(set.manifest.brand.backdrop).toEqual({
      image: "images/still.png",
      video: "videos/a.mp4",
    });
    expect(set.problems.filter((p) => p.severity === "error")).toEqual([]);
    const published = await send(t.h, "POST", "/api/theming/draft/publish", {
      draft_version: set.draft_version,
    });
    expect(published.statusCode).toBe(201);
    const current = await get(t.h, "/api/theming/current", { session: "admin" });
    const backdrop = current.json<{ backdrop: { video_url?: string; image_url?: string } }>()
      .backdrop;
    expect(backdrop.video_url).toBe(`/theming/a/${name}`);
    expect(backdrop.image_url).toMatch(/^\/theming\/a\/[0-9a-f]{64}\.png$/);
    const served = await get(t.h, backdrop.video_url ?? "");
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("video/mp4");
  });

  it("refuses a video backdrop without its picture", async () => {
    const fresh = await t.fresh();
    const video = await t.put("videos/a.mp4", fresh.draft_version, mp4());
    const brand = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: video.json<DraftBody>().draft_version,
      primary: "#3ddcff",
      accent: "#b98cff",
      scheme: "dark",
    });
    const parts = await send(t.h, "PATCH", "/api/theming/draft/parts", {
      draft_version: brand.json<{ draft: DraftBody }>().draft.draft_version,
      backdrop_video: "videos/a.mp4",
    });
    expect(parts.statusCode).toBe(200);
    expect(parts.json<DraftBody>().problems).toContainEqual(
      expect.objectContaining({ severity: "error", code: "schema" }),
    );
  });
  it("keeps the video when Make it yours saves the same picture without naming it", async () => {
    const fresh = await t.fresh();
    const video = await t.put("videos/a.mp4", fresh.draft_version, mp4());
    const still = await t.put(
      "images/still.png",
      video.json<DraftBody>().draft_version,
      await png("#223344", 16),
    );
    const brand = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: still.json<DraftBody>().draft_version,
      primary: "#3ddcff",
      accent: "#b98cff",
      scheme: "dark",
    });
    const parts = await send(t.h, "PATCH", "/api/theming/draft/parts", {
      draft_version: brand.json<{ draft: DraftBody }>().draft.draft_version,
      backdrop_image: "images/still.png",
      backdrop_video: "videos/a.mp4",
    });
    // The shape of the Make it yours form (studio-form.js): a backdrop without `video`.
    const saved = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: parts.json<DraftBody>().draft_version,
      primary: "#ff3d81",
      accent: "#b98cff",
      scheme: "dark",
      backdrop: {
        looks: ["glows"],
        game_art: true,
        daylight: false,
        hype: true,
        image: "images/still.png",
      },
    });
    expect(saved.statusCode).toBe(200);
    const after = saved.json<{
      draft: { manifest: { brand: { backdrop: Record<string, unknown> } } };
    }>();
    expect(after.draft.manifest.brand.backdrop.video).toBe("videos/a.mp4");
    expect(after.draft.manifest.brand.backdrop.image).toBe("images/still.png");
  });

  it("drops a kept video whose file the draft no longer holds, as Make it yours saves", async () => {
    const fresh = await t.fresh();
    const video = await t.put("videos/a.mp4", fresh.draft_version, mp4());
    const still = await t.put(
      "images/still.png",
      video.json<DraftBody>().draft_version,
      await png("#223344", 16),
    );
    const brand = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: still.json<DraftBody>().draft_version,
      primary: "#3ddcff",
      accent: "#b98cff",
      scheme: "dark",
    });
    const parts = await send(t.h, "PATCH", "/api/theming/draft/parts", {
      draft_version: brand.json<{ draft: DraftBody }>().draft.draft_version,
      backdrop_image: "images/still.png",
      backdrop_video: "videos/a.mp4",
    });
    const gone = await t.remove("videos/a.mp4", parts.json<DraftBody>().draft_version);
    expect(gone.statusCode).toBe(200);
    const saved = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: gone.json<DraftBody>().draft_version,
      primary: "#ff3d81",
      accent: "#b98cff",
      scheme: "dark",
      backdrop: {
        looks: ["glows"],
        game_art: true,
        daylight: true,
        hype: true,
        image: "images/still.png",
      },
    });
    expect(saved.statusCode).toBe(200);
    const after = saved.json<{
      draft: DraftBody & { manifest: { brand: { backdrop: Record<string, unknown> } } };
    }>().draft;
    expect(after.manifest.brand.backdrop).not.toHaveProperty("video");
    expect(after.manifest.brand.backdrop.image).toBe("images/still.png");
    expect(after.problems.filter((p) => p.severity === "error")).toEqual([]);
  });

  it("answers a byte range of a video with 206, as Safari and iOS need to play it", async () => {
    const fresh = await t.fresh();
    const bytes = mp4();
    expect((await t.put("videos/a.mp4", fresh.draft_version, bytes)).statusCode).toBe(200);
    const url = `/theming/draft/${await t.fileAt("videos/a.mp4")}`;
    const whole = await get(t.h, url, { session: "admin" });
    expect(whole.statusCode).toBe(200);
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    const part = await get(t.h, url, { session: "admin" }, { range: "bytes=4-11" });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 4-11/${bytes.length}`);
    expect(part.headers["content-type"]).toBe("video/mp4");
    expect(part.rawPayload).toEqual(bytes.subarray(4, 12));
    const tail = await get(t.h, url, { session: "admin" }, { range: "bytes=-6" });
    expect(tail.statusCode).toBe(206);
    expect(tail.rawPayload).toEqual(bytes.subarray(bytes.length - 6));
    const open = await get(t.h, url, { session: "admin" }, { range: `bytes=${bytes.length - 2}-` });
    expect(open.rawPayload).toEqual(bytes.subarray(bytes.length - 2));
    const beyond = await get(t.h, url, { session: "admin" }, { range: `bytes=${bytes.length}-` });
    expect(beyond.statusCode).toBe(416);
    expect(beyond.headers["content-range"]).toBe(`bytes */${bytes.length}`);
    // An empty answer no cache keeps for the file's address, and none that calls itself the video.
    expect(beyond.headers["cache-control"]).toBe("no-store");
    expect(beyond.headers["content-type"]).toBeUndefined();
    expect(beyond.headers["content-disposition"]).toBeUndefined();
    expect(beyond.rawPayload.length).toBe(0);
    // Several ranges at once are answered whole, which a client must accept.
    const many = await get(t.h, url, { session: "admin" }, { range: "bytes=0-1,4-5" });
    expect(many.statusCode).toBe(200);
    expect(many.rawPayload).toEqual(bytes);
  });
});

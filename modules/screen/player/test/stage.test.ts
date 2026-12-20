// @vitest-environment happy-dom
// The two backgrounds on the device (contracts/theming.md, The two backgrounds): the stage's
// classes and art at each level and over time, the card's art and veil, and the Pulse hero.
import { describe, expect, it } from "vitest";
import { StageLayer, mountBehindStage, stageLook } from "../src/stage.js";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";
import { drawWidget } from "../src/widget.js";

const T0 = Date.parse("2026-03-14T21:10:30Z");
const ART = `/api/screen/art/${"a".repeat(64)}.webp`;
const stage = {
  phase: "peak",
  kind: "tournament",
  tint: { until: new Date(T0 + 30_000).toISOString(), art: { url: ART, scrim: 0.7 } },
};

describe("the stage", () => {
  it("wears the kind and phase always, and a box's tint with its art only at lively and party", () => {
    expect(stageLook(stage, "lively", T0)).toEqual({
      classes: [
        "lanstage-stage",
        "lanstage-stage--kind-tournament",
        "lanstage-stage--phase-peak",
        "lanstage-stage--tinted",
        "lanstage-stage--art",
      ],
      art: { url: ART, scrim: 0.7 },
    });
    expect(stageLook(stage, "party", T0).art).not.toBeNull();
    for (const level of ["none", "calm"] as const) {
      expect(stageLook(stage, level, T0)).toEqual({
        classes: [
          "lanstage-stage",
          "lanstage-stage--kind-tournament",
          "lanstage-stage--phase-peak",
        ],
        art: null,
      });
    }
  });

  it("ends the tint at its until by the screen's own clock", () => {
    expect(stageLook(stage, "lively", T0 + 29_999).classes).toContain("lanstage-stage--tinted");
    expect(stageLook(stage, "lively", T0 + 30_000).classes).not.toContain("lanstage-stage--tinted");
  });

  it("keeps the tint's colours without art, and refuses art from anywhere else", () => {
    const noArt = { ...stage, tint: { ...stage.tint, art: null } };
    expect(stageLook(noArt, "lively", T0).classes).toContain("lanstage-stage--tinted");
    expect(stageLook(noArt, "lively", T0).art).toBeNull();
    const elsewhere = { ...stage, tint: { ...stage.tint, art: { url: "https://x.example/a.webp", scrim: 0.7 } } };
    expect(stageLook(elsewhere, "lively", T0).classes).not.toContain("lanstage-stage--art");
  }); // prettier-ignore

  it("leaves a class out for a key no class may carry, and draws only glows for an older server", () => {
    expect(stageLook({ kind: "a b", phase: "Peak" }, "lively", T0).classes).toEqual([
      "lanstage-stage",
    ]);
    expect(stageLook(undefined, "party", T0).classes).toEqual(["lanstage-stage"]);
  });

  it("puts one stage with its eleven layers first in the body, and sets the art and scrim", () => {
    const layer = new StageLayer(document.body);
    document.body.append(document.createElement("main"));
    layer.apply(stage, "lively", T0);
    layer.apply(stage, "lively", T0 + 1000);
    const el = document.body.firstElementChild as HTMLElement;
    expect(document.querySelectorAll(".lanstage-stage")).toHaveLength(1);
    expect([...el.children].map((c) => c.className)).toEqual(
      [
        "look",
        "backdrop",
        "glow",
        "heat",
        "daylight",
        "game",
        "art",
        "kind",
        "phase",
        "tint",
        "scrim",
      ].map((l) => `lanstage-stage__${l}`),
    );
    expect(el.querySelector<HTMLElement>(".lanstage-stage__art")?.style.backgroundImage).toContain(
      ART,
    );
    expect(el.style.getPropertyValue("--lanstage-stage-scrim")).toBe("0.7");
    expect(el.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("the theme's own picture (theming.md, The two backgrounds)", () => {
  const PICTURE = `/theming/a/${"b".repeat(64)}.webp`;
  const fresh = (): { root: HTMLElement; layer: StageLayer } => {
    const root = document.createElement("div");
    return { root, layer: new StageLayer(root) };
  };
  const stageOf = (root: HTMLElement): HTMLElement => root.firstElementChild as HTMLElement;

  it("draws it in the bottom layer under the scrim at every level", () => {
    for (const level of ["none", "calm", "lively", "party"] as const) {
      const { root, layer } = fresh();
      layer.apply(undefined, level, T0, { image_url: PICTURE, scrim: 0.8 });
      const el = stageOf(root);
      expect(el.classList.contains("lanstage-stage--backdrop"), level).toBe(true);
      expect(el.querySelector<HTMLElement>(".lanstage-stage__backdrop")?.style.backgroundImage).toContain(PICTURE);
      expect(el.style.getPropertyValue("--lanstage-stage-scrim")).toBe("0.8");
    }
  }); // prettier-ignore

  it("keeps the larger scrim while a box's art shows too", () => {
    const { root, layer } = fresh();
    layer.apply(stage, "lively", T0, { image_url: PICTURE, scrim: 0.6 });
    expect(stageOf(root).style.getPropertyValue("--lanstage-stage-scrim")).toBe("0.7");
    layer.apply(stage, "lively", T0, { image_url: PICTURE, scrim: 0.9 });
    expect(stageOf(root).style.getPropertyValue("--lanstage-stage-scrim")).toBe("0.9");
  });

  it("draws none without a picture, for a picture from anywhere else, or without its scrim", () => {
    for (const backdrop of [
      undefined,
      { looks: ["glows"] },
      { image_url: "https://x.example/a.webp", scrim: 0.8 },
      { image_url: "/theming/a/x.html", scrim: 0.8 },
      { image_url: PICTURE },
    ]) {
      const { root, layer } = fresh();
      layer.apply(undefined, "lively", T0, backdrop);
      const el = stageOf(root);
      expect(el.classList.contains("lanstage-stage--backdrop"), JSON.stringify(backdrop)).toBe(
        false,
      );
      expect(
        el.querySelector<HTMLElement>(".lanstage-stage__backdrop")?.style.backgroundImage,
      ).toBe("");
    }
  });

  it("takes a draft's picture under its preview key", () => {
    const { root, layer } = fresh();
    const draft = `/theming/preview/Ab-9_x/${"c".repeat(64)}.png`;
    layer.apply(undefined, "calm", T0, { image_url: draft, scrim: 0.75 });
    expect(stageOf(root).classList.contains("lanstage-stage--backdrop")).toBe(true);
  });

  describe("and its video (plan issue-784 D19)", () => {
    const VIDEO = `/theming/a/${"d".repeat(64)}.mp4`;
    const withVideo = { image_url: PICTURE, video_url: VIDEO, scrim: 0.8 };
    const videoOf = (root: HTMLElement): HTMLVideoElement | null =>
      stageOf(root).querySelector("video");

    it("plays it muted, looping and without controls over its picture at lively and party", () => {
      for (const level of ["lively", "party"] as const) {
        const { root, layer } = fresh();
        layer.apply(undefined, level, T0, withVideo);
        const video = videoOf(root);
        expect(video?.getAttribute("src"), level).toBe(VIDEO);
        expect(video?.muted).toBe(true);
        expect(video?.loop).toBe(true);
        expect(video?.hasAttribute("playsinline")).toBe(true);
        expect(video?.hasAttribute("controls")).toBe(false);
        expect(video?.getAttribute("poster")).toBe(PICTURE);
        expect(video?.closest(".lanstage-stage__backdrop")).not.toBeNull();
        expect(stageOf(root).classList.contains("lanstage-stage--video")).toBe(true);
      }
    });

    it("shows the picture alone at none (reduced motion) and calm, with no video", () => {
      for (const level of ["none", "calm"] as const) {
        const { root, layer } = fresh();
        layer.apply(undefined, level, T0, withVideo);
        expect(videoOf(root), level).toBeNull();
        expect(stageOf(root).classList.contains("lanstage-stage--backdrop")).toBe(true);
        expect(stageOf(root).querySelector<HTMLElement>(".lanstage-stage__backdrop")?.style.backgroundImage).toContain(PICTURE);
      }
    }); // prettier-ignore

    it("stops it when the level drops, and keeps the one playing while it stays", () => {
      const { root, layer } = fresh();
      // In the document, as the player's body is: the stage is then kept between ticks.
      document.body.append(root);
      layer.apply(undefined, "party", T0, withVideo);
      const first = videoOf(root);
      layer.apply(undefined, "lively", T0 + 1000, withVideo);
      expect(videoOf(root)).toBe(first);
      layer.apply(undefined, "calm", T0 + 2000, withVideo);
      expect(videoOf(root)).toBeNull();
      expect(stageOf(root).classList.contains("lanstage-stage--video")).toBe(false);
      root.remove();
    });

    it("plays none from anywhere else, or without its picture", () => {
      for (const backdrop of [
        { ...withVideo, video_url: "https://x.example/a.mp4" },
        { ...withVideo, video_url: `/theming/a/${"d".repeat(64)}.html` },
        { video_url: VIDEO, scrim: 0.8 },
      ]) {
        const { root, layer } = fresh();
        layer.apply(undefined, "party", T0, backdrop);
        expect(videoOf(root), JSON.stringify(backdrop)).toBeNull();
      }
    });
  });
});

describe("the card's background", () => {
  it("draws the art first under the box's content with its veil", () => {
    const el = drawWidget("hot_game", null, {
      game: { id: "g_1", name: "Demo Game", cover_url: "/games/covers/g_1.webp" },
      players: 14,
      card_art: { url: "/games/covers/g_1.webp", veil: 0.75 },
    }, undefined); // prettier-ignore
    const art = el.firstElementChild as HTMLElement;
    expect(art.className).toBe("lanstage-widget__art");
    expect(art.style.backgroundImage).toContain("/games/covers/g_1.webp");
    expect(art.style.getPropertyValue("--lanstage-card-veil")).toBe("0.75");
  });

  it("draws no art without card_art, or for an image on another host", () => {
    expect(drawWidget("hot_game", null, { players: 1 }, undefined).querySelector(".lanstage-widget__art")).toBeNull();
    const other = drawWidget("hot_game", null, { card_art: { url: "//x.example/a.png", veil: 0.6 } }, undefined);
    expect(other.querySelector(".lanstage-widget__art")).toBeNull();
  }); // prettier-ignore
});

describe("the Pulse hero", () => {
  const draw = (view: Record<string, unknown>): HTMLElement => {
    const box = document.createElement("div");
    box.append(...renderTree(DEFAULT_TEMPLATES.countdown ?? [], { qr: null, stale: false, empty: false, ...view }));
    return box;
  }; // prettier-ignore
  const text = (box: ParentNode, cls: string) =>
    box.querySelector(`.lanstage-widget__${cls}`)?.textContent ?? null;

  it("shows the game's band, teams left, the description and the chip of what starts first", () => {
    const box = draw({
      label: "Demo Game Cup grand final",
      target_at: "2026-03-14T21:15:00Z",
      starts_text: "21:15",
      location: "Stage",
      teams_left: 8,
      description: "Bring your own headset.",
      game: { id: "g_1", name: "Demo Game", cover_url: "/games/covers/g_1.webp" },
      chip: { label: "Semis", target_at: "2026-03-14T20:00:00Z" },
    });
    expect(text(box, "kicker")).toBe("Tonight on stage");
    expect(box.querySelector(".lanstage-widget__band-image")?.getAttribute("src")).toBe("/games/covers/g_1.webp");
    expect(text(box, "band-name")).toBe("Demo Game");
    expect(text(box, "teams")).toBe("8 teams left");
    expect(text(box, "description")).toBe("Bring your own headset.");
    // One clock on the card, its own item's (#779): the chip says when the earlier item starts.
    expect(text(box, "chip-label")).toBe("Semis in");
    expect(box.querySelector(".lanstage-widget__chip-time")?.getAttribute("datetime")).toBe("2026-03-14T20:00:00Z");
    expect(box.querySelectorAll("time.lanstage-widget__big")).toHaveLength(1);
  }); // prettier-ignore

  it("draws no game band, chip or teams while the view has none", () => {
    const box = draw({ label: "Dinner", target_at: "2026-03-14T19:00:00Z", game: null, chip: null, description: null, next_up: true });
    expect(text(box, "kicker")).toBe("Next on stage");
    for (const part of ["band-image", "band-name", "chip", "teams", "description"]) expect(text(box, part)).toBeNull();
  }); // prettier-ignore

  // v8 rule 5 (docs/design/README.md, "No half-empty large panel"): without the game's art, the
  // theme's own art takes the band, so the large panel is never empty below the title.
  it("puts the theme's band in place of the game's art when the item has none", () => {
    const themed = (view: Record<string, unknown>) =>
      draw({ label: "Semis", target_at: "2026-03-14T19:00:00Z", ...view }).querySelector(".lanstage-widget__band--theme");
    for (const game of [null, undefined, { id: "g_1", name: "Demo Game", cover_url: null }]) {
      const band = themed({ game });
      expect(band, JSON.stringify(game)).not.toBeNull();
      expect(band?.classList.contains("lanstage-widget__band")).toBe(true);
      expect(band?.getAttribute("aria-hidden")).toBe("true");
      expect(band?.childElementCount).toBe(0);
    }
    expect(themed({ game: { id: "g_1", name: "Demo Game", cover_url: "/games/covers/g_1.webp" } })).toBeNull();
  }); // prettier-ignore

  it("gives a showcased announcement the theme's band too", () => {
    const box = document.createElement("div");
    box.append(...renderTree(DEFAULT_TEMPLATES.announcement ?? [], { qr: null, stale: false, empty: false, title: "Grand final on stage", body: "Seats open 20:30", level: "info" }));
    expect(box.firstElementChild?.className).toBe("lanstage-widget__band lanstage-widget__band--theme");
    expect(text(box, "title")).toBe("Grand final on stage");
  }); // prettier-ignore
});

describe("mounting a screen behind the stage", () => {
  it("keeps the stage first and the marks after the screen, and leaves a mounted screen in place", () => {
    const el = (cls: string) => Object.assign(document.createElement("div"), { className: cls });
    const body = document.createElement("div");
    const [stageEl, mark, old, screen] = [el("lanstage-stage"), el("lanstage-mark"), el("old"), el("new")];
    body.append(old, mark, stageEl);
    expect(mountBehindStage(body, screen, ".lanstage-mark")).toBe(true);
    expect([...body.children]).toEqual([stageEl, screen, mark]);
    expect(mountBehindStage(body, screen, ".lanstage-mark")).toBe(false);
    expect([...body.children]).toEqual([stageEl, screen, mark]);
    // Without a stage the screen is simply first.
    const bare = document.createElement("div");
    bare.append(old);
    expect(mountBehindStage(bare, screen, ".lanstage-mark")).toBe(true);
    expect([...bare.children]).toEqual([screen]);
  }); // prettier-ignore
});

describe("the stage on the kiosk's page", () => {
  it("stays first in the body, behind a screen the player keeps between ticks", async () => {
    const { vi } = await import("vitest");
    const { Player } = await import("../src/player.js");
    const { FakeApi, fakeNav, json, screenState } = await import("./fake.js");
    vi.useFakeTimers({ now: T0 });
    try {
      document.body.replaceChildren();
      const state = screenState({});
      const api = new FakeApi().on("GET /api/screen/device/state", () => json(200, state));
      const player = new Player({ fetch: api.fetch, nav: fakeNav(), root: document.body, bundle: "1.0.0" });
      await player.start();
      await vi.advanceTimersByTimeAsync(3000);
      const [stageEl, screen] = [...document.body.children];
      expect(stageEl?.className).toMatch(/^lanstage-stage\b/);
      expect(screen?.matches(".lanstage-layout")).toBe(true);
      // A new state for the same layout: the screen is kept, not mounted again behind a new stage.
      player.settle({ status: 200, body: { ...state, state_version: 2 } } as never);
      await vi.advanceTimersByTimeAsync(3000);
      // The same elements: mounting the screen again would restart its fades.
      expect(document.body.children[0]).toBe(stageEl);
      expect(document.body.children[1]).toBe(screen);
      player.live.stop();
    } finally {
      vi.useRealTimers();
    }
  }); // prettier-ignore
});

describe("the promoted hot game (sheet 15)", () => {
  it("says since when the game surges, in the event's time zone, as a widget and as a claim", async () => {
    const { Screen } = await import("../src/screen.js");
    const { screenState } = await import("./fake.js");
    const since = new Date(T0 - 600_000).toISOString(); // 21:00:30 UTC, 23:00 in Helsinki
    const hot = { game: { name: "Demo Game", cover_url: null }, players: 14, since, qr: null, stale: false, empty: false };
    const region = (over: Record<string, unknown>) => ({
      id: "hero", role: "hero", area: { column: 1, row: 1, columns: 6, rows: 6 }, layer: 0,
      rotation: "sequence", order: [0], cycle_started_at: new Date(T0).toISOString(), idle: "logo",
      idle_view: null, widgets: [], claim: null, ...over,
    });
    const claim = {
      override_id: "ov_1", hidden: false, role: "hero", rank: 80, template: "hot_game", content: hot,
      steps: null, sound: null, on_end: "resume", starts_at: new Date(T0 - 1000).toISOString(),
      ends_at: null, expires_at: null,
    };
    const host = { serverNow: () => T0, reducedMotion: () => true };
    const surging = (r: Record<string, unknown>) => {
      const s = screenState({
        tenant: { id: "alpha", name: "Demo Event", time_zone: "Europe/Helsinki", status: "live" },
        layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
        regions: [region(r)],
        display: { motion: "none", drift: false },
      });
      return new Screen(host).draw(s).querySelector(".lanstage-widget--hot_game .lanstage-widget__since")?.textContent;
    };
    const asWidget = { widgets: [{ widget: "hot_game", template: null, dwell_seconds: 10, view: hot }] };
    expect(surging(asWidget)).toBe("Surging since 23:00");
    expect(surging({ claim })).toBe("Surging since 23:00");
  }); // prettier-ignore

  it("leaves the line out without a since", () => {
    const box = document.createElement("div");
    box.append(
      ...renderTree(DEFAULT_TEMPLATES.hot_game ?? [], { game: { name: "Demo Game" }, players: 14 }),
    );
    expect(box.querySelector(".lanstage-widget__since")).toBeNull();
  });
});

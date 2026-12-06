// The shots' page rule (#782, docs/design/README.md decision 8): an organiser page whose head has
// no description, or one longer than two sentences, fails its shot.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { descriptionProblem, sequencer, shooter } from "./demo-screenshots-shot.mjs";

test("a page with a head and no description fails, naming its path", () => {
  assert.equal(
    descriptionProblem("/admin/people", { head: true, text: "" }),
    "/admin/people has no page description",
  );
});

test("a description of one or two sentences passes, and a page without a head needs none", () => {
  assert.equal(descriptionProblem("/admin/", { head: true, text: "What it is. Why." }), null);
  assert.equal(descriptionProblem("/notify/", { head: false, text: "" }), null);
});

test("three sentences, or more than 240 characters, fail", () => {
  assert.match(descriptionProblem("/x", { head: true, text: "One. Two. Three." }), /longer than two sentences/);
  assert.match(descriptionProblem("/x", { head: true, text: "a".repeat(241) }), /longer than two sentences/);
});

// #967: the screen render is shot only at a screen's 16:9, landscape or portrait; the shot is
// refused before a browser window opens.
const refusing = () => {
  const failed = [];
  let opened = 0;
  const deps = {
    browser: {
      newContext: async () => {
        opened += 1;
        throw new Error("no window should open");
      },
    },
    at: (path) => `http://demo.localhost${path}`,
    out: "unused",
    check: true,
    fail: (what) => failed.push(what),
    ok: () => assert.fail("a refused shot is not ok"),
  };
  return { deps, failed, opened: () => opened };
};

test("a shot of the screen render at a size that is not 16:9 fails without opening a window", async () => {
  const { deps, failed, opened } = refusing();
  await shooter(deps)("dev-seed-screen-main", "/screen/zones/main", { width: 1280, height: 800 }, null);
  assert.equal(opened(), 0);
  assert.equal(failed.length, 1);
  assert.match(failed[0], /^dev-seed-screen-main: .*1280×800.*16:9/);
});

test("a storyboard's frames on the screen render at a phone's size fail without opening a window", async () => {
  const { deps, failed, opened } = refusing();
  await sequencer(deps)("stories-x", "/screen/zones/main", { width: 390, height: 844 }, "c=1", async () => {}, []);
  assert.equal(opened(), 0);
  assert.match(failed[0], /^stories-x: .*390×844.*16:9/);
});

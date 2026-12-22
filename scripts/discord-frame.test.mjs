// Tests of scripts/discord-frame.mjs: how a fake Discord's recorded payloads become the messages
// a screenshot book's frame draws. The drawing itself runs in the Playwright image.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Dump, md } from "./discord-frame.mjs";

const post = (channel, body) => ({ method: "POST", path: `/channels/${channel}/messages`, body, status: 200 });
const patch = (channel, id, body) => ({
  method: "PATCH",
  path: `/channels/${channel}/messages/${id}`,
  body,
  status: 200,
});
const dump = ({ requests = [], messages = [], answers = [], edits = [] }) =>
  new Dump({
    answers,
    edits,
    channels: { 7: { name: "food", dm_to: null, messages } },
    pins: {},
    requests,
  });

test("a partial edit is drawn over the message it edits, not as the whole message", () => {
  const d = dump({
    messages: [{ id: "100" }],
    requests: [
      post(7, { content: "Order 2 is open", components: [{ type: 1 }] }),
      patch(7, "100", { components: [] }),
    ],
  });
  assert.deepEqual(d.versions("food"), [
    { body: { content: "Order 2 is open", components: [{ type: 1 }] }, edit: false },
    { body: { content: "Order 2 is open", components: [] }, edit: true },
  ]);
});

test("a second message in the channel is posted, not an edit of the first", () => {
  const d = dump({
    messages: [{ id: "100" }, { id: "101" }],
    requests: [
      post(7, { content: "first" }),
      post(7, { content: "second" }),
      patch(7, "100", { content: "first, edited" }),
    ],
  });
  assert.deepEqual(
    d.versions("food").map((v) => [v.body.content, v.edit]),
    [
      ["first", false],
      ["second", false],
      ["first, edited", true],
    ],
  );
});

test("a channel whose messages cannot be matched to their posts is refused, not guessed", () => {
  // A test deleted a message: the record keeps fewer messages than were posted.
  const d = dump({ messages: [{ id: "101" }], requests: [post(7, { content: "a" }), post(7, { content: "b" })] });
  assert.throws(() => d.versions("food"), /food/);
});

test("an answer with nothing to show raises instead of drawing an empty message", () => {
  const d = dump({ answers: [{ token: "i1", body: { type: 6 } }] });
  assert.throws(() => d.answer(0), /interaction 0 has no answer to show/);
});

test("an edit `at` out of range raises in words", () => {
  const d = dump({
    answers: [{ token: "i1", body: { type: 5 } }],
    edits: [{ token: "tok", body: { content: "done" } }],
    requests: [{ method: "POST", path: "/interactions/i1/tok/callback", body: {}, status: 204 }],
  });
  assert.equal(d.answer(0).body.content, "done");
  assert.throws(() => d.answer(0, 3), /interaction 0 has no edit 3/);
});

test("run through a path with a space and a link, the script still runs (and asks for its arguments)", () => {
  const dir = mkdtempSync(join(tmpdir(), "discord frame-"));
  try {
    mkdirSync(join(dir, "a b"));
    const link = join(dir, "a b", "frame.mjs");
    symlinkSync(fileURLToPath(new URL("./discord-frame.mjs", import.meta.url)), link);
    const run = spawnSync(process.execPath, [link], { encoding: "utf8" });
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, /usage: discord-frame\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a --scenes path is read from the working directory, as --dumps and --out are", () => {
  const dir = mkdtempSync(join(tmpdir(), "discord-scenes-"));
  try {
    writeFileSync(
      join(dir, "my-scenes.mjs"),
      'console.log("scenes from the working directory");\nexport const SCENES = [{ name: "x", tests: ["none"] }];\n',
    );
    const script = fileURLToPath(new URL("./discord-frame.mjs", import.meta.url));
    const run = spawnSync(process.execPath, [script, "--dumps", "dumps", "--out", "out", "--scenes", "./my-scenes.mjs"], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.match(run.stdout, /scenes from the working directory/, run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Discord's times read in the scene's clock: a time of day, and how long ago", () => {
  const at = Date.UTC(2026, 10, 27, 9, 58) / 1000;
  const now = "2026-11-27T10:00:00Z";
  assert.equal(md(`since <t:${at}:t> (<t:${at}:R>)`, { now }), "since 09:58 (2 minutes ago)");
  assert.equal(md(`<t:${at + 3600}:R>`, { now }), "in 58 minutes");
});

test("a role's or a person's mention takes the scene's name for it", () => {
  assert.equal(md("<@&777>", { roles: { 777: "Crew on duty" } }), '<span class="mention">@Crew on duty</span>');
  assert.equal(md("<@&778>"), '<span class="mention">@role</span>');
  assert.equal(md("<@901>", { users: { 901: "Player Two" } }), '<span class="mention">@Player Two</span>');
  assert.equal(md("<@902>"), '<span class="mention">@someone</span>');
});

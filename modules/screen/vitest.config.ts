import ffprobe from "@ffprobe-installer/ffprobe";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { legOf } from "./test/browser-legs.js";

/** `--shard` (CI's browser legs, `npm run test:browser`) cuts by time, test/browser-legs.ts. */
class ByTime extends BaseSequencer {
  override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (!shard) return Promise.resolve(files);
    const ids = files.map((f) => f.moduleId);
    return Promise.resolve(files.filter((f) => legOf(f.moduleId, ids, shard.index, shard.count)));
  }
}

// The Postgres tests share one database and reset its tables per file: run files one at a time.
// The media tests run the real ffprobe: the image's own when LANSTAGE_FFPROBE names it, otherwise
// the dev dependency's build, so they never skip on a machine without ffmpeg. The player's tests
// (player/test) pick the browser environment themselves, per file.
// The unit tests step a fake clock through whole cycles, so their time is work, not waiting: a
// slow CI runner took one past 9 s against vitest's 5 s (#1524). 20 s still fails a real hang.
// The browser tests that set their own limit keep it, since a test's own limit wins over this.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "player/test/**/*.test.ts"],
    testTimeout: 20_000,
    fileParallelism: false,
    sequence: { sequencer: ByTime },
    env: { LANSTAGE_FFPROBE: process.env.LANSTAGE_FFPROBE ?? ffprobe.path },
  },
});

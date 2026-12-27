/** No organiser page opens the browser's own question box (#1603). */
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { dialogs, dialogsIn, organiserScripts } from "./no-browser-dialogs.js";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

describe("no browser dialogs on organiser pages (#1603)", () => {
  it("catches each form of the call, and not a method or a comment", () => {
    const text = [
      'if (!confirm("Sure?")) return;',
      'window.alert("x");',
      "const v = globalThis . prompt('name');",
      "self.confirm(1);",
      "await installPrompt.prompt();",
      "// confirm(this) in a comment",
      "/* alert(that) */ confirmed(button);",
      'addEventListener("beforeunload", stop);',
    ].join("\n");
    expect(dialogsIn("modules/x/static/a.js", text)).toEqual([
      "modules/x/static/a.js:1: confirm()",
      "modules/x/static/a.js:2: alert()",
      "modules/x/static/a.js:3: prompt()",
      "modules/x/static/a.js:4: confirm()",
      "modules/x/static/a.js:8: beforeunload",
    ]);
  });

  it("scans the modules' static scripts, Python modules' too", () => {
    const files = organiserScripts(ROOT);
    expect(files).toContain("modules/screen/static/studio.js");
    expect(files).toContain("modules/bot/src/lanstage_bot/static/discord.js");
    expect(files.some((f) => f.includes("node_modules"))).toBe(false);
  });

  it("finds none", () => {
    expect(dialogs(ROOT)).toEqual([]);
  });
});

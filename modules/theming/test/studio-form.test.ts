/**
 * The Make it yours choices as studio-form.js sends them with every brand save (#1340): a pair no
 * radio stands for is left out, so an unrelated change keeps it, and the last look of the cycle
 * cannot be unchecked, since a save without looks means all of them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(join(import.meta.dirname, "../static/studio-form.js"), "utf8");

/** The form's choices part, with the pair radios and looks given. */
function page(pairs: string, looks: string): { window: Window; form: HTMLFormElement } {
  const window = new Window({ url: "http://localhost/theming/studio/yours" });
  window.document.body.innerHTML = `<form data-action="brand">
    <input type="radio" name="plate_kind" value="none" checked>
    ${pairs}
    ${looks}
  </form>`;
  window.eval(SCRIPT);
  return { window, form: window.document.querySelector("form") as unknown as HTMLFormElement };
}

const choices = (w: Window, form: HTMLFormElement): Record<string, unknown> =>
  (
    w as unknown as { lanstageStudioChoices: (f: HTMLFormElement) => Record<string, unknown> }
  ).lanstageStudioChoices(form);

const PAIRS = `<input type="radio" name="font_pair" value="">
  <input type="radio" name="font_pair" value="saira">`;
const LOOK = (look: string, on: boolean) =>
  `<input type="checkbox" name="looks" value="${look}"${on ? " checked" : ""}>`;

describe("the Make it yours choices", () => {
  it("leave the pair out when no radio stands for the stored one, as an imported pair", () => {
    const { window, form } = page(PAIRS, LOOK("glows", true));
    expect(choices(window, form)).not.toHaveProperty("font_pair");
  });

  it("send the pair picked, and null for the platform font", () => {
    const { window, form } = page(PAIRS, LOOK("glows", true));
    const radios = [...form.querySelectorAll<HTMLInputElement>('input[name="font_pair"]')];
    radios[1]?.click();
    expect(choices(window, form).font_pair).toBe("saira");
    radios[0]?.click();
    expect(choices(window, form).font_pair).toBeNull();
  });

  it("keep the last look of the cycle checked, so the form never shows none", () => {
    const { window, form } = page(PAIRS, LOOK("glows", true) + LOOK("waves", true));
    const [glows, waves] = [...form.querySelectorAll<HTMLInputElement>('input[name="looks"]')];
    let changes = 0;
    form.addEventListener("change", () => (changes += 1));
    glows?.click();
    expect(glows?.checked).toBe(false);
    waves?.click();
    expect(waves?.checked).toBe(true);
    // The click that was refused changed nothing, so nothing is saved for it.
    expect(changes).toBe(1);
    const backdrop = choices(window, form).backdrop as { looks?: string[] };
    expect(backdrop.looks).toEqual(["waves"]);
  });
});

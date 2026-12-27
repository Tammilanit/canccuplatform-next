// The visitors' pages in both languages (#1604): each module's group takes its own pages at 390
// and 1280 px in the event's look and in Synthwave, in English and as a visitor who chose Finnish
// under More (the `lanstage_lang` cookie), on the demo event made Finnish for them
// (demo-screenshots-finnish-event.mjs). The English pages in the event's look are the group's
// own shots already, so this adds the other three. Each shot checks the page's `<html lang>`, the
// words it must show and that it cuts no word: nothing wider than the window, and no text in a box
// that clips it (D14 A, E14 A of the step 14 brief: Finnish is often a third longer).
import { asFinnishEvent } from "./demo-screenshots-finnish-event.mjs";
import { LOOKS, wear } from "./demo-screenshots-schedule.mjs";
import { DESK, PHONE, firstLine } from "./demo-screenshots-shot.mjs";

export const FI = "lanstage_lang=fi";

const withFinnish = (cookie) => (cookie ? `${cookie}; ${FI}` : FI);

/**
 * `[name, path, cookie, finnishWords]` → every shot as `[name, path, viewport, cookie, words,
 * lang, preset]`: `<name>-synthwave` in English, `<name>-fi` and `<name>-synthwave-fi`, each with
 * its `-phone` twin.
 */
export function languageShots(list) {
  return LOOKS.flatMap(([look, preset]) =>
    ["en", "fi"].flatMap((lang) =>
      look === "" && lang === "en"
        ? []
        : list.flatMap(([name, path, cookie, words]) => {
            const named = `${name}${look}${lang === "fi" ? "-fi" : ""}`;
            const as = lang === "fi" ? withFinnish(cookie) : cookie;
            const said = lang === "fi" ? words : [];
            return [
              [`${named}-phone`, path, PHONE, as, said, lang, preset],
              [named, path, DESK, as, said, lang, preset],
            ];
          }),
    ),
  );
}

/** The dry run's lines for a group's language shots. */
export function languagesListed(list, at) {
  return languageShots(list).map(
    ([name, path, { width, height }, , , lang]) =>
      `  ${name}.png  ${at(path)}  (${width}×${height}, ${lang === "fi" ? "Finnish" : "English"})`,
  );
}

/** What cuts a word on the page: the page wider than the window, or a box clipping its text. */
export function cutWords(page) {
  return page.evaluate(() => {
    const out = [];
    const wide = document.documentElement.scrollWidth;
    if (wide > window.innerWidth + 1) out.push(`the page is ${wide} px wide`);
    for (const el of document.body.querySelectorAll("*")) {
      const own = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim(),
      );
      if (!own) continue;
      const s = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      // Hidden, or the visually-hidden pattern a screen reader reads (1 px, clipped on purpose).
      if (s.display === "none" || s.visibility === "hidden" || box.width <= 2)
        continue;
      const clips = s.overflowX !== "visible" || s.textOverflow === "ellipsis";
      if (clips && el.scrollWidth > el.clientWidth + 1)
        out.push(
          `"${el.textContent.trim().slice(0, 40)}" in <${el.tagName.toLowerCase()}>`,
        );
    }
    return out;
  });
}

/**
 * Takes a group's language shots: each look worn once (and the event's put back), each shot
 * checked as the header says. `to(path)` fills in the ids the group made.
 */
export async function languagesShots(
  { demo, shot, fail },
  group,
  list,
  to = (p) => p,
) {
  const shots = languageShots(list);
  for (const [, preset] of LOOKS) {
    let putBack = async () => undefined;
    try {
      putBack = await wear(demo, preset);
      const mine = shots.filter((s) => s[6] === preset);
      await take(mine.filter((s) => s[5] === "en"));
      await asFinnishEvent(demo, () => take(mine.filter((s) => s[5] === "fi")));
    } catch (err) {
      fail(
        `${group} in ${preset ? preset[0] : "the event's look"}: ${firstLine(err)}`,
      );
    } finally {
      await putBack().catch((err) =>
        fail(`${group}: the look put back: ${firstLine(err)}`),
      );
    }
  }

  async function take(list) {
    for (const [name, path, viewport, cookie, words, lang] of list) {
      await shot(name, to(path), viewport, cookie, {
        touch: viewport === PHONE,
        // Food's pages keep a live stream open, so the network may never go idle.
        ready: async (page) => {
          // A front page (the hub's Play) has its card where the others have <main>.
          await page.locator("main, .lanstage-front").first().waitFor();
          await page
            .waitForLoadState("networkidle", { timeout: 3000 })
            .catch(() => undefined);
          const html = await page.content();
          for (const w of [`<html lang="${lang}">`, ...words])
            if (!html.includes(w))
              throw new Error(`${name} does not show ${w}`);
          const cut = await cutWords(page);
          if (cut.length)
            throw new Error(
              `${name} cuts words: ${cut.slice(0, 3).join("; ")}`,
            );
        },
      });
    }
  }
}

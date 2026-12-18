# Step and track briefs

One brief per roadmap step from step 3 on, and one per parallel track ([0023](../decisions/0023-step-design-briefs.md), [0026](../decisions/0026-briefs-are-research-packs.md)). A brief starts as a **research pack** for a very heavy, extensive and interactive brainstorming session between the lead and the product owner, and ends as the step's **plan**, accepted by the product owner before any code. The step's issues and packages build on it ([AGENTS.md, How work flows](../../AGENTS.md#how-work-flows)).

## How a brief is made
1. **Two issues** open the step or track:
   - the research pack: `docs(briefs): step <n> (<title>): research pack for the brainstorming session`, or `docs(briefs): <Name> track: research pack for the brainstorming session` (issues opened under 0023 with the old title count the same);
   - the plan: `docs(briefs): step <n> (<title>): plan`, or `docs(briefs): <Name> track: plan`, blocked by the research pack.

   The other issues of the step or track are blocked by the plan issue (fast-lane issues excepted), so the pack PR, which closes only the pack issue, releases nothing.
2. **The research pack.** Its PR adds `step-<n>-<name>.md` or `track-<name>.md` here (`<name>` a short slug of the step's or track's title: lowercase, hyphens, e.g. `step-3-screen.md`, `track-cast.md`), and its mockups in a folder of the same name next to it. The PR is marked ready when the pack is complete; the reviewer's verdict is `manual — step brief` and a maintainer accepts it.
3. **The session.** After the pack merges, the lead runs the session with the product owner in chat, over as many rounds as it takes, until no question is open. The pack is the agenda; the product owner may add questions and the lead may draw new mockups.
4. **The plan.** The lead writes the final plan into the brief in its own PR, which closes the plan issue (verdict `manual — step brief`). The product owner accepts the plan by accepting that PR.
5. After the merge the lead applies the plan's issue set to the tracker (keeps, merges, rewrites, drops and adds issues as the plan lists them) and only then swaps their `blocked` label for `ready`; the package plan follows. A merged plan is not rewritten; a later change to the design goes through a `Roadmap note:` and the checkpoint.

## Outline of a research pack
- **Goal:** the step or track in a few lines, linked to its roadmap section.
- **Sources:** what the pack is built from: decision 0022 and the other decisions, the roadmap's text, the legacy inventories for the area, the contracts it builds on, the epic and its issues, and how polished products solve the same problem.
- **Three directions:** three creative directions, each described for attendees, organisers and venue staff (and the superadmin where the step touches the shared stack), with its idea, its trade-offs and its cost.
- **Recommended direction:** one of the three (or a mix), argued boldly.
- **Mockups:** the key screens and flows of the recommended direction, the ones that decide the design (typically 8–14 sheets), for each user who meets them (organiser, attendee, venue crew, superadmin), as HTML or SVG files in `step-<n>-<name>/` or `track-<name>/`, each listed in the brief with what it shows. Edge states and repeats (empty, error, loading, the same screen in another theme) go in one "states" sheet or in words, not a sheet each. Text wireframes may add detail but do not replace them.

  **Mockup rules.** Every pack accepted on 2026-11-20 (steps 6, 7, 10, 12, 14 and 15) drew the same three faults in its mockups, and hand-drawn sheets took a big share of a pack's cost (step 7's grew to 26, and fix rounds redrew them); these rules keep both out:
  - **No internal words on screens.** Text a user sees never shows question numbers, decision or amendment numbers, file names, event names from the code (`screen_dark`), right names, ids, paths or versions. Notes for the reader go in the caption under the mockup, not inside the screen.
  - **No typed numbers where a control fits.** Amounts, delays, ranges and counts use a slider, preset chips or a stepper; dates use a date picker; orders of things use drag and drop. A typed field only where the value is free text or exact money.
  - **Big, full heroes.** A hero or a phone screen never shows a small line in a mostly empty area: the key number or words fill it (as the crew spotlight does), with the context background and widgets around it.
  - **The form first.** Each view picks its form (card grid, table, ranked list, day schedule, hero, few boxes) by amendment 3's "Choose the form first" ([design guideline](../design/README.md#3--grids-scale-with-their-content-2026-11-19)) before it draws a card.
  - **Drawn in the shipped look and amendment 3's grids** ([design guideline](../design/README.md), [`docs/design/grids/`](../design/grids/README.md)).
  - **Big moments full size, the rest small.** Hero screens (the hall screen's peaks) are full 1920×1080 frames; ordinary pages at 390 px and 1280 px wide ([amendment 5](../design/README.md#5--equal-on-pc-and-phone-2026-11-21)).
  - **Redraw only what changed.** A revision (a fix round, or a round of the session) changes the sheets its feedback names; it does not redraw or restyle the others.
  - **One render check per push.** Before each push, render each changed sheet once in Chromium (a headless screenshot) and list it in the PR. A sheet with overlapping or clipped text does not ship.
- **Port, drop or invent:** what the step takes from the legacy (as is or changed), what it drops, and what is new, each with its reason ([0020](../decisions/0020-best-of-old-freely-new.md)).
- **Question bank:** every open question found, with no limit on the number, grouped by theme:
  - who uses it and how;
  - look and feel;
  - data and integrations;
  - edge cases and failure;
  - operations and scale.

  Each question has its options and a recommendation, and a number (for example `Q3.2`) so the session can refer to it.
- **Proposed issue changes:** the step's existing issues are input, not a fixed scope: which to keep, merge, rewrite or drop, and which to add, each with its reason. The lead applies them after the session; the pack's author does not create or edit issues.

## The plan
Added by the lead after the session, under `## Plan`, without rewriting the research above it:
- the chosen direction and how it differs from the pack's recommendation;
- the answer to every question in the bank, by its number, and to any question added in the session;
- mockups the session changed or added, as new files in the same folder (for example `plan-<screen>.html`), listed here; the pack's own files stay as they are;
- the step's final issue set, in its order: each issue linked, marked kept, merged into another, dropped or new, with its rewritten goal and criteria where they change. The lead applies it to the tracker after the merge.

## The pack page
The product owner reads a pack as one page: `scripts/pack-page` builds it from the brief with no AI tokens, so the lead only writes the verdict ([#718](https://github.com/Tammilanit/canccuplatform-next/issues/718)).
1. Check out the pack PR's head and write a short UX verdict in a Markdown file outside the repo (a few lines: ready for the session or not, and why).
2. Build: `scripts/pack-page docs/briefs/<name>.md --verdict verdict.md --out <name>.html`. The page has the brief's title, the verdict, a contents list, every section of the brief, and then every sheet of `<name>/`, in the order of the brief's **Every mockup** table (sheets it does not list follow by file name), each with its row as the caption. The table may list PNG renders of a script-built pack too (`docs/design/theme-studio.md`, #784); an unlisted PNG is no sheet, so a book's screenshots never become sheets. A sheet the text shows inline becomes a link to its figure, so each sheet is in the page once. The page is one file with no outside requests, reads at 390 px and 1280 px, and follows the reader's light or dark setting.
3. Check: `scripts/pack-page --check <head sha> <name>.html` compares every sheet in the page with the file at that commit and exits 1 on any difference, so the page provably shows the PR's head. Run it again on a page built earlier before publishing it after a push.
4. Publish the file yourself; the script never uploads anything.

Each sheet is embedded as a base64 data URI of its file's exact bytes, not as inline `<svg>`: inline, the sheets' `<style>` blocks and shared ids (`id="ah"` in most sheets) would restyle and redraw each other. Links to other files (`questions.md`, decisions) stay relative, as in the brief.

## Rules
- Nothing event-specific, as everywhere in this repo: use the demo event (`events/demo/`) in text and mockups.
- Mockups are drawn new: legacy screenshots are never used as mockups. HTML mockups are self-contained (no external scripts, fonts, styles or images) and open straight from the file; so they cannot be split, `scripts/file-size-exemptions.txt` exempts them from the file-size warning. The no-event-names check reads HTML and SVG text but not raster images, so the reviewer inspects every image in a mockup for real event names, venues, hostnames, IPs, Discord ids and personal names.
- A plan sets the floor and the direction, not every detail: within it, each issue's Room to design leaves workers free to make a better design and say why in their PR.

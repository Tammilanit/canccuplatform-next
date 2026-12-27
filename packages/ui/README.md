# @lanstage/ui

The shared look for platform pages. It has three parts:

- **`ui.css`**: one stylesheet. It declares every theme token as a CSS custom property with its default, plus the component classes.
- **Theme helpers:** they read the event profile's `theme` and `logos` ([contracts/profile.md](../../contracts/profile.md)).
- **Six components:** button, form field, card, page layout, health badge and the `embed` widget. Each is a function that returns escaped HTML, rendered on the server.
- **`embedWidget({ frameUrl, logoUrl })`** ([contracts/theming.md](../../contracts/theming.md#embeds-custom-html-and-js)): an embed's `frame_url` from the current theme in `<iframe class="lanstage-embed" sandbox="allow-scripts" allow="" referrerpolicy="no-referrer">`, over a still (the logo on the theme background). It frames only same-host sandbox paths (`/theming/sandbox/…`). The frame is transparent until the embed paints, so a frame that fails, a sandbox refusal or a script that dies before it draws leaves the still showing; under `prefers-reduced-motion: reduce` `ui.css` hides the frame (`!important` in the base layer, so no theme CSS brings it back).

- **The organiser looks** (`LOOKS`, `LOOK_COLORS`, `LOOK_BORDER_WIDTH`, `lookOf`, `lookRules`; #1600, [contracts/theming.md](../../contracts/theming.md#the-looks-of-organiser-pages)): Dark, Light, High contrast and Follow this device, each person's own. `ui.css` holds Light's and High contrast's colours as `:root[data-lanstage-look="…"]` rules (and the console's, over its own), Follow this device's under `prefers-color-scheme: light`, with `color-scheme` to match; `test/looks.test.ts` holds them equal to `src/looks.ts`. `shellPage` writes the session's `look` (`Viewer.look`) on `<html>`, never on the hub's surface; theming's `admin-tokens.css` adds the event's colours per look with `lookRules`.
- **The organiser pages' contrast check** (`@lanstage/ui/contrast-check.js`: `contrastProblems(text)`, #1600): run in a rendered page, every text against what it sits on at `text`:1 (4.5, or 7 in high contrast; large text a step lower) and every control's edge at 3:1 (a slider's accent colour, which its thumb is drawn in); faded text is measured at its opacity, its own times its ancestors' (#1642); a text over a picture or a gradient and a disabled control are left out. `test/looks.browser.test.ts` runs it on the shell's parts in each look, theming's `admin-looks.browser.test.ts` over each demo theme, and the demo stack's shots of every organiser page in each look (`scripts/demo-screenshots-shell-looks.mjs`).
- **The motion vocabulary** (`MOTION_STYLE`, `motionStyleOf`, `MOTION_LEVELS`, `legacyMotion`; [contracts/theming.md](../../contracts/theming.md), Motion vocabulary; [contracts/screen.md](../../contracts/screen.md), Motion and burn-in drift): the `motion_style` token's choices (default first) and the energy levels with their three-way form for older players and transitions. Theming's tokens and Studio, Screen's composed state and the player all read this one copy, so a new value reaches each of them.
- **The screens' layout guard** (`@lanstage/ui/layout-guard.js`: `layoutProblems(doc)` and `layoutSummary(problems)`, #1007): what a theme must never do to a screen's boxes, checked in the browser on a rendered screen: text cut inside its box with no "…" (a line clamp cuts only whole lines, never a line across), text that runs past its box's edge where nothing clips it, content out of its box or off the screen, box headings (each box's first title, heading or kicker; a claim's kicker; not the hero's claim) that differ in font family, size or weight or stand at another height in their boxes (#1023), content within 0.4 % of the short side of its box's edge, and turn marks over text or each other. Text an endless animation moves (a ticker's crawl) is left alone. The demo stack's guard run (`modules/screen/test/stack/guard.mjs`, [docs/ci.md](../../docs/ci.md#tiers)) evaluates it in each screen page, and the Theme studio's preview runs it on its screen frame; `layoutProblems` closes over nothing, since Playwright sends its text to the page. `test/layout-guard.browser.test.ts` holds each rule in Chromium.
- **The guard's line checks** (`src/layout-guard-lines.ts`: `axisProblems(doc)` and `headerProblems(doc)`, #1102, #1107): beside `layoutProblems`, which judges a box by its widget alone, a turning region's foot (its progress bar and dots) over its widget's text, a chart's axis label (an hour, a tick, any SVG text) running into another text or within a third of its height of the next label, and a header item whose visual centre (its capitals' middle over the baseline; an image's or a chip's box) stands more than 2 px off its box's centre line (landscape only). The demo stack's guard run evaluates them in each screen page with `layoutProblems`; each closes over nothing, as Playwright sends a function's text alone.
- **The hub's one menu** (`hubBar`, #1555; [contracts/notify.md](../../contracts/notify.md#the-hubs-menu-and-route-map)): the header, bell and bar of every attendee page, at a phone's foot (clear of its home indicator, a page's last row never under it) and in one top row on a PC; More is a popover, so it needs no script; only the bell's count does, per browser: the bell entry names Notify's `bell.js`, which the menu loads beside it (`bellCount: false` leaves it out, as the Theme studio's preview does, #1578). Its entries, order and icons are `src/hub-bar.json` alone, and its words `src/i18n/<language>.json` (`hub.<entry id>`, #1601; `uiText`), which kit-py's `lanstage_kit.ui_hub` reads too; More holds Language (`/notify/language`) before Privacy; `test/hub-bar-cases.json` holds both languages to one markup. A page with the menu draws no Privacy tag (kit-py's `front_page` leaves it out beside `bar`): there the privacy link is the Privacy entry under More (The safety elements, below); pages without the menu keep the tag. The logo is the live theme's (`/theming/logo`); `logoUrl` names another (the Theme studio's hub preview gives a draft's) or, null, none.
- **The safety elements** (`SAFETY_CLASSES`, [contracts/theming.md](../../contracts/theming.md#advanced-mode)): `lanstage-pairing-code` (a device's pairing code, centred), `lanstage-offline-marker` (top right) and `lanstage-privacy-link` (bottom right, on public pages: a small tag in a 44 px target, whose transparent border is the rest of the target; a front page given `privacy` keeps a free row for it). `ui.css` draws them in `lanstage-base` with every declaration `!important`, starting with `all: initial`, in fixed colours and fonts, so no theme layer can hide, move, cover or restyle them. That holds only for an element that is a direct child of `<body class="lanstage-page">`, after its other children, holding text only: `ui.css` also guards the root and the page (no `display: none`, opacity, filter, transform, offset path, 3D context, zoom, clipping, masking, blending or containment on them, no `:root::before`/`::after`, the page's pseudo-elements at `z-index: auto`), but no other ancestor. These classes are not stable classes for themes: a theme that styles them gets `class_unstable`, and its rules lose. `modules/theming/test/safety.browser.test.ts` proves it in Chromium with theming's own compile, down to the pixels the screen shows. On a page with the hub's menu the privacy link is the Privacy entry under More, and `ui.css` gives the way to it the same protection: the More button, its sheet, the Privacy entry and the header and bar that hold them are drawn in `lanstage-base` with every declaration `!important` (the menu's own look, repeated, and the resets of what a theme could add), the hub above the page's content (each other child of the page a stacking context at z-index 0) and More and Privacy above their neighbours, More keeping the room its word needs at the bar's end. Their tokens are the page's (`inherit`), so a theme sets their colours, fonts and sizes for the whole page only, never for the menu alone. `modules/theming/test/hub-privacy.browser.test.ts` tries each attack at a phone's width and a PC's.

There's no framework, and no client JS but the screens' layout guard and its line checks above, which run in the browser (the demo stack's guard run, the Theme studio's preview).

The classes and custom properties listed in the [theming contract](../../contracts/theming.md#stable-classes-and-custom-properties) are stable: event themes rely on them. Renaming or removing one is a breaking contract change.

## Install (from a module)

```json
{ "dependencies": { "@lanstage/ui": "file:../../packages/ui" } }
```

`npm install` builds the package (`prepare`). It needs Node 26+ and is ESM only.

## Tokens

A profile sets tokens by name under `theme.colors` (`#rrggbb` or `#rrggbbaa`) and `theme.fonts` (a family name). Everything it leaves out keeps the default. Unknown keys are ignored. A bad value falls back to the default: a colour that doesn't match the pattern, or a font outside `[A-Za-z0-9 _-]`. A token named `text_muted` becomes the CSS variable `--lanstage-color-text-muted`.

| `theme.colors`    | Default   | Used for                                   |
| ----------------- | --------- | ------------------------------------------ |
| `background`      | `#0f172a` | Page background                            |
| `surface`         | `#1e293b` | Cards, header                              |
| `border`          | `#334155` | Card and input borders                     |
| `text`            | `#f8fafc` | Body text                                  |
| `text_muted`      | `#94a3b8` | Hints                                      |
| `primary`         | `#3b82f6` | Primary button, links, focus ring          |
| `primary_text`    | `#0f172a` | Text on primary and danger buttons         |
| `accent`          | `#f59e0b` | Highlights                                 |
| `status_ok`       | `#22c55e` | Health `ok`                                |
| `status_degraded` | `#eab308` | Health `degraded`                          |
| `status_down`     | `#ef4444` | Health `down`, field errors, danger button |

| `theme.fonts` | Default        | Used for                                        |
| ------------- | -------------- | ----------------------------------------------- |
| `body`        | `system-ui`    | Body text, inputs                               |
| `heading`     | `system-ui`    | Headings, header                                |
| `display`     | `system-ui`    | Big screen text (follows `heading` in `ui.css`) |
| `mono`        | `ui-monospace` | `code`                                          |

| `theme.sizes`  | Default  | Custom property           | Used for                  |
| -------------- | -------- | ------------------------- | ------------------------- |
| `radius`       | `0.5rem` | `--lanstage-radius`       | Corner radius             |
| `border_width` | `1px`    | `--lanstage-border-width` | Card, input, header lines |
| `gap`          | `1rem`   | `--lanstage-gap`          | Page grid gap             |
| `safe_inset`   | `48px`   | `--lanstage-safe-inset`   | Screen edge margin        |

Sizes are lengths like `0`, `1px`, `0.5rem` (the `$defs.length` pattern of `contracts/theme.schema.json`); other values are dropped. `ui.css` wraps everything in `@layer lanstage-base`. `page()` takes `surface` (`screen`, `hub`, `info`, `admin`; default `admin`) and an optional CSP `nonce`; `themeStyle(profile, nonce)` returns the theme `<style>` element.

## Usage (TypeScript, Fastify)

```ts
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { button, card, field, healthBadge, html, logoPath, page } from "@lanstage/ui";

// Serve ui.css from this module's own image; no module hosts it for another.
const css = readFileSync(createRequire(import.meta.url).resolve("@lanstage/ui/ui.css"), "utf8");
app.get("/ui/ui.css", (_req, reply) => reply.type("text/css").send(css));

app.get("/", (_req, reply) => {
  const logo = logoPath(profile); // "assets/logo.svg": relative to the event folder
  const body = card({
    title: "Settings",
    body: html`<form method="post">
      ${field({ name: "title", label: "Title", value: "Demo", hint: "Shown on screens" })}
      ${button({ label: "Save" })}
    </form> ${healthBadge("ok")}`,
  });
  reply.type("text/html").send(
    String(page({ title: "Admin", body, profile, logoUrl: logo && `/files/${logo}` })),
  );
});
```

- Text passed to `html` slots and component options is always escaped.
- Components return `Html`, and `Html` nested in a slot is inserted as is.
- `raw()` marks trusted markup. Never pass user or profile text to it.

## The organiser shell

Every organiser page sits in one shell ([docs/design/mockups.html](../../docs/design/mockups.html), sheets 2, 3, 7 and 8). `src/shell.ts` draws it for the TypeScript modules; kit-py's `lanstage_kit.ui` writes the same markup for the Python ones, and its tests hold its menu to `src/menu.json`.

- **`shellPage({ title, body, session, current, event, … })`:** the event's header (name, dates, state badge, the event clock with its zone), the Event menu with only the pages the session's rights open and `current` marked, the page title with an optional crumb, description and actions, sub-page `tabs`, one content width (`width: "narrow"` for forms, `width: "wide"`, up to 120rem, for a collection, a board or a master–detail editor; amendment 3) and, under 1100 px, the bottom bar (the pages used most, Quick add raised in the middle, More last; fewer rights, fewer slots) whose More opens the rest of the menu as a sheet without script. Without a session (a refusal before sign-in) the page has no menu. The header starts with the event's logo, theming's `/theming/logo` (`LOGO_URL`; the event's initials without a logo), and so does `frontPage`'s poster. On a phone three `tabs` show, the current one among them, and the rest open from "N more" (a popover), never a sideways scroll. An archived event gets a read-only banner and no Quick add in the bar.
- **`src/menu.json`:** the menu's groups, each page's id, label, address, icon, everyday `words` (what admin's find knows it by beside its label, #1605) and the rights of which any one opens it, plus Quick add, the bottom bar's slots (`bar`) and Sign out. A new organiser page joins here (and kit-py's copy).
- **The menu's find field** (`find.js`, `src/find.ts`; kit-py's `lanstage_kit.ui_find`; #1605): the menu opens with a field (More's on a phone, at the side menu's top on a PC) that finds a page or a setting by its name. Admin serves `find.js` at `/admin/static/find.js` and the shell loads it on every organiser page; it asks admin's `GET /api/admin/find` ([contracts/admin.md](../../contracts/admin.md#settings), Find) a moment after the typing stops, the last question only, and lists the answer in place of the menu's pages, each with where it is; nothing found says so and leaves the pages in view. `/` moves to the field (opening More on a phone) unless another field has the focus; the arrows pick a result and Enter opens it, the first when none is picked. A found setting opens at its field, which `ui.css` outlines (`.lanstage-field:has(:target)`). `test/find-cases.json` holds both kits to one markup.
- **`frontPage({ title, card, event })`:** the front door (sign-in, first run, check-in): the event's poster beside or above one card. `platform: true` is the superadmin hostname's sign-in: the platform's poster with the line "Platform administration", and on a phone the card right under it, not at the window's foot (`.lanstage-front--platform`, #1589; kit-py's `front_page(platform=True)` draws the same).
- **`errorView(err, context)` and `errorTitle(err)`:** the error page family (No access, Not found, Venue network only, Event archived, Something went wrong, Couldn't do that), chosen by status and code, each with one plain sentence, the next step and a way on: without a `retry` (after a form post, which a link cannot send again) or, on Not found, without a session's first page, the `back` it is given. A right's id, a path or an address never reaches the page; it goes to the server log.
- **`.lanstage-grid` (`--small`, `--tile`), `.lanstage-band`:** a collection in one auto-fill grid of three sizes (card 18rem, small 10rem, tile 7rem), a card in it a column whose `.lanstage-card__foot` sits at its foot; related panels under a collection in a wrapping band, each 22–48rem (amendment 3, `docs/design/README.md`). `test/grid-rule.ts` fails any other column list in `modules/` and `packages/ui/` unless it carries `/* lanstage-grid: fixed <kind> — <reason> */`.
- **`.lanstage-split`, `.lanstage-history`:** a form page with a side column shown from 1440 px (Settings' last changes), and a dated list of changes.
- **`.lanstage-switch`, `.lanstage-stepper`, `.lanstage-swatch`, `.lanstage-field__picks`, `.lanstage-field__preview`:** form controls: on/off as a switch (a checkbox with `role=switch`), a whole number with Less and More beside it, a colour as a swatch (`type=color`), quick picks under a field (chips), and the page a link field holds; a `fieldset.lanstage-field` holds a group of chips with its `legend` as the label (admin's settings forms, #732).
- **`emptyState`, `notice`, `icon`:** what is missing and the one next step; a status notice; a decorative icon from `ui.css`.
- **`timeLabel`, `dayLabel`, `dateRange`, `stateBadge`, `eventClock` (`src/event.ts`):** times in the event's zone, 24-hour, in English until the event's language decides it.
- **The undo bar and the in-page question** (`undo.js`, `askAttrs`, `undoAttrs`; kit-py's `lanstage_kit.ui_undo`; #1603): no organiser page opens `confirm`, `alert` or `prompt` (`test/no-browser-dialogs.test.ts` fails on one). Admin serves `undo.js` at `/admin/static/undo.js` and the shell loads it on every organiser page as `window.lanstageUndo`. What is easy to bring back happens at once with a 10-second `Undo` bar (`lanstage-undo`; it stops while focused or hovered): `offer({ text, send, back, undo, hide })` keeps a removal's request for the 10 seconds (sent at once when the page is hidden or another change is made), or calls the way back that exists. What can't be brought back asks first (`lanstage-ask`: a title, what follows, the loss, the danger button that says what it does, then Keep it with the focus). Markup asks for either with `data-lanstage-ask` and `data-lanstage-undo` (`askAttrs`, `undoAttrs`, `test/undo-cases.json` holding both kits to one markup).

The event comes from the kit's `TenantResolver.event(host)` (`GET /api/tenants/current`, cached); without an answer the header is plain rather than the page failing.

## Markup (any language)

A Python module with pages copies `ui.css` into its image, links it and writes the same markup. To apply the profile theme, it emits a `<style>:root { --lanstage-color-primary: …; }</style>` block, holding only values that match the rules above.

```html
<body class="lanstage-page">
  <header class="lanstage-header"><img class="lanstage-header__logo" src="…" alt=""><span class="lanstage-header__title">Admin</span></header>
  <main class="lanstage-main">
    <section class="lanstage-card"><h2 class="lanstage-card__title">Health</h2><span class="lanstage-badge lanstage-badge--ok">ok</span></section>
    <div class="lanstage-field"><label class="lanstage-field__label" for="f">Title</label><input class="lanstage-input" id="f" name="title"><p class="lanstage-field__hint">…</p></div>
    <button class="lanstage-button lanstage-button--primary">Save</button>  <!-- --secondary, --danger -->
  </main>
</body>
```

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

The tests cover:

- the default tokens validate against `contracts/profile.schema.json`;
- the demo profile uses only known tokens;
- `ui.css` matches the TS defaults;
- the theme rules;
- escaping;
- an HTML snapshot of every component.

Update snapshots on purpose with `npx vitest run -u`.

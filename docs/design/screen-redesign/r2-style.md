# Screen style spec (from the S1 redesign mockups), for every screen widget

These are the traits that make the mockups look finished where the built screens look flat. Values are for 1920×1080 and the Synthwave tokens; write them in terms of `--primary`, `--accent`, `--ok`, `--warn`, `--down`, `--text`, `--muted` and `--bg`, so every preset gets the same treatment in its own colours. The mockups' sources stay with the lead's handover; the frames are in this folder ([README](README.md)). The token names map to the theme's as in [docs/plans/issue-1088.md](../../plans/issue-1088.md) (Global constraints): `--primary` is `--lanstage-color-primary`, `--warn` `--lanstage-color-status-degraded`, `--down` `--lanstage-color-status-down`, `--ok` `--lanstage-color-status-ok`, `--muted` `--lanstage-color-text-muted`, `--bg` `--lanstage-color-background`.

## Backgrounds
- **Stage:** a vertical sky gradient, `#43174d 0% → #2a0f3c 30% → #1a0a2e 55% → #2b0d3c 75% → #5b1a60 100%`.
  - Two soft radial glows on top, in `--primary` at 28 % and 35 % alpha: an ellipse of about 1200×500 at the top left and one of about 900×400 at the bottom right.
  - The theme's sun and grid sit behind everything and show through the boxes.
- **Story boxes** (anything a session owns) carry the game art. Over it goes a scrim in `--bg`:
  - even, at 80–84 % alpha;
  - or from the text side, 90 % → 72 % → 22 % across the box.
  - The art always shows a little, so the box never looks black.
- **Peak frames** (reveal, award, standings) use the art full bleed, under a gradient scrim of `--bg` from 33 % to 60 % alpha.

## Boxes (widgets)
- **Fill:** a 135° tinted gradient, never a flat colour: `rgba(66,22,88,.84) → rgba(30,14,58,.84) 55% → rgba(34,28,74,.84)`. That is the surface colour tinted towards the primary, about 84 % opaque, so the sun and the grid show through.
- **Border:** 2 px of `--primary` at 75 %. Radius 14 px.
- **Glow:** `0 0 0 1px primary/30%` plus an outer `0 0 28px primary/35%`.
- **Role colours**, by changing only the border and glow:
  - story: `--accent` border at 90 %, glow 34 px at 35 %;
  - peak: `--warn` at 90 %, glow 44 px at 35 %;
  - announcement: `--warn`, the same as peak.
- **Padding and gaps:** 24 px × 30 px inside, 20 px between boxes.

## Cards inside boxes (rows, team cards, match cards)
- **Base:** `rgba(18,7,36,.72–.82)` (dark `--bg`), 2 px border of `--muted` at 30–45 %, radius 12–16 px.
- **Highlighted** (moved, focus, winner): a `--primary` tint at 22 %, a `--primary` border, and a 26 px glow at 50 %.
- **Team or colour cards:** a 3 px border in the team colour, with a 22 px glow in that colour at 33 %.
- **Info panels** (voice room, next item): a tint of the panel's colour at 10–12 % and a 2 px border of it at 50–55 %.
  - "Where to go" uses `--accent`.
  - "Not yet" and "warning" use `--warn`.
- **Call-out pills:** dark `--bg` at 85 %, a 2 px `--warn` border at 60 %, fully rounded.

## Bars and charts (never solid)
- **Progress and timeline bars:** a horizontal gradient, either `--primary → --accent` or `--primary → #c64fff`, rounded to half their height, with a glow of 12 px at 50–60 % in the start colour.
- **Tracks** are `--text` at 14 %.
- **Above the cut / winners:** a warm gradient, `--warn → #ff9f5a`. Below the cut: `#8f7cff → #5b4ad0`.
- **Slot bars** (places): one segment per place.
  - Filled segments use the gradient and glow.
  - Empty segments have a 12 % fill and a 2 px dashed outline at 35 %.
- **Chart bars:** a vertical gradient from `--primary` (top) to `--accent` (bottom), rounded 4 px. Dashed grid lines at 25 %.

## Text and glow
- **Box headings:** Titillium 700, 37 px, uppercase, letter-spacing .08em, in `--primary`, with `text-shadow 0 0 14px primary/55%`.
- **Game names and display words:** Audiowide with `0 0 30px accent/35%`.
- **Big numbers:** Audiowide, tabular figures, with a 24–30 px glow in their colour at 50–60 %.
- **Names:** Titillium 700. Secondary text: Titillium 400 in `--muted`.
- **Floor:** 33 px for anything readable.
- **Glows are never clipped.** A box may only set `overflow: hidden` on text that is actually ellipsized.
  - In round 1 the fit script clipped the game-name glow into a faint rectangle; round 2 fixes that.
- **Colours carry meaning:**
  - `--ok` ▲ and in voice;
  - `--down` ▼, not in voice, and LIVE;
  - `--warn` times, countdowns and the cut;
  - `--accent` live/next and "+N more".

## Chips, icons and avatars
- **Phase chips:** pills of 2 px × 16 px, a solid fill in the role colour, and a 22 px glow of the fill at 55 %. Text in `--bg`, 700, uppercase, letter-spacing .12em.
- **Avatars:** a radial fill `#3b2a7a → #1c1446` with a 3 px ring, in `--text` at 75 % or in the role or award colour. The letter is set in Audiowide.
- **Award marks and medallions:** the award icon in the award's colour, on a dark radial disc with a 4 px ring and a 30 px glow.
  - Marks after a name are 30–34 px.
  - This session's marks get a tint of the award colour at 20 %, a ring, and a 16 px glow.
- **Voice indicator:** a 44 px disc.
  - In voice: an `--ok` icon, a fill at 16 %, a ring at 70 %, no motion.
  - Not in voice: a `--down` icon, a fill at 22 %, a halo `0 0 0 7px down/22%`, and a glow of 18 px at 75 %. The halo pulses (see notes).

## Motion that goes with it (levels calm and up)
- **Glows breathe** slowly (4 s, 85–100 %). Changes pop once, as a 0.6 s scale from 0.96 plus a glow flash.
- **Bars grow** from the left in 0.7 s, and numbers roll.
- **Pages and turns** cross-fade in 0.4 s. The turn line fills across the hold.

## Component: the trend marker (round 3, frame [r3-trend-marker](r3-trend-marker.webp))
One marker for every rise, fall and "no change" on the screens: Playing now counts, standings moves, race to the final, stats. Never use the ▲ ▼ – font glyphs; their size and baseline change from font to font, which is what looked wrong in round 2.
- **States:**
  - up: `--ok`;
  - down: `--down`;
  - no change: a short rounded bar in `--muted` at 55 %;
  - none: nothing drawn, though in a column it can keep its width.
  - Each state can carry a count: "▲2", "▼1".
- **Shape:** an SVG equilateral triangle with soft corners, 0.62 em wide and 0.56 em tall (pointing down for a fall). The no-change bar is 0.5 em wide and 0.09 em tall. A soft glow of 0.12 em in the marker's own colour; none on the bar.
- **Count:** Titillium 700, 0.8 em of the marker, tabular digits, 0.1 em after the triangle. Its digits are as tall as the triangle, so the pair reads as one block.
- **Size and place:** set in em of the text it follows, with a 0.22 em gap before it.
  - **Inline**, after a name, a label or body text: the same size as that text, raised 0.065 em, so the block sits centred in the text's cap band.
  - **Small**, after a big number (twice body size or more): 0.55 em of the number, raised so its middle meets the middle of the number's cap band.
  - **In a column**, as in standings rows: inline size, left-aligned in a fixed-width column.
- **Where the background is busy** (on a bar, as in the race): put the marker in a dark pill, `--bg` at 78 %, fully rounded. With no change, show nothing, so the bar stays quiet.
- **Motion:** on a change the triangle slides 0.1 em in its direction and the count rolls (0.6 s). It holds for 60 s (widgets.md), then fades to "no change". At the "none" motion level it only swaps.

## Header: schedule chips beside the date and time (every screen)
The header's upper-right box is not only a clock. To the left of the date and time it carries **schedule chips** for timed items that matter right now, on every layout and every screen:
- food orders ("FOOD · Pizza order 2 · ready 23:30");
- other short timed items of the same kind, such as a delivery, quiet hours starting, or a bus.

**Chip look:**
- a solid label pill in the item's colour (food is `--warn`), with `--bg` text, 700, letter-spacing .12em;
- then the item in Titillium 700, its time or state, and a muted detail after a "·".

**Rules:**
- At most 2 chips. When more are due, they rotate every 8 s, nearest first.
- A chip appears 30 min before its time and leaves when its item is done.
- A chip never covers the clock. It shrinks to its floor first, then drops its detail.
- When the item moves into a box of its own (the food box beside a tournament story, frame 01a), the chip stays as well, so the time is always in the same place.

# Demo event

Complete placeholder profile used by tests and screenshots; the tenants module seeds the demo tenant from it. Validated by `scripts/check-contracts`. Contains no real event content.

## Media
Generated with ffmpeg 5.1's lavfi sources (`gradients`, `mandelbrot`, `life`) and `drawtext` in DejaVu Sans, in the Default theme's colours; no people, no real places. The dev server's screen seed (`modules/screen/src/dev-seed.ts`, #788) puts them on the demo event's screens; the screen image carries them.
- `media/photos/demo-photo-1.jpg` … `-8.jpg`: 1280×960 abstract stills, the photo wall's placeholder photos (their captions and placeholder authors are the seed's).
- `media/slides/demo-slide-welcome.jpg`, `-tournament.jpg`, `-food.jpg`: 1920×1080 title cards for the demo loop.
- `media/demo-clip.mp4`: an 8 s clip of drifting gradients with the words "Demo clip", H.264, no sound, for the demo loop.
- `media/demo-film.mp4` (not a profile asset, so the profile export leaves it out): "Demo Event: the film", a 12 s placeholder (a title card over a soft chord, H.264 and AAC, made with ffmpeg's `color` and `aevalsrc` sources and `drawtext` in DejaVu Sans). The storyboards' Premiere preset plays it in the CI screenshots (`scripts/demo-screenshots-stories.mjs`, mockup 22).

## Tournament
`tournament.yaml` is the demo cup (step 7, O7): a Demo Game Cup with a one-match warm-up, a bracket session (teams of 2, double elimination) and a solo grand final. The tournament module's dev seed (`modules/tournament/src/dev-seed.ts`) makes it on the dev server when the event has none of its own, on today and tomorrow of the event's time zone, and moves it to the new days on a later day's run while nobody changed the cup by hand (`--force` restores it). It reads and touches only the cup's own tournament, which it marks when it makes it and finds by that mark, never by name (#1053): test cups beside it, and a crew tournament that has the cup's name, neither stop it nor are changed by it. It is not part of the profile: sessions are live data, not configuration.

## Themes
`themes/` holds the demo tenant's theme packages ([contracts/theming.md](../../contracts/theming.md)); CI screenshots each one, and those screenshots are the theming contract's test.

- `default`: "Demo night", the design guideline's base look (`docs/design/mockups.html`), in the simple mode; the profile's `theme` carries the same colours, so the event looks the same before a theme is published.
- `terminal`: the advanced mode, with CSS, two fonts, templates, a portrait layout and an embed; ported from the legacy signage look. Fonts: Barlow Semi Condensed by The Barlow Project Authors, SIL Open Font License 1.1 (`themes/terminal/fonts/OFL.txt`).
- `level-up`: an original advanced-mode theme built on progression: countdowns fill like progress bars, announcements arrive as achievement cards, the leaderboard reads as a rank ladder, the clock sits in a HUD frame, over glass panels in a warm ember palette of its own and a calm animated embed (`drift`, a still frame under `prefers-reduced-motion`). Its `main` (16:9) and `portrait` (9:16) layouts each place every screen widget, for the per-widget screenshots. Fonts: Chakra Petch by The Chakra Petch Project Authors (`themes/level-up/fonts/OFL-chakra-petch.txt`) and Exo 2 by The Exo 2 Project Authors (`themes/level-up/fonts/OFL-exo-2.txt`), both SIL Open Font License 1.1.

The template field names follow the screen contract's widget fields; they are placeholders until that contract names them.

## Games
`games-list.json` stands in for Discord's list of detectable games (`https://discord.com/api/v10/applications/detectable`) in CI and on stacks without internet ([contracts/games.md](../../contracts/games.md)): eight invented games with made-up application ids `100000000000000001` … `-008`, in the shape Discord serves. Pixel Painter (`…006`) is a drawing tool, the kind the crew puts on the ignore list. The games image carries it, and the module reads it when `LANSTAGE_GAMES_LIST_FILE` names it (`deploy/compose.ci.yml`, and `modules/games/ci/stack-env.sh` for the `compose (deploy)` job). `games-feed.json` is a recorded feed of the bot's minute counts (`bot.activities.counted`, counts only) that makes Space Pilots surge while Racing League stays level; the demo stack's test puts it on the demo event's bot stream (`scripts/demo-stack-test-games`, #1263). `live-feed.json` is the demo feed (#1493): an evening of the bot's minute counts (`bot.presence.counted`, `bot.voice.counted`: counts and invented public room names) with the Demo Feed Cup's standings at three points (`tournament.leaderboard.changed`, invented players), which `scripts/demo-feed.mjs` replays on the demo event's streams only, the last minute counted now (`--dry-run` prints it), so the screens and the stack's test (`scripts/demo-stack-test-feed`) show live boxes without Discord.

## Finals
`finals-feed.json` is the demo's fixed Finals feed (O7 of the [Finals brief](../../docs/briefs/track-finals.md)): what a mini tourney answers at five stages of one made-up season (sign-up open, drawn, playing, the final, champions), with its own key, `demo-finals-key`. On a dev stack whose bot names it (`LANSTAGE_BOT_FINALS_FEED`, as CI's stacks do, `modules/bot/ci/stack-env.sh`), the bot answers from it for `https://finals.demo.test` in place of an app, its stages turning every six minutes by the clock ([contracts/finals.md](../../contracts/finals.md#the-demo-feed)). Connect it on the Discord page's Finals tab with that address and key.

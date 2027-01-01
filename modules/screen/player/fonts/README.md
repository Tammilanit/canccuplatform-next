# Fonts in the player bundle

`dinish-700-italic.woff2` and `dinish-800-italic.woff2`: DINish (latin subset, bold and extra bold
italic), Copyright 2021 The DINish Project Authors (https://github.com/playbeing/dinish), under the
SIL Open Font License 1.1 (`DINish-OFL.txt`), as packaged by Fontsource (`@fontsource/dinish`
6.0.1). The mini tourney's own look on the screens (#1730, L12: finals.css) draws with it.
`npm run build:player` copies them beside `player.css`, and the bundle store serves them with it
(src/pins/bundles.ts, BUNDLE_FILES).

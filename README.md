# LANstage

A general platform for running LAN events, big or small: the screen view, tournament, games, pizza orders, a Discord bot and one admin, all on one host with Docker Compose.

The product is called LANstage ([0035](docs/decisions/0035-the-product-is-lanstage.md)). `canccuplatform-next` is the repo's working name; the repo takes the name `lanstage` at the switch. Code, packages, variables and images use the `lanstage` prefix ([0036](docs/decisions/0036-internal-names-are-lanstage.md)).

Status: skeleton. The stack runs with the hello and admin modules; `setup/install` starts it (see [setup/README.md](setup/README.md)).

## Layout

| Folder | Holds |
| --- | --- |
| modules/screen | Screen: the info view for the big screen and anyone's PC |
| modules/tournament | Tournament: events, registration, scores, leaderboard |
| modules/pizza | Pizza: pizzerias, menus, orders, bills |
| modules/bot | Bot: the Discord bot (Python) |
| modules/admin | Admin: sign-in, rights, settings, health, alerts, updates |
| modules/games | Games: the game catalogue, activity matching, surges (each game's competition rules wait with mini tournaments until after version 1, [0031](docs/decisions/0031-mini-tournaments-after-v1-day-schedules.md)) |
| modules/moments | Moments: what the screens show and play, and when |
| modules/voices | Voices: text to speech, cached |
| modules/cast | Cast: cast your screen to the big screen |
| packages/kit-ts, packages/kit-py | Shared plumbing: bus, health, settings, sign-in checks, logging |
| packages/ui | Shared look: theme tokens and components |
| deploy/ | Compose files: modules plus Postgres, Valkey and Caddy |
| setup/ | Install, boot survival, firewall, first-run wizard, backup, restore |
| contracts/ | One file per module: its API and events |
| docs/ | General docs and design rules; no event-specific content |
| events/demo/ | The demo event profile for tests, screenshots and new organizers |

An event lives in its own repo next to this one (profile, `platform.version`, Compose override, venue docs).

## Rules

- Nothing event-specific in this repo; a CI check will fail PRs that name a real event, venue, IPs or Discord ids.
- One version for the whole platform: a release is a git tag, CI builds one image per module.
- Contracts live next to code; an additive contract change ships in the same PR as the code that uses it, and a breaking one is its own PR, merged before its consumers.
- English throughout; other languages arrive as language packs.
- Runs on Linux; develop on Linux, Windows (WSL2) or macOS with Docker.

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) to set up your machine. The rules for people and AI tools are in [AGENTS.md](AGENTS.md).

## License

AGPL-3.0. See [LICENSE](LICENSE).

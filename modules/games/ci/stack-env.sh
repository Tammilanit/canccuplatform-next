#!/usr/bin/env bash
# CI's stacks never fetch Discord's list (O5): the compose job runs deploy/compose.yml alone, so
# it names the demo's stand-in, which the games image carries, here (scripts/stack-smoke env).
set -euo pipefail
echo "LANSTAGE_GAMES_LIST_FILE=/repo/events/demo/games-list.json"

#!/usr/bin/env bash
# CI's stacks read the demo's Finals feed, never a mini tourney (#1721): the compose job runs
# deploy/compose.yml alone, so it names the feed the bot image carries here (scripts/stack-smoke env).
set -euo pipefail
echo "LANSTAGE_BOT_FINALS_FEED=/repo/events/demo/finals-feed.json"

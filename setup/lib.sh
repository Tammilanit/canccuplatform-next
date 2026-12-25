# shellcheck shell=bash
# Helpers shared by setup/install and setup/deploy, which source it from the repo root (and
# setup/test.sh, which tests them). Both run as root, so this file is under the same write check as
# they are (install --boot).

# envval FILE KEY: the last KEY=value in FILE, without one pair of surrounding quotes; nothing
# when FILE is not readable
envval() { [ -r "$1" ] || return 0; sed -n "s/^$2=//p" "$1" | tail -n1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }

# github_slug URL: the <owner>/<repo> of a GitHub remote (https, ssh or scp-like); fails otherwise
github_slug() {
  local slug
  slug=$(sed -E 's#^(https://|ssh://)?([^@/]+@)?github\.com[:/]##; s#\.git$##; s#/$##' <<<"$1")
  [[ $slug =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] && echo "$slug"
}

# newvapidkey: a fresh P-256 private key, base64url, the form notify's VAPID key takes. The DER
# (SEC1: 30 len 02 01 01 04 20) holds the 32-byte scalar after 7 header bytes. Every command in the
# pipes reads its whole input: under pipefail a `head -c` that stops early kills its writer with
# SIGPIPE, which uutils coreutils (Ubuntu 26.04) hit in about 1 run in 20 under load (#428).
newvapidkey() {
  local der hex esc='' i
  der=$(openssl ecparam -name prime256v1 -genkey -noout -outform DER | od -An -v -tx1 | tr -d ' \n') || return 1
  [[ $der =~ ^30[0-9a-f]{2}0201010420([0-9a-f]{64}) ]] || return 1
  hex=${BASH_REMATCH[1]}
  for ((i = 0; i < 64; i += 2)); do esc+="\\x${hex:i:2}"; done
  printf '%b' "$esc" | base64 | tr '+/' '-_' | tr -d '=\n'
}

# Notify does not start without these (modules/notify/README.md, Environment), and without the
# bot-admin key no command in Discord acts for anyone (contracts/admin.md). Without the service key
# the modules trust each other on compose's public placeholder (#1062). Only an empty or missing
# value is filled, never a set one: a new secrets key loses the stored secrets, a new VAPID key
# every phone's push subscription, and a new service key needs every module restarted at once.
newbotadminkey() { openssl rand -hex 32; }
newservicekey() { openssl rand -hex 32; }

# A stack without LANSTAGE_SECRETS_KEY seals with compose's public placeholder key (deploy/compose.yml),
# so a filled key must not reuse a version that key or a retired one holds: the stored secrets would
# no longer open. In dev the placeholder is then retired; a release refuses it even as a retired key,
# and cannot have sealed anything with it either.
placeholderkey() { sed -n '/LANSTAGE_SECRETS_KEY:-/{s/.*LANSTAGE_SECRETS_KEY:-\([^}]*\)}.*/\1/p;q}' deploy/compose.yml; }
newsecretskey() {  # <file>
  local k v e top=0
  for e in "$(placeholderkey)" $(envval "$1" LANSTAGE_SECRETS_KEYS_RETIRED | tr ',' ' '); do
    v=${e%%:*}; [[ $v =~ ^[0-9]+$ ]] && [ "$v" -gt "$top" ] && top=$v
  done
  k=$(openssl rand -base64 32) || return 1; echo "$((top + 1)):$k"
}
# retireplaceholder FILE: list compose's placeholder key in LANSTAGE_SECRETS_KEYS_RETIRED, in dev only
# shellcheck disable=SC2154  # $dry is the caller's
retireplaceholder() {
  local ph old v
  ph=$(placeholderkey); old=$(envval "$1" LANSTAGE_SECRETS_KEYS_RETIRED); v=$(envval "$1" LANSTAGE_VERSION)
  [ -n "$ph" ] && [ "${v:-dev}" = dev ] || return 0
  [[ ,${old// /}, == *",$ph,"* ]] && return 0
  step "retire compose's placeholder secrets key in LANSTAGE_SECRETS_KEYS_RETIRED in $1"
  [ "$dry" = 1 ] || setenvval "$1" LANSTAGE_SECRETS_KEYS_RETIRED "${old:+$old,}$ph"
}
# fillsecrets FILE: fill the empty or missing secrets in FILE and list their names in $filled
# (with --dry-run only that). Uses the caller's $dry, step and die.
SECRETS=(LANSTAGE_SECRETS_KEY:newsecretskey LANSTAGE_NOTIFY_VAPID_PRIVATE_KEY:newvapidkey
  LANSTAGE_BOT_ADMIN_KEY:newbotadminkey LANSTAGE_SERVICE_KEY:newservicekey)
fillsecrets() {
  local s
  filled=()
  for s in "${SECRETS[@]}"; do fillsecret "$1" "${s%%:*}" "${s#*:}"; done
  if [[ " ${filled[*]} " == *" LANSTAGE_SECRETS_KEY "* ]]; then retireplaceholder "$1"; fi
}
# missingsecrets FILE: the names of the secrets fillsecrets would fill in FILE, one per line
missingsecrets() { local s; for s in "${SECRETS[@]}"; do secretset "$1" "${s%%:*}" || echo "${s%%:*}"; done; }
secretset() { [ -e "$1" ] && grep -qE "^$2=.+" "$1"; }  # <file> <name>
# shellcheck disable=SC2154  # $dry is the caller's
fillsecret() {  # <file> <name> <generator>
  local v
  secretset "$1" "$2" && return 0
  step "generate $2 in $1"
  filled+=("$2")
  [ "$dry" = 1 ] && return 0
  v=$($3 "$1" 2>/dev/null) || v=""
  [ -n "$v" ] || die "cannot generate $2 (is openssl installed?)"
  setenvval "$1" "$2" "$v"
}
# setenvval FILE NAME VALUE: set NAME in FILE, mode 600, keeping its owner. Uses the caller's die.
setenvval() {
  local own
  # sed -i writes a new file, which would be root's when deploy runs; the user who runs compose
  # must still read it. Only root may give a file away: a plain user's new file is their own
  # already, and chown to a group they are not in (user:root) would fail.
  own=$(stat -c %u:%g "$1" 2>/dev/null)
  # Some editors save the last line without a newline: the appended key would join it and corrupt
  # that variable (LANSTAGE_VERSION=dev would turn auto-deploy off for good).
  if grep -qE "^$2=" "$1"; then sed -i "s#^$2=.*#$2=$3#" "$1"
  else { [ ! -s "$1" ] || [ -z "$(tail -c1 "$1")" ] || echo >> "$1"; } && printf '%s=%s\n' "$2" "$3" >> "$1"; fi \
    || die "cannot update $1"
  chmod 600 "$1" || die "cannot chmod $1"
  if [ -n "$own" ] && [ "$(id -u)" = 0 ]; then chown "$own" "$1" || die "cannot chown $1"; fi
  if [ -n "${SUDO_USER:-}" ]; then chown "$SUDO_USER" "$1" || die "cannot chown $1"; fi
}
# askwebhook FILE: ask once for the platform's alert webhook, the fallback that carries the
# platform's alerts when the bot cannot (contracts/admin.md, Alert delivery). Optional: an empty
# answer is kept as an empty line, so the next run does not ask again. Asked only on a terminal
# and only while FILE has no such line. Uses the caller's die and $dry.
PLATFORM_WEBHOOK_RE='^https://((ptb|canary)\.)?discord(app)?\.com/api(/v[0-9]+)?/webhooks/[0-9]{17,20}/[A-Za-z0-9_-]{20,100}$'
askwebhook() {
  local v=""
  [ -e "$1" ] && grep -qE '^LANSTAGE_PLATFORM_ALERT_WEBHOOK=' "$1" && return 0
  if [ "$dry" = 1 ]; then echo "would ask for LANSTAGE_PLATFORM_ALERT_WEBHOOK (optional) and keep it in $1"; return 0; fi
  if [ ! -t 0 ]; then
    echo "no LANSTAGE_PLATFORM_ALERT_WEBHOOK in $1: the platform's alerts have no webhook fallback (set it there, or run setup/install on a terminal)"
    return 0
  fi
  while :; do
    read -r -p "Discord webhook for the platform's alerts (optional; Enter skips): " v || v=""
    v=${v//[[:space:]]/}
    if [ -z "$v" ] || [[ $v =~ $PLATFORM_WEBHOOK_RE ]]; then break; fi
    echo "not a Discord webhook address (https://discord.com/api/webhooks/<id>/<token>)" >&2
  done
  setenvval "$1" LANSTAGE_PLATFORM_ALERT_WEBHOOK "$v"
}

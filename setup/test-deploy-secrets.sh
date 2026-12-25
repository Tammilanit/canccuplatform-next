# shellcheck shell=bash
# The deploy section's secrets tests (#1146), sourced at the end of setup/test-deploy.sh: it uses
# that file's stubs and fresh/dep, and setup/test.sh's helpers and install stubs. Not meant to run
# on its own.
# shellcheck disable=SC2154  # $st, $stubs, $denv, $keys, $ist and the like are set by the files that source it

# Secrets added to the stack after a host's install (#1146): deploy fills the empty or missing ones
# as install does, never a set one, and recreates every service at once after a new service key.
dry() { exits "$1" 0 env STUB="$st" PATH="$stubs/bin:$PATH" LANSTAGE_ENV_FILE="$denv" setup/deploy --dry-run; }
fresh; denv=$(envfile 'LANSTAGE_VERSION=dev\nLANSTAGE_SERVICE_KEY=\n'); cp "$denv" "$st/env.before"; chmod 644 "$denv"
dry "deploy --dry-run on an env file without secrets"
for n in LANSTAGE_SECRETS_KEY LANSTAGE_NOTIFY_VAPID_PRIVATE_KEY LANSTAGE_BOT_ADMIN_KEY LANSTAGE_SERVICE_KEY; do
  has "deploy --dry-run names $n, which it would fill" "would generate $n in $denv"
done
if cmp -s "$denv" "$st/env.before"; then pass "deploy --dry-run changes nothing"; else bad "deploy --dry-run changes nothing" "$(cat "$denv")"; fi
dep "deploy on an env file without secrets" 0
if [ "$(grep -c '^LANSTAGE_SERVICE_KEY=' "$denv")" = 1 ] && grep -qE '^LANSTAGE_SERVICE_KEY=[0-9a-f]{64}$' "$denv"
then pass "deploy writes one 64-hex LANSTAGE_SERVICE_KEY"; else bad "deploy writes one 64-hex LANSTAGE_SERVICE_KEY" "$(cat "$denv")"; fi
for n in LANSTAGE_SECRETS_KEY LANSTAGE_NOTIFY_VAPID_PRIVATE_KEY LANSTAGE_BOT_ADMIN_KEY; do
  if [ "$(grep -cE "^$n=.+" "$denv")" = 1 ]; then pass "deploy fills a missing $n"; else bad "deploy fills a missing $n" "$(cat "$denv")"; fi
done
if [ "$(stat -c %a "$denv")" = 600 ]; then pass "deploy leaves the env file readable by its owner only"; else bad "deploy leaves the env file readable by its owner only" "$(stat -c %a "$denv")"; fi
skey=$(sed -n 's/^LANSTAGE_SERVICE_KEY=//p' "$denv")
hasnt "deploy never prints a generated secret" "${skey:-no key}"
logged "a new service key recreates the whole stack at once" "compose --env-file $denv -f deploy/compose.yml up -d --wait --no-build --remove-orphans --force-recreate$"
: > "$st/log"; dep "deploy again after it filled the secrets" 0
if [ "$(sed -n 's/^LANSTAGE_SERVICE_KEY=//p' "$denv")" = "$skey" ]; then pass "a second deploy keeps the generated service key"
else bad "a second deploy keeps the generated service key" "$(cat "$denv")"; fi
has "the second deploy is up to date" "up to date"
notlogged "the second deploy recreates nothing" "compose .* up "
dry "deploy --dry-run on an env file with every secret"
hasnt "deploy --dry-run fills no set secret" "would generate"
hasnt "deploy --dry-run brings nothing up for a fill when no secret is missing" "would bring the stack up after the fill"

fresh; denv=$(envfile "LANSTAGE_VERSION=dev\n${keys/LANSTAGE_SERVICE_KEY=k/LANSTAGE_SERVICE_KEY=an-operator-set-service-key-of-32-chars}"); cp "$denv" "$st/env.before"
dep "deploy with a service key set by the operator" 0
if cmp -s "$denv" "$st/env.before"
then pass "deploy never replaces a set service key"; else bad "deploy never replaces a set service key" "$(cat "$denv")"; fi
notlogged "a kept service key recreates nothing but caddy" "remove-orphans --force-recreate"

# some editors save the last line without a newline; the appended key must not join it
fresh; denv=$(envfile "${keys/LANSTAGE_SERVICE_KEY=k\\n/}LANSTAGE_VERSION=dev")
dep "deploy on an env file whose last line has no final newline" 0
if grep -qx 'LANSTAGE_VERSION=dev' "$denv" && grep -qE '^LANSTAGE_SERVICE_KEY=[0-9a-f]{64}$' "$denv"
then pass "deploy keeps the last line and writes the key on its own line"; else bad "deploy keeps the last line and writes the key on its own line" "$(cat "$denv")"; fi

fresh; echo "$new" > "$st/head"; echo "sha256:newhello" > "$st/live_hello"; echo "sha256:newadmin" > "$st/live_admin"
denv=$(envfile 'LANSTAGE_VERSION=dev\nLANSTAGE_SECRETS_KEY=1:k\nLANSTAGE_NOTIFY_VAPID_PRIVATE_KEY=k\nLANSTAGE_BOT_ADMIN_KEY=k\n')
dep "an up-to-date deploy that fills the service key" 0
logged "a new service key recreates the stack even with nothing new to deploy" "remove-orphans --force-recreate$"
has "that deploy is healthy" "health ok"

fresh; echo 3333333333333333333333333333333333333333 > "$st/rev"; denv=$(envfile 'LANSTAGE_VERSION=dev\n')
dep "deploy that fills the service key and then waits for images" 0
notlogged "waiting for images starts nothing" "compose .* up "
echo "$new" > "$st/rev"; : > "$st/log"; dep "the next run, once the images are there" 0
logged "the stack is recreated on a later run when the run that filled the key stopped before it" "remove-orphans --force-recreate$"
: > "$st/log"; dep "the run after that" 0
notlogged "the stack is recreated once only" "compose .* up "

# Any other filled secret brings an up-to-date stack up too, so compose recreates the services whose
# environment changed, but not every service (#1203).
uptodate() { echo "$new" > "$st/head"; echo "sha256:newhello" > "$st/live_hello"; echo "sha256:newadmin" > "$st/live_admin"; sed -i "/^$1=/d" "$denv"; }
for n in LANSTAGE_SECRETS_KEY LANSTAGE_NOTIFY_VAPID_PRIVATE_KEY LANSTAGE_BOT_ADMIN_KEY; do
  fresh; uptodate "$n"; dry "deploy --dry-run on an up-to-date host without $n"
  has "deploy --dry-run says it would bring the stack up after filling $n" "would bring the stack up after the fill"
  dep "an up-to-date deploy that fills $n" 0
  logged "a filled $n brings the stack up on the env file it was filled into" "compose --env-file $denv -f deploy/compose.yml up -d --wait --no-build --remove-orphans$"
  notlogged "a filled $n does not recreate every service" "remove-orphans --force-recreate"
  : > "$st/log"; dep "the run after filling $n" 0
  has "the run after filling $n is up to date" "up to date"
  notlogged "the run after filling $n starts nothing" "compose .* up "
done
# Without a secrets key the stack sealed with compose's placeholder (version 1): the filled key takes another and retires it.
fresh; uptodate LANSTAGE_SECRETS_KEY; dry "deploy --dry-run without a secrets key"; ph=1:bGFuc3RhZ2UtbG9jYWwtb25seS1zZWNyZXRrZXktMzI=
has "deploy --dry-run says it would retire compose's placeholder secrets key" "would retire compose's placeholder secrets key in LANSTAGE_SECRETS_KEYS_RETIRED"
dep "a deploy that fills the secrets key" 0
if grep -qE '^LANSTAGE_SECRETS_KEY=2:[A-Za-z0-9+/]{43}=$' "$denv" && grep -qx "LANSTAGE_SECRETS_KEYS_RETIRED=$ph" "$denv"
then pass "a filled secrets key is version 2, with the placeholder retired"; else bad "a filled secrets key is version 2, with the placeholder retired" "$(grep SECRETS "$denv")"; fi
fresh; uptodate LANSTAGE_BOT_ADMIN_KEY; echo 3333333333333333333333333333333333333333 > "$st/rev"
dep "an up-to-date deploy that fills a secret and then waits for images" 0
notlogged "waiting for images after a fill starts nothing" "compose .* up "
echo "$new" > "$st/rev"; : > "$st/log"; dep "the next run, with nothing new to deploy" 0
logged "the stack is brought up on a later run when the run that filled a secret stopped before it" "remove-orphans$"
: > "$st/log"; dep "the run after that one" 0
notlogged "the stack is brought up once only after a fill" "compose .* up "

# With nothing new to deploy, the version that runs is the one to keep: a bring-up after a fill that
# fails is no deploy to roll back or hold (#1588). The run stops with the error, the mark stays and
# the next run brings the stack up again.
for why in up health; do
  fresh; uptodate LANSTAGE_BOT_ADMIN_KEY
  if [ "$why" = up ]; then echo 1 > "$st/up_rc"; else touch "$st/bad_sha256:newhello"; fi
  dep "an up-to-date deploy whose bring-up after a fill fails ($why)" 1
  has "it says the stack did not come up after the fill ($why)" "did not become healthy after a filled secret"
  issues "a failed bring-up with nothing new opens no issue ($why)" 0
  notlogged "a failed bring-up with nothing new rolls nothing back ($why)" "reset -q|docker tag"
  if [ -e "$st/state/bringup" ] && [ ! -e "$st/state/failed" ]
  then pass "a failed bring-up keeps its mark and holds nothing ($why)"; else bad "a failed bring-up keeps its mark and holds nothing ($why)" "$(ls "$st/state")"; fi
  echo 0 > "$st/up_rc"; rm -f "$st/bad_sha256:newhello"; : > "$st/log"; dep "the run after a failed bring-up ($why)" 0
  logged "the run after a failed bring-up brings the stack up again ($why)" "remove-orphans$"
  has "the run after a failed bring-up is healthy ($why)" "health ok"
done
# A bring-up after a fill keeps its mark until health passes: a run killed during the health check
# (a reboot, a stop, the unit's timeout) leaves it, so the next run brings the stack up and checks
# health again instead of calling an unchecked stack up to date (#1588).
fresh; uptodate LANSTAGE_BOT_ADMIN_KEY; touch "$st/health_kill"
dep "an up-to-date deploy killed during its health check after a fill" 143
if [ -e "$st/state/bringup" ]; then pass "a bring-up killed during its health check keeps its mark"; else bad "a bring-up killed during its health check keeps its mark" "$(ls "$st/state")"; fi
: > "$st/log"; dep "the run after a bring-up killed during its health check" 0
logged "that run brings the stack up again" "remove-orphans$"
has "that run checks health" "health ok"
if [ ! -e "$st/state/bringup" ]; then pass "a healthy bring-up after a fill clears its mark"; else bad "a healthy bring-up after a fill clears its mark" "$(ls "$st/state")"; fi
# The mark is written before the env file changes, so a run that dies between the two never leaves
# a filled secret the stack does not run with (#1588).
for n in LANSTAGE_BOT_ADMIN_KEY LANSTAGE_SERVICE_KEY; do
  mark=bringup; [ "$n" = LANSTAGE_SERVICE_KEY ] && mark=recreate
  fresh; uptodate "$n"; mkdir "$st/state/$mark"; cp "$denv" "$st/env.before"
  dep "a deploy that cannot write its $mark mark before filling $n" 2
  if cmp -s "$denv" "$st/env.before"; then pass "a deploy that cannot write its $mark mark fills no $n"; else bad "a deploy that cannot write its $mark mark fills no $n" "$(cat "$denv")"; fi
  rmdir "$st/state/$mark"; : > "$st/log"; dep "the run after the $mark mark could not be written" 0
  logged "that run fills $n and brings the stack up" "remove-orphans( --force-recreate)?$"
done

fresh; echo 1 > "$st/up_rc"; denv=$(envfile 'LANSTAGE_VERSION=dev\n'); dep "a deploy whose recreate on the new service key fails" 1
if [ "$(grep -c 'remove-orphans --force-recreate$' "$st/log")" = 2 ]; then pass "the rollback recreates every service on the new key too"; else bad "the rollback recreates every service on the new key too" "$(cat "$st/log")"; fi

fresh; denv=$(envfile 'LANSTAGE_VERSION=v0.1.0\n'); cp "$denv" "$st/env.before"; dep "deploy outside dev mode, without secrets" 0
if cmp -s "$denv" "$st/env.before"; then pass "deploy fills no secret outside dev mode"; else bad "deploy fills no secret outside dev mode" "$(cat "$denv")"; fi
fresh; denv=$st/missing.env; dep "deploy without an env file" 2
has "deploy says the env file is missing" "no $st/missing.env"
if [ ! -e "$denv" ]; then pass "deploy writes no env file of its own"; else bad "deploy writes no env file of its own" "$(cat "$denv")"; fi
exits "deploy --dry-run without an env file stops as the run would" 2 env STUB="$st" PATH="$stubs/bin:$PATH" LANSTAGE_ENV_FILE="$denv" setup/deploy --dry-run
has "deploy --dry-run says it would stop on the missing env file" "would stop: no $st/missing.env"
hasnt "deploy --dry-run without an env file claims no secret it would fill" "would generate"

# A plain user cannot make a file of group root, so a stat stub says the env file is one: a plain-user
# install must not try to give the rewritten file back to root's group (only root may chown).
sstub=$scratch/sstub; mkdir -p "$sstub"
# shellcheck disable=SC2016  # $1, $2 and $@ belong to the stub script
printf '#!/bin/sh\nif [ "$1 $2" = "-c %%u:%%g" ]; then echo "$(id -u):0"; else exec %s "$@"; fi\n' "$(command -v stat)" > "$sstub/stat"
chmod +x "$sstub/stat"
ifresh 'LANSTAGE_VERSION=dev\nLANSTAGE_SERVICE_KEY=\n'; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done
exits "a plain-user install on a user:root env file with an empty secret" 0 env STUB="$ist" PATH="$sstub:$istubs/bin:$PATH" LANSTAGE_ENV_FILE="$ienv" setup/install
hasnt "a plain-user install never tries to chown the env file" "cannot chown"
if grep -qE '^LANSTAGE_SERVICE_KEY=[0-9a-f]{64}$' "$ienv"; then pass "a plain-user install fills the empty secret"; else bad "a plain-user install fills the empty secret" "$(cat "$ienv")"; fi

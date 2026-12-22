# shellcheck shell=bash
# The setup/install section of setup/test.sh, which sources it: it uses that file's helpers
# (exits, has, logged, envfile, ...) and adds to its $fail. Not meant to run on its own.
# shellcheck disable=SC2154  # $unreachable, $scratch, $out, $docker_ok are set by setup/test.sh

echo "# install"
exits "install rejects an unknown option" 2 setup/install --bogus
has "install prints its usage" "usage: install"
exits "install fails against an unreachable daemon" 2 env DOCKER_HOST="$unreachable" setup/install
has "install names the unreachable daemon" "cannot reach the Docker daemon"
exits "install --dry-run fails against an unreachable daemon" 2 env DOCKER_HOST="$unreachable" setup/install --dry-run
if [ "$docker_ok" = 1 ]; then
  exits "install --dry-run --boot refuses an empty LANSTAGE_WEB_ALLOW" 2 env LANSTAGE_ENV_FILE="$(envfile 'LANSTAGE_WEB_ALLOW=\n')" setup/install --dry-run --boot
  has "install --boot names LANSTAGE_WEB_ALLOW" "LANSTAGE_WEB_ALLOW is empty"
  exits "install --dry-run --boot with an allow list" 0 env LANSTAGE_ENV_FILE="$(envfile 'LANSTAGE_WEB_ALLOW=192.0.2.1\n')" setup/install --dry-run --boot
  fw=$(grep -nE 'lanstage-firewall' <<<"$out" | head -1 | cut -d: -f1)
  up=$(grep -nE 'compose .*up' <<<"$out" | head -1 | cut -d: -f1)
  if [ -n "$fw" ] && [ -n "$up" ] && [ "$fw" -lt "$up" ]; then pass "install --boot puts the firewall in place before the stack starts"
  else bad "install --boot puts the firewall in place before the stack starts" "$out"; fi
  has "install --boot enables docker, lanstage-firewall and lanstage-stack at boot" "enable docker lanstage-firewall lanstage-stack"
  has "install --boot ends with check-boot" "check-boot"
  has "install --boot enables the auto-deploy timer" "enable --now lanstage-deploy.timer"
  n=$(grep -cE 'compose .*up' <<<"$out")
  if [ "$n" = 1 ]; then pass "install --boot starts the stack once"; else bad "install --boot starts the stack once ($n times)" "$out"; fi
  exits "install --boot validates deploy/.env, not the environment" 2 env LANSTAGE_WEB_ALLOW=192.0.2.1 LANSTAGE_ENV_FILE=/nonexistent setup/install --dry-run --boot
  has "install --boot ignores LANSTAGE_WEB_ALLOW from the environment" "LANSTAGE_WEB_ALLOW is empty"
  exits "install --dry-run --boot, existing .env" 0 env LANSTAGE_ENV_FILE="$(envfile 'POSTGRES_PASSWORD=x\nLANSTAGE_WEB_ALLOW=192.0.2.1\n')" setup/install --dry-run --boot
  has "install --boot reloads lanstage-firewall (or starts it)" "reload lanstage-firewall"
  hasnt "install --boot never restarts lanstage-firewall (that restarts Docker)" "restart lanstage-firewall"
  hasnt "install keeps a .env with its own password" "POSTGRES_PASSWORD"
  has "install fills an empty secrets key" "would generate LANSTAGE_SECRETS_KEY"
  has "install fills an empty VAPID key" "would generate LANSTAGE_NOTIFY_VAPID_PRIVATE_KEY"
  has "install fills an empty bot-admin key" "would generate LANSTAGE_BOT_ADMIN_KEY"
  has "install fills an empty service key" "would generate LANSTAGE_SERVICE_KEY"
  exits "install --dry-run, .env with the generated secrets" 0 env LANSTAGE_ENV_FILE="$(envfile 'POSTGRES_PASSWORD=x\nLANSTAGE_SECRETS_KEY=1:k\nLANSTAGE_NOTIFY_VAPID_PRIVATE_KEY=k\nLANSTAGE_BOT_ADMIN_KEY=k\nLANSTAGE_SERVICE_KEY=k\n')" setup/install --dry-run
  hasnt "install never replaces a set secret" "would generate"
  has "install asks for the platform's alert webhook" "would ask for LANSTAGE_PLATFORM_ALERT_WEBHOOK"
  exits "install --dry-run, .env with the webhook answered" 0 env LANSTAGE_ENV_FILE="$(envfile 'POSTGRES_PASSWORD=x\nLANSTAGE_PLATFORM_ALERT_WEBHOOK=\n')" setup/install --dry-run
  hasnt "install asks for the webhook only once" "would ask for LANSTAGE_PLATFORM_ALERT_WEBHOOK"
  hook=$(envfile 'POSTGRES_PASSWORD=x\n')
  # shellcheck disable=SC2016  # $1 is the inner shell's
  exits "the webhook question off a terminal writes nothing" 0 bash -c '. setup/lib.sh; dry=0; die() { exit 2; }; askwebhook "$1" </dev/null' _ "$hook"
  has "off a terminal it says how to set it" "no LANSTAGE_PLATFORM_ALERT_WEBHOOK in"
  if grep -q PLATFORM_ALERT "$hook"; then bad "the webhook question off a terminal writes nothing (written)" "$(cat "$hook")"; else pass "the webhook file is untouched"; fi
  if docker volume inspect lanstage_postgres-data >/dev/null 2>&1; then
    exits "install --boot refuses the example password on an initialised database" 2 env LANSTAGE_ENV_FILE="$(envfile 'POSTGRES_PASSWORD=change-me\nLANSTAGE_WEB_ALLOW=192.0.2.1\n')" setup/install --dry-run --boot
    has "install names the example password" "example POSTGRES_PASSWORD"
  else
    exits "install --dry-run --boot, .env with the example password" 0 env LANSTAGE_ENV_FILE="$(envfile 'POSTGRES_PASSWORD=change-me\nLANSTAGE_WEB_ALLOW=192.0.2.1\n')" setup/install --dry-run --boot
    has "install replaces the example password while no database exists" "would replace the example POSTGRES_PASSWORD"
  fi
  tmp=$(mktemp -d); cp -r setup deploy "$tmp/"; chmod o+w "$tmp/setup"
  exits "install --boot refuses a setup/ others can write to" 2 env LANSTAGE_ENV_FILE="$(envfile 'POSTGRES_PASSWORD=x\nLANSTAGE_WEB_ALLOW=192.0.2.1\n')" "$tmp/setup/install" --dry-run --boot
  has "install names the writable path" "writable by others"
  rm -rf "$tmp"
else
  skip "install --dry-run --boot" "no reachable Docker daemon"
fi

echo "# install: module images match the checkout (docker, git and curl are stubs)"
# Stub state in $ist: local_<m> is the "revision|local-changes" labels of lanstage-<m>:latest
# (no file = no image), remote_rev the revision of every registry image, head the checkout's HEAD,
# dirty its local changes, origin the origin remote (default a GitHub URL); pull_fail and
# build_fail make those fail.
istubs=$scratch/istubs; mkdir -p "$istubs/bin"
cat > "$istubs/bin/docker" <<'STUB'
#!/bin/sh
S=$STUB; echo "docker $*" >> "$S/log"
mod() { m=${1#lanstage-}; echo "${m%:latest}"; }
case "$1" in
  info|compose) exit 0 ;;
  volume) exit 1 ;;
  image) case "$5" in
      lanstage-*) [ -e "$S/local_$(mod "$5")" ] || exit 1; cat "$S/local_$(mod "$5")" ;;
      *) echo "$(cat "$S/remote_rev")|" ;;
    esac ;;
  pull) [ ! -e "$S/pull_fail" ] ;;
  tag) echo "$(cat "$S/remote_rev")|" > "$S/local_$(mod "$3")" ;;
  build) [ ! -e "$S/build_fail" ] || exit 1
    t=; rev=; lc=; prev=
    for a; do case "$prev" in
      -t) t=$a ;;
      --label) case "$a" in org.opencontainers.image.revision=*) rev=${a#*=} ;; lanstage.local-changes=*) lc=${a#*=} ;; esac ;;
    esac; prev=$a; done
    echo "$rev|$lc" > "$S/local_$(mod "$t")" ;;
esac
STUB
cat > "$istubs/bin/git" <<'STUB'
#!/bin/sh
S=$STUB; echo "git $*" >> "$S/log"
while [ $# -gt 0 ]; do case "$1" in -c) shift 2 ;; --no-optional-locks) shift ;; *) break ;; esac; done
case "$1" in
  rev-parse) [ -s "$S/head" ] && cat "$S/head" ;;
  status) cat "$S/dirty" 2>/dev/null || true ;;
  remote) cat "$S/origin" 2>/dev/null || echo "https://github.com/Example-Org/Example-Repo.git" ;;
  *) echo "git stub: unexpected: $*" >&2; exit 9 ;;
esac
STUB
# shellcheck disable=SC2016  # $* and $STUB belong to the stub script
printf '#!/bin/sh\necho "curl $*" >> "$STUB/log"; echo ok\n' > "$istubs/bin/curl"
chmod +x "$istubs/bin/"*
ihead=3333333333333333333333333333333333333333; istale=4444444444444444444444444444444444444444
# Every module with a Dockerfile, as setup/install walks them; a list here would miss new modules.
imods=$(for f in modules/*/Dockerfile; do m=${f#modules/}; echo "${m%/Dockerfile}"; done)
# ifresh [ENV]: the checkout is at $ihead; both local images and the registry's are stale
ifresh() {
  ist=$(mktemp -d "$scratch/ist.XXXXXX"); : > "$ist/log"; echo "$ihead" > "$ist/head"; echo "$istale" > "$ist/remote_rev"
  for m in $imods; do echo "$istale|" > "$ist/local_$m"; done
  # shellcheck disable=SC2034  # read by logged and notlogged in setup/test.sh
  stub=$ist; ienv=$(envfile "POSTGRES_PASSWORD=x\n${1:-LANSTAGE_VERSION=dev\n}")
}
inst() { local n=$1 want=$2; shift 2; exits "$n" "$want" env STUB="$ist" PATH="$istubs/bin:$PATH" LANSTAGE_ENV_FILE="$ienv" setup/install "$@"; }
ilocal() { if [ "$(cat "$ist/local_$2" 2>/dev/null)" = "$3" ]; then pass "$1"; else bad "$1 (lanstage-$2:latest is '$(cat "$ist/local_$2" 2>/dev/null)', want '$3')" "$(cat "$ist/log")"; fi; }

ifresh; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done; inst "install with images that match the checkout" 0
notlogged "install reuses images built from HEAD (no pull, no build)" "docker (pull|build|tag) "
logged "install starts the stack without building" "compose -f deploy/compose.yml up -d --wait --no-build"

# The service key (#1062): without it an installed host runs on compose's public placeholder.
ifresh; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done; ienv=$scratch/fresh.env; inst "install on a fresh host (no deploy/.env)" 0
if [ "$(grep -cE '^LANSTAGE_SERVICE_KEY=' "$ienv")" = 1 ] && grep -qE '^LANSTAGE_SERVICE_KEY=[0-9a-f]{64}$' "$ienv"
then pass "a fresh install writes one 64-hex LANSTAGE_SERVICE_KEY"; else bad "a fresh install writes one 64-hex LANSTAGE_SERVICE_KEY" "$(grep -E '^LANSTAGE_SERVICE_KEY' "$ienv")"; fi
skey=$(sed -n 's/^LANSTAGE_SERVICE_KEY=//p' "$ienv"); inst "install again on that host" 0
if [ "$(sed -n 's/^LANSTAGE_SERVICE_KEY=//p' "$ienv")" = "$skey" ]; then pass "a re-run keeps the generated service key"
else bad "a re-run keeps the generated service key" "$(grep -E '^LANSTAGE_SERVICE_KEY' "$ienv")"; fi
ifresh 'LANSTAGE_VERSION=dev\nLANSTAGE_SERVICE_KEY=an-operator-set-service-key-of-32-chars\n'; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done
inst "install with a service key already set" 0
if [ "$(grep -E '^LANSTAGE_SERVICE_KEY=' "$ienv")" = "LANSTAGE_SERVICE_KEY=an-operator-set-service-key-of-32-chars" ]; then pass "install never replaces a set service key"
else bad "install never replaces a set service key" "$(grep -E '^LANSTAGE_SERVICE_KEY' "$ienv")"; fi
ifresh; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done; inst "re-run of install on a host from before the service key" 0
if grep -qE '^LANSTAGE_SERVICE_KEY=[0-9a-f]{64}$' "$ienv"; then pass "a re-run adds the service key to an existing deploy/.env"
else bad "a re-run adds the service key to an existing deploy/.env" "$(cat "$ienv")"; fi
ifresh 'LANSTAGE_VERSION=dev\nLANSTAGE_SECRETS_KEYS_RETIRED=3:old\n'; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done; inst "install without a secrets key, beside a retired one" 0
if grep -qE '^LANSTAGE_SECRETS_KEY=4:' "$ienv" && grep -qx 'LANSTAGE_SECRETS_KEYS_RETIRED=3:old,1:bGFuc3RhZ2UtbG9jYWwtb25seS1zZWNyZXRrZXktMzI=' "$ienv"
then pass "a filled secrets key takes the next free version and keeps the retired keys"; else bad "a filled secrets key takes the next free version and keeps the retired keys" "$(grep SECRETS "$ienv")"; fi
# A release refuses compose's placeholder secrets key even as a retired one, and nothing was sealed with it there.
ifresh 'LANSTAGE_VERSION=v0.1.0\n'; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done; inst "install of a release without a secrets key" 0
if grep -qE '^LANSTAGE_SECRETS_KEY=2:' "$ienv" && ! grep -q 'LANSTAGE_SECRETS_KEYS_RETIRED=.' "$ienv"
then pass "a release install retires no placeholder secrets key"; else bad "a release install retires no placeholder secrets key" "$(grep SECRETS "$ienv")"; fi

ifresh; echo "$ihead" > "$ist/remote_rev"; rm "$ist/local_admin"; inst "install with stale or missing images, registry at HEAD" 0
logged "install pulls the dev image from the repo's registry" "docker pull -q ghcr.io/example-org/example-repo/hello:dev"
logged "install pulls a missing image too" "docker pull -q ghcr.io/example-org/example-repo/admin:dev"
logged "install tags the pulled image the way compose expects" "docker tag ghcr.io/example-org/example-repo/hello:dev lanstage-hello:latest"
notlogged "install builds nothing when the pull matches HEAD" "docker build "
ilocal "the stale hello image is replaced by HEAD's" hello "$ihead|"

ifresh 'LANSTAGE_VERSION=dev\nLANSTAGE_DEPLOY_IMAGES=registry.example.org/lanstage\n'; echo "$ihead" > "$ist/remote_rev"; inst "install with LANSTAGE_DEPLOY_IMAGES" 0
logged "install pulls from LANSTAGE_DEPLOY_IMAGES" "docker pull -q registry.example.org/lanstage/hello:dev"
ifresh "LANSTAGE_VERSION=\"dev\"\nLANSTAGE_DEPLOY_IMAGES='registry.example.org/lanstage'\n"; echo "$ihead" > "$ist/remote_rev"; inst "install with quoted values in deploy/.env" 0
logged "install reads quoted values from deploy/.env" "docker pull -q registry.example.org/lanstage/hello:dev"
ifresh; echo "git@github.com:Example-Org/Example-Repo.git" > "$ist/origin"; echo "$ihead" > "$ist/remote_rev"; inst "install with an ssh origin on GitHub" 0
logged "install derives the registry from an ssh origin" "docker pull -q ghcr.io/example-org/example-repo/hello:dev"
ifresh; echo "https://git.example.org/a/b.git" > "$ist/origin"; inst "install with an origin not on GitHub" 0
has "install says it has no registry" "no registry"
notlogged "install pulls nothing without a registry" "docker pull "

ifresh; inst "install with stale images, registry stale too" 0
has "install says why it builds" "hello: .*built from 4444444.*building"
logged "install builds the stale image from the checkout" "docker build .*-f modules/hello/Dockerfile"
logged "a local build gets the revision label" "docker build .*--label org.opencontainers.image.revision=$ihead"
ilocal "the rebuilt image is labelled with HEAD" hello "$ihead|"
notlogged "install never tags a stale pulled image" "docker tag "

ifresh; touch "$ist/pull_fail"; inst "install when the registry is unreachable" 0
has "install says private images need a registry login" "sudo docker login"
ilocal "install builds when the pull fails" admin "$ihead|"

ifresh; echo " M modules/hello/src/main.ts" > "$ist/dirty"; for m in $imods; do echo "$ihead|" > "$ist/local_$m"; done; echo "$ihead" > "$ist/remote_rev"
inst "install with local changes in the checkout" 0
has "install warns about local changes" "local changes"
notlogged "install with local changes does not pull" "docker pull "
logged "install with local changes marks the build" "docker build .*--label lanstage.local-changes=true"
ifresh; for m in $imods; do echo "$ihead|true" > "$ist/local_$m"; done; echo "$ihead" > "$ist/remote_rev"; inst "install after a build with local changes, now clean" 0
logged "install does not reuse an image built with local changes" "docker pull -q ghcr.io/example-org/example-repo/hello:dev"
ilocal "the image built with local changes is replaced" hello "$ihead|"

ifresh 'LANSTAGE_VERSION=v0.1.0\n'; echo "$ihead" > "$ist/remote_rev"; inst "install with a release version" 0
logged "install pulls the images of the release" "docker pull -q ghcr.io/example-org/example-repo/hello:v0.1.0"
notlogged "install with a release pulls no dev image" ":dev"
ilocal "the release image is tagged the way compose expects" hello "$ihead|"

ifresh; touch "$ist/pull_fail" "$ist/build_fail"; inst "install when pull and build both fail" 2
has "install names the module it cannot get" "admin"
has "install says it neither pulled nor built" "cannot pull or build"
notlogged "install starts nothing when an image is missing" "compose .*up"
ifresh 'LANSTAGE_VERSION=dev\nLANSTAGE_WEB_ALLOW=192.0.2.1\n'; touch "$ist/pull_fail" "$ist/build_fail"; inst "install --dry-run --boot does not build" 0 --dry-run --boot
notlogged "install --dry-run pulls, builds and tags nothing" "docker (pull|build|tag) "

ifresh; echo "$ihead|" > "$ist/local_admin"; inst "install --dry-run with one stale image" 0 --dry-run
has "install --dry-run says it would reuse a matching image" "would reuse lanstage-admin:latest"
has "install --dry-run says it would pull, or else build, a stale one, and why" "would pull ghcr.io/example-org/example-repo/hello:dev .*else build.*built from 4444444"
notlogged "install --dry-run changes no image" "docker (pull|build|tag) "

ifresh; : > "$ist/head"; inst "install outside a git checkout" 2
has "install says it needs the checkout's commit" "commit"
if grep -E '^ExecStart' setup/lanstage-stack.service | grep -q 'compose -f deploy/compose.yml up -d --wait' && ! grep -Eq '^ExecStart.*(pull|build)' setup/lanstage-stack.service
then pass "lanstage-stack at boot neither pulls nor builds"; else bad "lanstage-stack at boot neither pulls nor builds"; fi

echo "# install: the generated VAPID key"
# shellcheck source=setup/lib.sh
. setup/lib.sh
# A stub openssl that prints the DER of a fixed key (scalar 16 x 01, 16 x fe) in two writes, with a
# pause inside the scalar, as a pipe under load may deliver it.
vstub=$scratch/vstub; mkdir -p "$vstub"
cat > "$vstub/openssl" <<'STUB'
#!/usr/bin/env bash
printf '\x30\x77\x02\x01\x01\x04\x20'; printf '\x01%.0s' {1..16}; sleep 0.2
printf '\xfe%.0s' {1..16}; printf '\x00%.0s' {1..82}
STUB
printf '#!/bin/sh\nprintf "not a key"\n' > "$vstub/openssl-bad"
chmod +x "$vstub/openssl" "$vstub/openssl-bad"
run env PATH="$vstub:$PATH" bash -c 'set -o pipefail; . setup/lib.sh; newvapidkey'
if [ "$rc" = 0 ] && [ "$out" = "AQEBAQEBAQEBAQEBAQEBAf7-_v7-_v7-_v7-_v7-_v4" ]; then pass "the VAPID key is the DER's private scalar, base64url"
else bad "the VAPID key is the DER's private scalar, base64url (exit $rc)" "$out"; fi
ln -sf openssl-bad "$vstub/openssl"
run env PATH="$vstub:$PATH" bash -c 'set -o pipefail; . setup/lib.sh; newvapidkey'
if [ "$rc" != 0 ] || [ -z "$out" ]; then pass "no VAPID key from output that is not a P-256 key"; else bad "no VAPID key from output that is not a P-256 key" "$out"; fi
# 200 keys from the real openssl, 8 at a time: under that load a pipe cut short by `head` killed
# its writer with SIGPIPE, and pipefail turned that into no key (#428).
vkeys=$scratch/vkeys; mkdir -p "$vkeys"
for w in 1 2 3 4 5 6 7 8; do
  (for _ in $(seq 25); do newvapidkey 2>&1 || printf ' failed'; echo; done > "$vkeys/$w") &
done
wait
vbad=$(cat "$vkeys"/* | grep -cvE '^[A-Za-z0-9_-]{43}$')
vuniq=$(cat "$vkeys"/* | sort -u | wc -l)
if [ "$vbad" = 0 ] && [ "$vuniq" = 200 ]; then pass "200 VAPID keys, 8 at a time: each a 32-byte key, all different"
else bad "200 VAPID keys, 8 at a time: each a 32-byte key, all different ($vbad bad, $vuniq different)" "$(cat "$vkeys"/* | grep -vE '^[A-Za-z0-9_-]{43}$' | head -5)"; fi

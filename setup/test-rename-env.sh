# shellcheck shell=bash
# The setup/rename-env-to-lanstage section of setup/test.sh, which sources it: it uses that file's
# helpers (exits, has, hasnt, envfile, ...) and adds to its $fail. Not meant to run on its own.
# shellcheck disable=SC2154  # $scratch, $out are set by setup/test.sh

echo "# rename-env-to-lanstage"
r=setup/rename-env-to-lanstage
exits "rename-env rejects an unknown option" 2 $r --bogus
has "rename-env prints its usage" "usage: rename-env-to-lanstage"
exits "rename-env fails on a missing file" 2 $r "$scratch/none.env"
has "rename-env names the missing file" "cannot read $scratch/none.env"

secret=s3cr3t-value-never-printed
f=$(envfile "# The secrets key; CANCCU_SECRETS_KEYS_RETIRED takes old ones.\nPOSTGRES_PASSWORD=pg-$secret\nCANCCU_SECRETS_KEY=1:$secret\nCANCCU_SECRETS_KEYS_RETIRED=\nCANCCU_VERSION=dev\n")
chmod 600 "$f"; before=$(cat "$f")
exits "rename-env dry run" 0 $r "$f"
has "rename-env dry run names each key" "would rename CANCCU_SECRETS_KEY -> LANSTAGE_SECRETS_KEY"
has "rename-env dry run counts the keys" "3 keys"
hasnt "rename-env never prints a value" "$secret"
if [ "$(cat "$f")" = "$before" ] && ! ls "$f".before-lanstage-* >/dev/null 2>&1; then pass "rename-env dry run changes nothing"
else bad "rename-env dry run changes nothing" "$(cat "$f")"; fi

exits "rename-env --apply" 0 $r --apply "$f"
hasnt "rename-env --apply never prints a value" "$secret"
has "rename-env --apply names the backup" "backup: $f\.before-lanstage-"
b=$(find "$(dirname "$f")" -maxdepth 1 -name "$(basename "$f").before-lanstage-*" | head -1)
if [ -n "$b" ] && [ "$(cat "$b")" = "$before" ] && [ "$(stat -c %a "$b")" = 600 ]; then pass "rename-env keeps the old file as a private backup"
else bad "rename-env keeps the old file as a private backup" "$(ls -l "$f".before-lanstage-* 2>&1)"; fi
want=$(printf '%s\n' "# The secrets key; CANCCU_SECRETS_KEYS_RETIRED takes old ones." "POSTGRES_PASSWORD=pg-$secret" \
  "LANSTAGE_SECRETS_KEY=1:$secret" "LANSTAGE_SECRETS_KEYS_RETIRED=" "LANSTAGE_VERSION=dev")
if [ "$(cat "$f")" = "$want" ]; then pass "rename-env --apply renames the keys and keeps values, comments and other keys"
else bad "rename-env --apply renames the keys and keeps values, comments and other keys" "$(cat "$f")"; fi
if [ "$(stat -c %a "$f")" = 600 ]; then pass "rename-env --apply keeps the file's mode"; else bad "rename-env --apply keeps the file's mode" "$(stat -c %a "$f")"; fi
exits "rename-env a second time" 0 $r --apply "$f"
has "rename-env a second time has nothing to rename" "nothing to rename"

f=$(envfile "CANCCU_VERSION=dev\nLANSTAGE_VERSION=v1\n"); before=$(cat "$f")
exits "rename-env refuses a key set under both names" 1 $r --apply "$f"
has "rename-env names the key set twice" "LANSTAGE_VERSION is set already"
if [ "$(cat "$f")" = "$before" ]; then pass "rename-env changes nothing on a refusal"; else bad "rename-env changes nothing on a refusal" "$(cat "$f")"; fi

f=$(envfile "CANCCU_DATABASE_URL=postgres://canccu_app:$secret@db/canccu\n")
exits "rename-env with an old name in a value" 0 $r "$f"
has "rename-env names a value that holds the old name" "check the value of LANSTAGE_DATABASE_URL by hand"
hasnt "rename-env does not print that value" "$secret"

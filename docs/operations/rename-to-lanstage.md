# Rename a host's stack to lanstage

Every internal name changed from `canccu` to `lanstage` in one PR ([0036](../decisions/0036-internal-names-are-lanstage.md), #1317): the `CANCCU_*` keys of `deploy/.env`, the systemd units (`canccu-*` → `lanstage-*`), the firewall chain (`CANCCU-FIREWALL` → `LANSTAGE-FIREWALL`), the deploy state directory (`/var/lib/canccu-deploy` → `/var/lib/lanstage-deploy`) and the Compose project (`canccuplatform` → `lanstage`), so its containers, images and volumes too. A host installed before that PR runs these steps once, in order, in its checkout (the folder `setup/install --boot` ran in), as the user who owns it, with `sudo` where shown.

The new Compose project starts with **new, empty volumes**: the demo event is seeded again (step 5), and sign-ins, the event's owner, paired screens and anything made by hand start over. The old volumes (`canccuplatform_postgres-data`, `canccuplatform_valkey-data`, `canccuplatform_files`, `canccuplatform_deploy-status`, `canccuplatform_render-socket`) stay untouched until the product owner removes them (step 6).

## 1. Stop the old auto-deploy and the old stack
Best just before the PR merges, so the old auto-deploy never runs the new code:

```sh
sudo systemctl disable --now canccu-deploy.timer
sudo systemctl stop canccu-deploy.service canccu-stack.service
sudo systemctl disable canccu-stack.service
docker compose -p canccuplatform down
```

`down` removes the old containers and network and keeps the volumes and images. `stop` is not enough: it keeps the old network, and both projects claim the same fixed IPv6 subnet, so the new stack could not make its own. `down -v` is never used here: the old volumes are kept. If the PR merged first and an auto-deploy run already started the new project beside the old one, take it down with its fresh volumes, which hold nothing yet (it ran without the renamed keys): `docker compose -f deploy/compose.yml down -v` after `git pull`. That run also wrote fresh `LANSTAGE_*` secrets into `deploy/.env` (`setup/deploy` fills the ones the file lacks, and on a dev host adds `LANSTAGE_SECRETS_KEYS_RETIRED`), and step 2 refuses while a key is set under both names. Before the rename every `LANSTAGE_` line is one of those: list them with `grep -n '^LANSTAGE_' deploy/.env`, delete them, keep the `CANCCU_` ones (they hold the keys the old data was sealed with), then go on.

## 2. Rename the keys in `deploy/.env`
Bring the checkout to main, then look at the dry run before it writes:

```sh
git pull --ff-only
setup/rename-env-to-lanstage            # dry run: lists each key it would rename
setup/rename-env-to-lanstage --apply    # renames them; keeps deploy/.env.before-lanstage-<time>
```

It prints key names only, never a value, and changes only keys at a line's start (`CANCCU_X=` → `LANSTAGE_X=`); `POSTGRES_PASSWORD` and comments stay as they are. It refuses, and changes nothing, when a key is set under both names. When it says `check the value of LANSTAGE_X by hand`, that value names an old role, database or path: edit it to the `lanstage` name. The backup holds the secrets too: keep it private (it has the file's own mode) and remove it once the new stack runs.

## 3. Install the new units
```sh
sudo setup/install --boot
```

It installs and enables `lanstage-firewall.service`, `lanstage-stack.service`, `lanstage-deploy.service` and `lanstage-deploy.timer`, puts the `LANSTAGE-FIREWALL` chain in place first in `DOCKER-USER`, and starts the stack (step 4). The old firewall unit stays enabled until step 6; it runs the same `setup/firewall` from this checkout, so both apply the same allow list.

## 4. Start the new stack
`setup/install --boot` started it through `lanstage-stack.service`. Check it, and start it by hand if it is not up:

```sh
systemctl status lanstage-stack --no-pager
docker compose -f deploy/compose.yml ps
curl -s http://127.0.0.1/api/hello/health
sudo systemctl start lanstage-stack     # only if it is not running
```

Health names the commit and says `"status":"ok"`. The volumes are now `lanstage_postgres-data` and the others of `docker volume ls --filter label=com.docker.compose.project=lanstage`.

## 5. Seed the demo event again
The new deploy state directory is empty, so the next auto-deploy run seeds the demo event ([dev-server.md](dev-server.md)). Run it now instead of waiting:

```sh
sudo systemctl start lanstage-deploy
journalctl -u lanstage-deploy -n 50 --no-pager
```

The log ends with the seed's lines (`dev-seed` of admin, agenda, pizza, moments, tournament and screen). Then sign in again as the superadmin and pair the screens again ([dev-server.md](dev-server.md)).

## 6. Later: remove the old units, and the old volumes
Only once the product owner says so, after the new stack has run well:

```sh
sudo systemctl disable canccu-firewall.service canccu-stack.service canccu-deploy.timer
sudo rm /etc/systemd/system/canccu-firewall.service /etc/systemd/system/canccu-stack.service \
  /etc/systemd/system/canccu-deploy.service /etc/systemd/system/canccu-deploy.timer
sudo systemctl daemon-reload
sudo systemctl reset-failed
sudo rm -r /var/lib/canccu-deploy
# The old chain, until the next reboot drops it:
for t in iptables ip6tables; do
  while sudo "$t" -D DOCKER-USER -j CANCCU-FIREWALL 2>/dev/null; do :; done
  sudo "$t" -F CANCCU-FIREWALL && sudo "$t" -X CANCCU-FIREWALL
done
sudo setup/firewall check
```

The old volumes and images stay until the product owner removes them, separately and by hand; this deletes the old data for good:

```sh
docker volume rm canccuplatform_postgres-data canccuplatform_valkey-data canccuplatform_files \
  canccuplatform_deploy-status canccuplatform_render-socket
docker image ls --format '{{.Repository}}:{{.Tag}}' | grep '^canccuplatform-' | xargs -r docker image rm
rm deploy/.env.before-lanstage-*
```

## A database carried over
The stack's database roles carry the old name in a cluster from before 0036. `deploy/postgres/roles.sql`, which the `db-roles` service runs as the superuser at every start, renames each `canccu_*` role to its `lanstage_*` name before anything else, so grants, owned tables, RLS policies and the data follow; `deploy/test-roles.sh` tests it on the stack. The superuser and the database themselves keep the names their volume was made with, which is why a host takes new volumes (above) instead.

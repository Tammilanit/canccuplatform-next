# 0036. Every internal name becomes lanstage

- **Status:** Accepted (supersedes item 4 of [0035](0035-the-product-is-lanstage.md); amends the prefix of [0017](0017-naming.md))
- **Date:** 2026-12-19

## Context
[0035](0035-the-product-is-lanstage.md) named the product LANstage and kept the internal names on the working name `canccu`, because renaming them would cost a migration and buy nothing a person sees. The product owner decided the same day (#1317) to rename them before the platform goes public: the names show in image names, cookies, headers, page markup, the Compose project and every log line, so an outside contributor or operator sees them. Nothing is live and there is no real data, so this is the cheapest moment.

## Decision
1. **Every platform name uses the `lanstage` prefix,** in the forms 0017 set for the old one: `LANSTAGE_` environment variables, `@lanstage/` npm, `lanstage-` / `lanstage_` Python distributions and imports, `lanstage_` cookies and Postgres roles, `lanstage-` / `--lanstage-` CSS classes and custom properties, `x-lanstage-` headers, `lanstage-` systemd units, the `LANSTAGE-FIREWALL` chain, `lanstage` loggers, Valkey key prefixes and the Postgres superuser and database, and the Compose project `lanstage` with its volumes and images.
2. **One PR renames it all,** the contracts with the code. The renames are breaking contract changes, accepted because nothing is live.
3. **Roles are renamed, not remade.** `deploy/postgres/roles.sql` renames each old-name role to its `lanstage_` name before it creates any role, so a database carried over keeps its grants, policies and data. A host takes new volumes with the new Compose project and seeds its demo event again ([the runbook](../operations/rename-to-lanstage.md)).
4. **`scripts/check-naming` refuses the old name** anywhere, in any case. Its exceptions are listed in the script and in [docs/ci.md](../ci.md#naming): the legacy repos' names (this repo's own until the switch among them), the dispatcher's own names, a separate product, the legacy inventories, the records of the name (0017, 0035 and this one), and the rename's runbook and tools.

## Consequences
- A host installed before this record runs [docs/operations/rename-to-lanstage.md](../operations/rename-to-lanstage.md) once; its old volumes stay until the product owner removes them.
- Sessions, cookies and Discord buttons made under the old names stop working; everyone signs in again.
- The repo's own name is unchanged until the switch, when the product owner renames it on GitHub ([0035](0035-the-product-is-lanstage.md) item 5).

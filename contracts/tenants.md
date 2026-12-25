# Tenants contract

Every event is a tenant on one shared stack ([0013](../docs/decisions/0013-multi-tenant-core.md)). The `tenants` module owns the registry of events, their hostnames, venues, users, roles and membership, each event's access settings, feature flags and lifecycle, event series, and the audit log. Every other module builds on it: it learns its tenant from the request's hostname through the kit, and reads everything here through this API or the kit's cache, never from the tenants module's tables ([0008](../docs/decisions/0008-contract-first.md)).

**Machine-readable API: [tenants.openapi.yaml](tenants.openapi.yaml)** (OpenAPI 3.1). It is the source for paths, fields and status codes; this file explains them and adds the rules and events. Conventions (field names, times, error body): [README.md](README.md#conventions).

## Words
- **Tenant** or **event:** one event, for example one weekend LAN. The words are used interchangeably; "event" in a module contract means a tenant, never a bus event.
- **Platform:** the shared stack itself, with the things that belong to no event (venues, users, series, the hostname registry).
- **Guest:** a request without a session: a person without an account, or not signed in. Guests stay anonymous. **Member:** a signed-in user who belongs to the event (an attendee): they joined from the venue or through the event's own link, or an event admin added them (see Users, roles and membership). **Event admin**, **superadmin:** the two roles (see Roles).

## Tables: global and per tenant
Postgres row-level security guards every tenant table (0013 items 5–6). A global table has no `tenant_id` of its own, is not under RLS and is read before a tenant is set. A global table exists only on the kit's allow-list ([#49](../docs/roadmap.md#2b-tenancy-foundation)); adding one changes that list.

| Table (owner) | Scope | Holds |
|---|---|---|
| tenants (tenants) | global | The registry row: id, name, status, time zone, dates, venue id, series id and the access settings below. A plain reference to a venue and a series, nothing else of other tenants |
| hostnames (tenants) | global | Each hostname and its tenant, as a plain foreign key; also held hostnames |
| venues (tenants) | global | Name, addresses and the venue profile |
| users (tenants) | global | Id, name, the privacy flags, the superadmin flag and an audit reference (see Audit log) |
| user identities (tenants) | global | A user's sign-in identities: provider, subject, `mfa_enabled` and when it was linked; one row per (provider, subject) (see [Sign-in identities](#sign-in-identities)) |
| series (tenants) | global | A series' name; its events point to it |
| platform audit (tenants) | global | Audit entries with no tenant: venues, hostnames, tenant creation and deletion, superadmins, user deletion |
| Device identity (screen) | global | Owned by the screen contract (0013 item 34); not part of this contract |
| event admins, members, feature flags, venue info, audit, support windows, storage counts (tenants) | per tenant | `tenant_id` under RLS |
| Everything else, in every module | per tenant | `tenant_id` under RLS, unless that module's contract adds a table to the allow-list |

Series and platform audit are added to 0013 item 6's list of global tables: a series spans events, and an audit entry about a venue or a hostname belongs to no single event.

## Resolving the tenant
- The tenant comes from the request's hostname, looked up exactly (lowercase, port dropped) among `active` hostnames. Never from a path, query or body field, and never from the `Host` header of a request Caddy did not forward. An unknown host gets 404 with no body detail, and the edge Caddy gets no certificate for it.
- Outside resolution (0013 item 2): the platform's own hostnames (the central sign-in host and the superadmin hostname, both from the environment and never registrable), `GET /health`, and the IP-mode demo stack in CI, which serves the demo tenant on an unregistered host only while `platform.version` is `dev` and the demo tenant is the only tenant.
- **For the IP-mode demo stack:** the kit asks `GET /internal/tenants/ip-mode` for a request whose host is an IP address. It answers the demo tenant's `TenantContext`, the same as `resolve` would, only while the tenants module's own version is `dev` and `demo` is the only tenant; otherwise 404. So every module runs IP mode the same way, without a loader of its own.
- **For modules:** the kit resolves and caches the tenant through `GET /internal/tenants/resolve?host=` (the `TenantContext` in the OpenAPI file: id, status, time zone, access settings, the venue's addresses and the feature flags) and drops its cache on the tenants events. A module never reads the registry itself.
- **Another event by its id:** `GET /internal/tenants/tenants/{tenant_id}` answers the same `TenantContext`, in every status, or 404 for a deleted or unknown id. It is for the few module actions that span events, such as Screen's device moves (the target event's venue) and a moved device's home URL (its current event's `primary_hostname`, [screen.md](screen.md#moving-renaming-revoking)). A module never serves a request by it: the request's own tenant still comes from its hostname.
- **The live events:** `GET /internal/tenants/tenants?status=live` → `tenants`, each with `tenant_id`, `name` and `ends_at`, ordered by id. It is for admin's alert window, which sends alerts only for a live event, and its "until the event ends" mute ([admin.md](admin.md#alerts-and-incidents)). `status=any` (additive, #1529) answers every event in every status the same way, for admin's forgetting of a deleted user in every event that may name them ([admin.md](admin.md#deleted-events-and-people)); any other `status` is 400.
- Absolute URLs (links in DMs, push, QR codes) use the tenant's `primary_hostname`, never the request's `Host` header (0013 item 10). One exception: the screen kiosk's pair QR, which the kiosk builds in the browser from its own page address ([screen.md](screen.md#pairing)). That address is one of the event's own `active` hostnames, since the page would not load otherwise, and it comes from the browser, not from a `Host` header; the kiosk has no device yet and gets no hostname from the server.
- **Internal endpoints** live under `/internal/tenants/`, not `/api/`. The edge Caddy routes only `/api/<module>/` and `/<module>/`, so they are reached only on the stack's internal network: by the kit, the other modules and Caddy's `ask`.

## Tenants
A tenant (`Tenant` in the OpenAPI file):

| Field | Meaning |
|---|---|
| `id` | Set by the superadmin at creation and never changed: lowercase letters, digits and `-`, 3–32 characters, starting with a letter. It appears in keys, streams (`t:<id>:events:<module>`) and file paths (`/files/<id>/<module>/`). An id is never reused, also after the tenant is deleted (409 `tenant_exists`), so held hostnames and old links can never point to a new event |
| `name` | The event's name for people |
| `status` | `draft`, `live` or `archived` (see Lifecycle) |
| `time_zone` | IANA zone, e.g. `Europe/Berlin`. People see every time of the event in it; modules read it here |
| `starts_at`, `ends_at` | The event's dates, both optional while `draft` |
| `venue` | `{"id", "name"}` of its venue, or `null` (online event, or not chosen yet) |
| `series_id` | Its series, or `null` |
| `primary_hostname` | The hostname for absolute URLs; `null` until the first hostname is added, or while none is `active`. No absolute URL can be built then |
| `info_page_mode` | `public`, `venue_only` or `sign_in` (see Access) |
| `membership` | `venue_or_link` (a signed-in user joins from one of the venue's addresses or with the event's own join link; the default) or `closed` (only event admins add members). See Users, roles and membership |
| `admin_access` | `internet` (default) or `restricted` (see Access) |
| `short_name` | At most 24 characters, for narrow screens such as the shell's header on a phone; empty when not set |
| `description` | The event's poster text, at most 500 characters; empty when not set |
| `contact_user_id` | The event's contact person, one of the people with a role in admin, or `null`. Event admins only (`Tenant`), never guests |
| `venue_ip_check` | `{"enabled", "disabled_until", "reason"}` (see Access) |
| `archived_at`, `presence_delete_at`, `personal_anonymise_at` | Set when archived (see Privacy and retention) |
| `storage_quota_bytes` | The most bytes the event's files may take, across all its modules: 2 GiB (2,147,483,648) unless the superadmin sets another (see [Storage quota](#storage-quota)) |
| `revision` | +1 on every change, for optimistic concurrency |
| `storage` | Where the event's uploads go, a `StorageTarget` (see [Event storage](#event-storage)); in the superadmin's registry reads only |

- `GET /api/tenants/current` → the request's tenant, readable by anyone, also guests, so pages can decide what to show. Guests see the public fields only (`PublicTenant`: no access settings beyond `info_page_mode`, no revision). While the event is `draft`, a guest gets only `{"id", "status"}` (`DraftTenant`), so a page can say "not open yet" without showing the event.
- `PATCH /api/tenants/current` with `revision` changes `name`, `short_name`, `description`, `contact_user_id`, `time_zone`, `starts_at` and `ends_at` (right `tenants.event.write`), and the access settings `info_page_mode`, `membership` and `admin_access` (right `tenants.access.write`, role only: see Users, roles and membership). A request that changes both needs both. A stale `revision` is 409 `version_conflict`. Emits `tenants.tenant.changed`.
- The venue, the series and the hostnames are the superadmin's (see Superadmin): they decide who may use a venue's screens and which names point to the event.
- For the event's own Event page (right `tenants.event.write`, read only): `GET /api/tenants/current/hostnames` → each of its hostnames with `hostname`, `kind`, `status` and `primary`, the primary first; `GET /api/tenants/current/venue` → its venue's `id`, `name` and `addresses`, or 404 `not_found` without a venue.

**Settings.** A tenant's settings are of two kinds. Its own (time zone, dates, access, membership) are the fields above. Each module's settings are per tenant through the admin settings API ([admin.md](admin.md#settings)), for the request's tenant (0013 item 18).

## Storage quota
Each event has one quota for every file its modules keep in the shared files volume (today screen's assets, renders and photos, and theming's packages), so one event cannot fill the disk of the others (0013 item 27). The venue info's floor plan does not count: it is at most 10 MB, and the platform copies it in when the event gets its venue, which must never fail on the quota. The event holds one copy at a time: a new copy or an event admin's upload replaces it in place, and no old copies are kept.

- **The quota** is the tenant's `storage_quota_bytes`: 2 GiB by default, set by the superadmin at creation or later on `PATCH /api/tenants/registry/{tenant_id}` (audited; emits `tenants.tenant.changed` with `storage_quota_bytes` in `changed`). Lowering it under what is used deletes nothing: it only refuses new files until the event is under it again.
- **The count** is per event and per module, held by the tenants module, so modules never read each other's files. A file counts once by its stored bytes: identical bytes a module shares by content (screen's content-addressed files) count once.
- **Reserve before writing:** before it writes a file, a module calls `POST /internal/tenants/storage/reserve?tenant_id=` with `module` and `bytes`. The check and the add are one step, so two uploads at once never both pass. Over the quota is 413 `storage_quota_exceeded`, which the module passes on to its client unchanged (code and message); an archived event is 409 `event_archived`. A module counts only its own files: `module` must be the calling module, as its service identity names it, or the reserve and the release below are 403 `service_forbidden`, so one module cannot release another's bytes and let the event pass its quota.
- **Release:** when a module deletes a file, or failed to write one it reserved, it calls `POST /internal/tenants/storage/release?tenant_id=` with the same fields; the count never goes below 0. Works in every status, since retention deletes files of archived events.
- **Repair:** `PUT /internal/tenants/storage/modules/{module}?tenant_id=` with `bytes` sets the module's count to what its files of the event take, as the module counted them; for a count that drifted (a crash between a reserve and its release). It ignores the quota. The module counts its files and its open reservations (bytes reserved for files not yet written or not yet released), so an upload under way while it counts is not lost from the count.
- **Reading:** `GET /api/tenants/current/storage` → `quota_bytes`, `used_bytes` and the bytes per module, for members and event admins, so an upload form shows what is left. Like a request that needs a right, it follows `admin_access` (403 `admin_access_restricted` from outside the venue and Tailscale while it is `restricted`, see Admin access). All three internal paths answer the same shape, and so does `GET /internal/tenants/storage?tenant_id=`, the read by the event's id in every status, for admin's "storage nearly full" alert ([admin.md](admin.md#alerts-and-incidents)).
- **Clone and delete:** a clone's copied files count against the new event. Each module's clone is all or nothing: it reserves the bytes of everything it will copy in one reserve before it copies, so a clone over the quota is 413 `storage_quota_exceeded` with nothing copied; a copy that fails after the reserve deletes what it wrote and releases the bytes. Each module's clone stands alone, so another module's part may already have run. Deleting a tenant deletes its counts with its files.

## Event storage
An event keeps its files on the platform volume within its quota (the default), or in its own S3-compatible bucket (#949, [plan](../docs/plans/issue-949.md); D25 and D31 of [step 7](../docs/briefs/step-7-tournament/decisions.md)). The platform volume is always the first stop: a module writes, reserves and releases exactly as under Storage quota, then *offers* the file here, and the mover in this module takes it to the bucket. When the bucket is unreachable the file stays on the platform and is retried, so nothing is lost.

- **Who sets it:** the event's admins on admin's Event page, right `tenants.event.write`: `GET /api/tenants/current/storage/target` → a `StorageTarget`; `POST …/storage/target/test` with a `StorageSetting` → Test connection; `PUT …/storage/target` with a `StorageSetting` and the `version` read. The superadmin also on `PATCH /api/tenants/registry/{tenant_id}` with `storage`. A save runs the test first and saves nothing when it fails (422 `storage_test_failed`, with `error.test`: `step` and `code`). Audited; emits `tenants.tenant.changed` with `storage` in `changed`.
- **The secret** is sealed with the kit's secrets box and never read back: no read, audit entry, event, log line or page carries it; a read says `secret_set` and `tested_at`. A setting that leaves `secret` out keeps the stored one only for the same `endpoint`, `bucket`, `prefix` and `access_key_id`, otherwise 422 `secret_required`, so a stored key goes only where it was tested (not to another event's prefix in a shared bucket either).
- **The address guard:** a bucket the event's admins set must be https on port 443, and every address its name resolves to must be public (no loopback, private, link-local, CGNAT or Tailscale, multicast or reserved address), and not one of the platform's own hostnames. It is checked at every connection, not only at save, and the request goes to the checked address. The superadmin's target (`set_by: platform`) may be http at a private address, for a MinIO at the venue. Test connection writes `<prefix>lanstage-test/<random>.txt`, reads its size back and deletes it; it fails at `head` with `integrity` when the size differs or the PUT's ETag is not the MD5 of what was written (a bucket with KMS encryption, where the mover could never check a copy); at most 10 tests per event in 10 minutes (saves included), else 429 `rate_limited`.
- **What moves:** what people upload: screen's assets and photo-wall photos, tournament's photos and score screenshots, pizza's receipt photos. Theming's packages, screen's renders and player bundles, admin's event profile and the venue floor plan stay on the platform, so an unreachable bucket never unstyles a page or blanks a screen. An event on a bucket keeps its attendees' receipt photos there: the event chose its bucket and is the controller of that data.
- **Offer:** `POST /internal/tenants/storage/offer?tenant_id=` with `module`, `path` (inside the module's tree) and `bytes` → `{"moves"}`. `false`: the event keeps its files on the platform, or the module's files do not move. Offering the same file again with the same size changes nothing, so a module may offer all its files again (its hourly upkeep does). An offer that fails leaves the file on the platform, served from there.
- **The mover** runs in this module's 30 s timers. A file leaves the platform only once the bucket holds a checked copy (the PUT's ETag equals the MD5 of what was sent, and a HEAD shows the size); then its local copy is deleted and its bytes are released from the quota. A failure keeps the file and retries it after 60 s, doubling to at most 1 h, for ever. The object key is `<prefix><module>/<path>`, the same tree as `/files/<tenant>/<module>/`.
- **The quota** counts only the bytes on the platform volume (the Repair above subtracts the module's files in the bucket from the count it sends, since a module counts by its own records): files waiting to move and files that stay. A file in the bucket is released from it; the bucket has its own limits. While the bucket is unreachable the quota caps what piles up, and a full quota refuses new uploads with 413 `storage_quota_exceeded` as before.
- **Reading a moved file:** `POST /internal/tenants/storage/read-url?tenant_id=` with `module` and `path` → `url` (a presigned GET for 300 s), `address` (the one the guard checked; the module connects to it) and `expires_at`; 404 `not_stored` when the file is not in the bucket, 503 `storage_unavailable` when the guard refuses the address. The module streams the object through its own handler: browsers and screens never see the bucket, and the URL is never logged or sent on.
- **Deleting:** `POST /internal/tenants/storage/forget?tenant_id=` with `module` and `path` → `{"local"}`. `true`: the file is on the platform and the module deletes it (also when an upload that a switch back to the platform cut short left a copy in the old bucket, which the mover deletes). `false`: it is in the bucket; the mover deletes it there, retried until it goes, also for retention and privacy deletes. Either way the module releases the file's bytes exactly as before: a file in the bucket left the count when it moved, so forget counts its bytes again, and a module never needs to know where a file was. A release that comes before the forget (screen's order) finds those bytes already out of the count and stops at 0; what it could not take, up to the module's bytes in the bucket, is kept and taken off what the forget counts again, so either order balances (the Repair clears it). When the module's delete and an upload under way meet, the module's call wins.
- **A change of bucket** applies to new files only. Files already in the old bucket stay there, readable and deletable with the old setting's sealed credentials, until the last is gone; nothing is copied in bulk. Files still waiting to move follow the change: back on the platform they stay there, and for a new bucket they go to it; a copy an upload under way had just written to the old bucket is deleted there. A change that keeps the endpoint, bucket and prefix (a new secret key, region or path style) puts files at the same keys, so an upload under way finishes and its copy stays. Every change makes the waiting files try again at once and clears their `failing_since` and `last_error`, so a new secret key after a revoked one (`denied`) takes effect without waiting out the backoff.
- **What the event sees:** `GET /api/tenants/current/storage` adds `remote`: `null` on the platform, otherwise the `bucket`, the files and bytes still waiting (`pending_items`, `pending_bytes`), since when one has been failing (`failing_since`) and the last error's code (`last_error`: `unreachable`, `blocked`, `denied`, `no_bucket`, `integrity` or `failed`; never the bucket's own text).
- **Backup:** files in an event's bucket are outside the platform's backup and restore; they are the event's own.

## Lifecycle
`draft` → `live` → `archived`, and `draft` → `archived` for an event that never runs. Nothing goes back; an archived event comes back only as a new event cloned from it.

- **draft:** created by the superadmin. Event admins and the members they add use it fully; guests get nothing, whatever the info-page mode, and nobody can join by themselves, whatever `membership` says, so an event is prepared out of sight.
- **live:** the event is on. The platform's deploy hold counts live tenants (0013 item 22).
- **archived:** read-only. Every write in every module gets 409 `event_archived`. Excepted: deleting data (privacy deletes, leaving the event, retention, deleting the tenant) and the audit log's own appends. Reads follow the info-page mode as before.
- `POST /api/tenants/current/status` with `{"status", "revision"}`. Right `tenants.lifecycle.write`. A transition not listed is 409 `invalid_transition`. Emits `tenants.status.changed`.

## Hostnames
- A tenant has one or more hostnames, exactly one of them `primary`. Each hostname points to one tenant.
- `kind`: `platform` (a name directly under the platform domain, covered by the wildcard certificate; `active` at once) or `custom` (any other name; 0013 items 9 and 12).
- A `custom` hostname starts `pending`: the superadmin's client shows the TXT record (`_lanstage-verify.<hostname>` with the given token). `POST …/verify` looks it up; when it matches the hostname becomes `active`, otherwise 409 `verification_failed`. Only then does the `ask` endpoint allow a certificate for it.
- **Removing** a hostname makes it `held` for 30 days (`held_until`): it resolves to nothing and cannot be added to another tenant (409 `hostname_held`). The superadmin may add it back to the same tenant. After the hold the row is deleted.
- The platform's own hostnames are refused (409 `hostname_reserved`); a hostname in use is 409 `hostname_taken`.
- **Caddy's `ask`:** `GET /internal/tenants/ask?domain=` → 200 for an `active` hostname, otherwise 404.

## Venues
A venue is a place where events happen. Venues are global rows managed by the superadmin (0013 item 33).

| Field | Meaning |
|---|---|
| `id`, `name` | Set by the superadmin |
| `addresses` | CIDR prefixes, IPv4 and IPv6, as the remote VM sees the venue: its public NAT address or prefix (`192.0.2.10/32`, `2001:db8:1::/48`). A plain address means a single host |
| `profile` | The venue's lasting data (below) |
| `revision` | For optimistic concurrency |

- An event points to at most one venue. Several events may use one venue, at different times or at once; they share its addresses, so the check that tells their screens apart is the device token in the app (the screen contract), never the firewall.
- The devices that stay at a venue are Screen's global device rows with this venue's id (0013 item 34). Screen reads the venue through this API.
- A venue that an event points to cannot be deleted (409 `venue_in_use`).

### Venue profile, copied into each event
The venue owns its lasting data, and each new event gets a copy of it ([0022](../docs/decisions/0022-product-vision.md)).

- The profile: `house_rules` (text, up to 20,000 characters), `wifi` (a list of networks: `ssid`, `password`, `note`, `visibility`), `floor_plan` (an image, PNG, JPEG or WebP, up to 10 MB; SVG is refused because uploads are served as data, 0013 item 21). The screens at the venue are Screen's devices (above); they are not copied, because a device serves one event at a time and only the superadmin moves it.
- **Copy-in, not a live link:** when an event gets its venue (at creation, or when the superadmin changes it), the venue's profile is copied into the event's **venue info** (per tenant), replacing any earlier copy, and `tenants.venue_info.changed` is emitted with `copied: true`. Later edits of the venue do not change existing events; the event admin may copy again with `POST /api/tenants/current/venue-info/copy`.
- Event admins edit the event's copy: `PUT /api/tenants/current/venue-info` and `PUT /api/tenants/current/venue-info/floor-plan`, right `tenants.venue_info.write`. Emits `tenants.venue_info.changed`. The event's copy also has the venue's street `address` (at most 300 characters, empty when not set); a `PUT` that leaves `address` out keeps it as it is.
- Reading: `GET /api/tenants/current/venue-info` and `…/floor-plan` are info pages and follow the info-page mode. A Wi-Fi network's `visibility` is `public` (everyone the mode lets in) or `attendees` (members only), so guests never see the password. A member joined at the venue or with the event's own link, or was added by an event admin, so signing in from anywhere else never shows it (see [Joining the event](#joining-the-event)).
- **For the screens:** `GET /internal/tenants/venue-info?tenant_id=` → the event's venue info as a guest whom the info-page mode lets in sees it: only `public` Wi-Fi networks. It ignores the info-page mode, so an event in mode `venue_only` or `sign_in` still shows its venue info on its own screens: Screen's server reads it for the event's screens, whose container is no venue address and has no session ([screen.md](screen.md#widgets), `venue_info`). Every status of the event; a deleted or unknown tenant is 404 `not_found`. Only Screen may call it, with its service identity; any other module is 403 `service_forbidden`. Internal network only, like every `/internal/tenants/` path.
- The venue's floor plan file is global data of the tenants module, stored under `/files/_platform/tenants/venues/<venue id>/` (outside every tenant's tree; `_` is not allowed in tenant ids). The copy goes to `/files/<tenant>/tenants/`.

## Users, roles and membership
- **Users are global** (0013 item 30): one row per person, created or updated by the central sign-in ([#52](../docs/roadmap.md#2b-tenancy-foundation)) through the tenants module. A user has an `id` (e.g. `u_123`), a `name`, one or more sign-in identities (below) and the privacy flags. The user is the person, not their Discord account: the account is one of their identities.
- A person without an account stays an anonymous guest: the public pages the info-page mode lets them see, and event-wide push without signing in ([notify.md](notify.md#who-can-do-what)).
- **Roles:**
  - **superadmin** (global): manages tenants, hostnames, venues, series and superadmins on the superadmin hostname. Needs `mfa_enabled` on the identity the session signed in with (today Discord two-factor; otherwise 403 `mfa_required`). The superadmin hostname is reachable over Tailscale only (0022); the edge Caddy enforces that (#51). On a tenant's hostname a superadmin has no rights until they open a support window.
  - **event admin** (per tenant): holds every right of every module in that tenant. A user may be event admin of several events.
- Rights stay `<module>.<right>` strings, checked through the admin session ([admin.md](admin.md#session-and-rights)), for the session's tenant. Each session is bound to one tenant server-side (0013 item 10). A right may be granted to a member without the role (TD1 of the [legacy inventory](../docs/legacy-inventory/README.md#t-d-identity-and-rights)), except the **role-only rights** `tenants.admins.write`, `tenants.lifecycle.write` and `tenants.access.write`, which only the event-admin role holds. So no granted right can make its holder an admin or open the event's access settings, and every action that adds admins (adding one, cloning) needs the role.
- **Event admins:** `GET /api/tenants/current/admins`; `PUT` and `DELETE /api/tenants/current/admins/{user_id}`. Right `tenants.admins.write`. Removing the last event admin is 409 `last_admin`. Emits `tenants.admin.added` or `tenants.admin.removed`; a module that caches rights drops that user's cache on them.
- **Members** (attendees): a member belongs to one event; a user may be a member of several.
  - `GET /api/tenants/me` → for this event: `user` (`null` for a guest), `member`, `roles`, `superadmin`, `support_until` and `privacy`. Modules ask here (through the kit, with the caller's cookie) whether the caller is a member.
  - Join: see [Joining the event](#joining-the-event). Leave: `DELETE /api/tenants/me/membership`, also when archived.
  - **For a module's rights checks:** `GET /internal/tenants/tenants/{tenant_id}/users/{user_id}` → `member`, `event_admin` and `joined_at` (`MembershipInternal` in the OpenAPI file), for any user and either role, without the caller's cookie; for example admin's rights grants ([admin.md](admin.md#granting-rights)). `event_admin` is the role itself; a support window does not set it. `joined_at` is when the current membership began: a user who left and joins again gets a new one, so a module can tell one membership from the next; it is `null` when `member` is false. Every status of the event; a deleted or unknown tenant is 404 `not_found`, but an unknown or deleted user answers `member` and `event_admin` false, never 404, so the answer does not tell which user ids exist. It answers less than `GET /internal/tenants/users/{user_id}` (no Discord id, no identities). Internal network only, like every `/internal/tenants/` path.
  - Event admins: `GET /api/tenants/current/members` (right `tenants.members.read`) and `PUT` or `DELETE /api/tenants/current/members/{user_id}` (right `tenants.members.write`). An event admin sees only their own event's members: user id, name and when they joined; never a Discord id. Emits `tenants.member.joined` or `tenants.member.left`.
- **Support access** (0013 item 13): a superadmin on a tenant's hostname opens a support window with `POST /api/tenants/current/support` and a `reason`. For 2 hours, or until `DELETE /api/tenants/current/support`, they act as an event admin there, and every audit entry they cause is marked `support`, also entries other modules append (see Audit log). Opening and closing emit `tenants.support.opened` and `tenants.support.closed`.

### Sign-in identities
Sign-in starts Discord-only (the product owner, 2026-11-08), but another provider, such as a username and password, must be addable later without reworking users, sessions or the APIs. So a user has **identities**, and the sign-in provider is a platform setting, not a schema rule.

- **An identity** (`Identity` in the OpenAPI file) is `(provider, subject)`: the provider's id (`discord`) and the account's stable id at that provider (for Discord the user's snowflake, as a string, matching `^[0-9]{1,20}$`; anything else is 400), with `mfa_enabled` as the provider last reported it and `linked_at`. A (provider, subject) belongs to at most one user; a user has at most one identity per provider.
- **`discord_user_id` stays,** derived: it is the subject of the user's `discord` identity. `UserInternal` keeps it, and it keeps meaning the same, so the bot, presence data, Notify and events go on reading it as before. `UserInternal.identities` lists all of the user's identities, for the superadmin's views and later providers.
- **The enabled providers** are the platform setting `LANSTAGE_SIGN_IN_PROVIDERS` ([admin.md](admin.md#sign-in-providers)): today only `discord`, so every account is a Discord account. That is the policy, held by the setting: the tenants module refuses an identity of a provider that is not enabled (409 `provider_disabled`). While `discord` is the only enabled provider every user has a `discord` identity, so `discord_user_id` is always set.
- **Signing in maps to a user:** after a provider has verified someone, the central sign-in calls `POST /internal/tenants/identities/sign-in` with `provider`, `subject`, `name` and `mfa_enabled`. The tenants module finds the user of that identity, or creates a user with it, updates `mfa_enabled` on the identity, and answers `UserInternal` with `created`. The user's `name` comes from the identity the user was created with (the earliest `linked_at`): a sign-in with that identity updates it, a sign-in with any other leaves it, so the name never flips between providers. The same call serves every provider.
- **`mfa_enabled` belongs to the identity,** not to the user. The session remembers which identity it signed in with, and the superadmin check reads that identity's `mfa_enabled`, so an identity without a second factor never carries a superadmin in, whatever other identities the user has.
- **Not yet:** linking a second identity to an existing user, and unlinking one, come with the second provider. Enabling a provider other than `discord` first needs `discord_user_id` to become nullable, a breaking type change with its own contract PR and the consumers that need a Discord id ready for `null` (`Person` in [events.md](events.md#people-in-events) already allows it).

### Joining the event
There is no open membership: attendee-only data (the Wi-Fi password, `attendees` items and notifications in other modules) is for members, and a person becomes a member only at the venue, through the event's own link or QR code, or by an event admin. Signing in from anywhere else gives no membership and no attendee data.

- **Join:** `POST /api/tenants/me/membership`, by a signed-in user, while the event is `live` and `membership` is `venue_or_link`, when **either** the request comes from one of the venue's addresses (the addresses `venue_only` uses, see Access) **or** its body carries the event's current `join_code`. Joining again is 200 with the same membership. Emits `tenants.member.joined`.
- **Refused:** 403 `membership_closed` when `membership` is `closed`, the event is `draft` (only event admins add members there), or the request is neither from the venue nor carries a code; 403 `join_code_invalid` when it carries a code that is not the current one and is not from the venue (a request from the venue joins whatever code it carries, so an old link never locks out someone who is there); 409 `event_archived`. An event with no venue has no venue addresses: people join it only with the link.
- **The event's own link and QR code:** `GET /api/tenants/current/join-link` → `join_code`, `url` and `rotated_at`; right `tenants.members.write`. `url` is `https://<primary_hostname>/notify/join#code=<join_code>`, the hub's join page ([notify.md](notify.md#the-hub)), or `null` while the event has no primary hostname. Event admins send it to attendees or print it as a QR code. The code sits in the fragment, so it never reaches a server log or a `Referer` header. The hub's page signs the person in through the central sign-in when needed, then joins with the code.
- **Rotating:** `POST /api/tenants/current/join-link/rotate` makes a new code, and the old one stops working at once; people who joined with it stay members. Right `tenants.members.write`; audited (that it was rotated, never a code).
- **The code:** 128 random bits in base64url without padding (22 characters), made when the tenant is created and compared in constant time. It never appears in an event, a log or the audit log, and a clone does not copy it.

## Access
Who may see what on a tenant's hostname. The kit implements these rules once ([#49](../docs/roadmap.md#2b-tenancy-foundation)); modules call it and never compare addresses themselves. The request's address is the client address the edge Caddy forwards; Caddy is the only trusted proxy (0013 item 10).

### Info-page mode
Info pages are read-only, public-facing pages and data: the run-of-show, announcements, venue info, the hub's public views (0013 item 11).

| Mode | Guests may read info pages |
|---|---|
| `public` (default) | Always |
| `venue_only` | Only from one of the venue's addresses; an event with no venue lets no guest in |
| `sign_in` | Never |

- Members, event admins and a superadmin in a support window always may, in every mode; guests never may while the event is `draft`.
- The mode is a **visibility setting, never authorization.** It never grants a write, a personal read or any right. `venue_only` lets in anyone at the venue, also the attendees of another event there at the same time.
- **Attendee-only data** is never an info page: it is for members only, in every mode, and membership needs the venue or the event's own link ([Joining the event](#joining-the-event)).
- A denied info read is 403 `info_pages_closed`.

### Screen access
- `screen_access` says where the event's paired screens play (#783, PO 2026-11-23: pairing is the trust). `internet`, **the default**: anywhere, on the device token alone; an organiser who claims a screen's pairing code proves the screen is theirs, and at an event there may be no fixed venue network (a 4G router whose address changes). `restricted`, an option for venues with a fixed network ("Only on the venue's network"): the venue IP check below applies.
- Changing it is a `PATCH` of the tenant (right `tenants.access.write`, role only) and is audited, as `admin_access` is. Every event starts with `internet`; none could choose before the field existed.
- The address alone never serves a screen: the device token is always needed (the screen contract owns devices and tokens).

### Venue IP check for screens and its emergency switch
- While `screen_access` is `restricted`, a screen is served only with **both** its device token and a request from one of its event's venue addresses. The address alone is never enough, and an event with no venue fails the check. While it is `internet`, the check and its switch change nothing.
- **Emergency switch:** when the venue's address changes mid-event, an event admin or the superadmin turns the check off: `PUT /api/tenants/current/venue-ip-check` with `{"enabled": false, "reason", "until"}`, right `tenants.venue_ip_check.write`. `reason` is required, `until` at most 48 hours ahead; at `until` the check turns itself back on. Turning it on again works at any time.
- While it is off the device token alone serves a screen. It changes nothing else: not the info-page mode, not `admin_access`.
- Every change, and the automatic switch back, is written to the audit log and emits `tenants.venue_ip_check.changed`. The superadmin fixes the venue's addresses (audited too), then turns the check on.

### Admin access
- `admin_access` says where the event's organiser and crew pages open ([0022](../docs/decisions/0022-product-vision.md), amended 2026-11-23). `internet`, **the default**: from anywhere, protected by the sign-in and each person's rights; at an event there may be no venue network while setting up, or at all. `restricted`, an option an organiser turns on ("Only from the venue's network"): admin pages and every request that needs a right come only from the venue's addresses or the platform's Tailscale prefixes (`LANSTAGE_TAILSCALE_CIDRS`, by default `100.64.0.0/10` and `fd7a:115c:a1e0::/48`); otherwise 403 `admin_access_restricted`. Tailscale is the platform developer's way in, never something the crew is told about: the refusal page names only the venue's network.
- It only narrows: sign-in and rights are always needed. Changing it is a `PATCH` of the tenant (right `tenants.access.write`, role only) and is audited. A new event starts with `internet`; an event created before the default changed was moved to `internet` (audited as `system`) unless its audit log names a change of `admin_access`. A `PATCH` that sets the value the event already has writes no audit entry, so an event that had only sent `restricted` while it held `restricted` was moved too.
- An event with no venue (an online event, or one whose venue is not chosen yet) has no venue addresses, so while `restricted` its admin is reachable over Tailscale only, until an event admin there or the superadmin sets `internet`.
- When a restricted event loses its venue address, admins recover over Tailscale, or the superadmin fixes the address.
- Superadmin paths keep their own rule (the superadmin hostname, see Superadmin); `admin_access` does not change it.

## Feature flags
- Per tenant (0013 item 17): `GET /api/tenants/current/flags` → `{"flags_version", "flags"}`, readable by anyone, except guests of a `draft` event (403 `info_pages_closed`); `PUT /api/tenants/current/flags` with `flags_version` and the flags to set, right `tenants.flags.write`. A stale `flags_version` is 409 `version_conflict`.
- A flag is named `<module>.<feature>` (e.g. `bot.stats`) and is a boolean. A flag never stored has its default.
- **Declared in one place:** [flags.yaml](flags.yaml), as `flags: {<module>.<feature>: {default: <bool>}}`. The tenants module reads that file; a flag not in it is 400 `unknown_flag`. A module's contract lists its flags with their defaults, and the PR that adds a flag to the contract adds it to `flags.yaml`. Adding a flag is additive; removing one is breaking.
- Emits `tenants.flags.changed`. Modules follow it without a restart; the bot re-registers that guild's slash commands (0013 item 15), and handlers check the flag too.

## Series and clone
- A **series** groups recurring events (0022). The superadmin creates series and puts events in them (`series_id`).
- `GET /api/tenants/current/series` → the series and its events (`id`, `name`, `status`, `starts_at`, `ends_at`), each with `caller_is_admin`. Right `tenants.event.write`. Other modules use it to check a clone source: [agenda.md](agenda.md#clone-with-an-event) asks it that both events are in one series and that the caller is an event admin of the source.
- **Clone the last event:** the superadmin creates the new event in the series; then a user who holds the event-admin role on both events clones on the new event's hostname. Each module copies its own part through its own clone endpoint (the agenda's run-of-show, Screen's playlists, the theme, pizzerias), always reading the source in the source's tenant context and writing in the new one's. The bot moves the Discord connection and binding to the new event instead of copying them ([bot.md](bot.md#clone)).
- The tenants module's part: `POST /api/tenants/current/clone` with `source_tenant_id` and `shift_seconds`. It needs the event-admin role (not a granted right) on the new event and on the source, which must be in the same series (otherwise 403 `missing_right`), and only on a `draft` event that has not been cloned (409 `already_cloned`). It copies the event admins, added to those already there (never removing any), the feature flags, `info_page_mode`, `membership`, `admin_access` and `screen_access`, and sets `starts_at` and `ends_at` to the source's plus `shift_seconds`. Not copied: members (attendees join each event themselves), the join code (each event has its own), venue info (it comes from the venue, copy-in), the venue IP check (always on in a new event) and the audit log. Emits `tenants.tenant.cloned`; the admin client then runs each module's clone.

## Privacy and retention
- **Names are public** ([0034](../docs/decisions/0034-names-are-public.md)): people join the event's Discord on purpose and are there under their nicks, so a nick may appear in any list, page or screen where it helps, and no flag hides it. Everyone is in every count, bots aside.
- **Privacy flags** are global per user, set by the user anywhere and read by every module (0022, the phone hub's privacy page):
  - `memories_opt_in` (default `false`): Moments keeps a user's memories (photos and clips in which they are the subject) past the event only when it is on (the moments contract).
- `GET` and `PUT /api/tenants/me/privacy` (a signed-in user, any status of the event). Emits `tenants.privacy.changed` on the platform stream. Modules read the flags in `GET /internal/tenants/users/{user_id}` or the kit's cache. A stored flag this contract no longer names (the name option 0034 removed) is ignored on read and dropped on the next write; no answer or event carries it.
- **Data class `presence`:** raw records of where or when a person was or what they did live: Discord presence, voice and game-activity samples, check-ins, location hints. Each module's contract names its data in this class.
- **Data class `personal`:** every other record that names or points to a person: user ids, names, Discord ids and other identity subjects in a module's rows, a person's orders, registrations, results, uploads, texts and notification choices, and memories. Each module's contract names its data in this class.
- **The retention rules:**
  - **Presence:** raw presence data of an event is deleted 30 days after the event is archived (0022). At archiving the tenant gets `presence_delete_at` = `archived_at` + 30 days; at that time the tenants module emits `tenants.retention.reached` with `data_class: "presence"`, and every module deletes its presence data of that tenant.
  - **Personal:** the event's other personal data is anonymised 12 months after the event is archived (the product owner's decision of 2026-11-07). At archiving the tenant also gets `personal_anonymise_at` = `archived_at` + 12 calendar months; at that time the tenants module emits `tenants.retention.reached` with `data_class: "personal"`, and every module deletes that tenant's personal data or makes it anonymous: a row a module keeps (a result, a leaderboard line, an order total) loses its user id, name, Discord id and any other identity subject, while counts and totals stay. Memories kept by `memories_opt_in` go then too. The tenants module deletes the event's members (event admins stay, so the event can still be cloned from or deleted) and from then on shows the event's audit entries with `actor.ref` only, never a user id or a name.
  - A module also checks `presence_delete_at` and `personal_anonymise_at` at start-up, so a missed event is caught, and ignores a `data_class` it does not know. Memories are kept past the presence deletion only when opted in (above). Other data stays until the tenant is deleted; each module's contract may set shorter periods.
- **Deleting a user** (GDPR, 0013 item 31): `DELETE /api/tenants/users/{user_id}`, superadmin. Emits `tenants.user.deleted` on the platform stream; every module deletes that user's rows, keys and files in every tenant, and the tenants module deletes the user's identities with the user. The audit log keeps an anonymous id (see Audit log). Self-service account deletion belongs to the hub's privacy centre.
- **Deleting a tenant:** `DELETE /api/tenants/registry/{tenant_id}`, superadmin, only for a `draft` or `archived` event (409 `tenant_live`). Emits `tenants.tenant.deleted` on the platform stream; every module deletes the tenant's rows, Valkey keys, streams and files. Its hostnames become `held`; a held row keeps the deleted tenant's id as plain text, not as a foreign key.

## Audit log
Append-only (0013 item 13): no API changes or deletes an entry, and the module's database role may only insert into it.

- **Covered:** settings, roles and rights, membership changes by admins, join link rotations, lifecycle, feature flags, hostnames, venues and their addresses, each event's venue, the venue IP check (also its automatic switch back), `admin_access`, `screen_access`, devices' current tenant, bot bindings, games catalogue changes ([games.md](games.md)), Notify's per-event topic configuration and custom topics ([notify.md](notify.md#per-event-configuration)), secret changes (which secret and who, never the value), support windows, superadmins, tenant creation and deletion, and user deletion.
- **An entry** (`AuditEntry`): `id`, `time`, `tenant_id` (`null` for a platform entry), `actor` (`kind`: `user`, `system` or `module`; `ref`; `superadmin`; `support`), `action` (named like an event, `<module>.<noun>.<past-tense verb>`, e.g. `tenants.venue_ip_check.changed`), `target` (`type`, `id`), `changes` (field names with old and new values; secret values never appear), `reason` (when given) and `correlation_id`.
- **Other modules append** with `POST /internal/tenants/audit`, in the same request that made the change; the tenants module records its own changes itself. Callers send only `actor_user_id`; the tenants module sets `actor.superadmin` from the user row and `actor.support` when that user has an open support window in the entry's tenant at append time. Callers never send these flags.
- **Reading:** `GET /api/tenants/current/audit` (right `tenants.audit.read`) for the event's entries; `GET /api/tenants/audit` for the superadmin, filtered by `tenant_id`, or with `platform=true` for the platform entries only. Newest first, paged with `before`.
- **Pseudonymisation:** entries never hold a name, a Discord id or another identity subject, only `actor.ref`, the user's audit reference (`aud_…`), kept on the user row. While the user exists, reads show their `user_id` and `name` next to it. Deleting the user deletes the link, so the entries keep only the anonymous reference, unchanged, and the log stays append-only.
- Per-tenant entries are deleted with their tenant; platform entries stay.

## Superadmin
On the superadmin hostname only; on any other hostname these paths answer 404 `not_found`. Every call needs a superadmin with `mfa_enabled` on the identity the session signed in with ([Sign-in identities](#sign-in-identities)). All of it is audited.

- **Tenants:** `GET`, `POST /api/tenants/registry`; `GET`, `PATCH`, `DELETE /api/tenants/registry/{tenant_id}`; `POST …/status`. Creating takes `id`, `name`, `time_zone` and optionally `venue_id`, `series_id`, `starts_at`, `ends_at`, `storage_quota_bytes` and the first event admins (`admin_user_ids`), and emits `tenants.tenant.created`. **Who can be named a first admin** (additive, #1616): anyone the platform knows, that is, anyone who has signed in to LANstage once; someone with no row here yet gets one by their Discord id, as `PUT /api/tenants/superadmins/{user_id}` makes one but without the flag, so they get the event-admin role and nothing on the superadmin hostname. A row of their Discord id under another id (the shell's, before its person signs in on the superadmin hostname) takes their id, as that sign-in would; when another event already names that row's id as its admin, creating is 409 `user_conflict`. An id nobody knows is 404 `not_found`, and when admin, which holds the users until #150, does not answer it is 503 `unavailable`; either way no event and no row are made. `PATCH` also sets `venue_id`, `series_id`, `storage_quota_bytes` and `wiki_lan_hostname` (the superadmin's only; event admins never set them).
- **The event's storage:** `PATCH /api/tenants/registry/{tenant_id}` with `storage` (a `StorageSetting`) sets it as on the event's own path, tested first; here the endpoint may be http at a private address (see [Event storage](#event-storage)). The registry reads show it as `storage`.
- **Approved LAN hostnames** (additive, #1264): `PATCH /api/tenants/registry/{tenant_id}` with `wiki_lan_hostname` approves one hostname for the games module's wiki check on the event's LAN ([games.md](games.md#the-wiki-link)); `null` removes it. A plain DNS name only (no scheme, port, wildcard or IP address; 400 otherwise), stored lower-case. The superadmin's alone, like the event's private storage endpoint: an event admin's `PATCH /api/tenants/current` with it is 400. Audited and emits `tenants.tenant.changed` with `wiki_lan_hostname` in `changed`, as every registry change. The registry reads and the tenant context (`TenantContext.wiki_lan_hostname`) carry it, so the games module reads it with the rest of the event's context. Without it, no module fetches a private address an organiser typed; with it, the games module's check may reach that exact name on the event's LAN, and nothing else.
- **Event admins of any tenant:** `PUT`, `DELETE /api/tenants/registry/{tenant_id}/admins/{user_id}`, so a new event gets its first admin.
- **Hostnames:** `GET`, `POST /api/tenants/registry/{tenant_id}/hostnames`; `PATCH` (make primary: only an `active` hostname, otherwise 409 `hostname_not_active`, since a `pending` name cannot be primary) and `DELETE /api/tenants/hostnames/{hostname}`; `POST /api/tenants/hostnames/{hostname}/verify`.
- **Venues:** `GET`, `POST /api/tenants/venues`; `GET`, `PATCH`, `DELETE /api/tenants/venues/{venue_id}`; `PUT /api/tenants/venues/{venue_id}/floor-plan`. Changing a venue emits `tenants.venue.changed`.
- **Series:** `GET`, `POST /api/tenants/series`; `PATCH /api/tenants/series/{series_id}`.
- **Users:** `GET /api/tenants/users?q=` (find a user by name or Discord id); `DELETE /api/tenants/users/{user_id}`.
- **Superadmins:** `GET /api/tenants/superadmins`; `PUT`, `DELETE /api/tenants/superadmins/{user_id}`. Removing the last one who can sign in, with two-factor on, is 409 `last_superadmin`: a superadmin the shell or `PUT` added counts once they have signed in here. The first superadmin is set from a shell on the VM (setup). A removal holds at once on every superadmin path here: besides admin's `superadmin`, each call reads the flag and two-factor from the user's row, so admin's answer cached for up to 30 s never lets a removed superadmin back in (#1301).
  - **The shell** (additive, #1301): `docker compose -f deploy/compose.yml exec tenants python -m lanstage_tenants superadmin add --discord-id <id> --name <name>`, audited as `system` (`tenants.superadmin.added`). It takes a Discord id, because users live in admin until #150; the person's first sign-in on the superadmin hostname gives the row their platform user id (so does naming them a new event's first admin, #1616).
  - **Who `PUT` may add** (#1301, #1589): anyone the platform knows (someone who signed in to an event); an unknown id is 404 `not_found`. Someone with no row here yet gets one by their Discord id, as the shell's: flagged, two-factor not yet known. Like the shell's, they count only once they sign in on the superadmin hostname with Discord two-factor on: until then admin makes them no session there and every superadmin path answers 403 `mfa_required`. Adding and removing are audited as `tenants.superadmin.added` and `tenants.superadmin.removed`.
  - **Admin's record** (additive, #1301; until #52 and #150): admin's sign-in on the superadmin hostname records each person here with `POST /internal/tenants/superadmins/sign-in` (`user_id`, `discord_user_id`, `name`, `mfa_enabled`), before it writes a user of its own. For a Discord id whose row says superadmin it keeps the row and answers their `superadmin` and `mfa_enabled`; anyone else (anyone on the tailnet may try) answers both false and nothing is written, here or in admin (#1589). Admin then makes a session only for a superadmin with two-factor. For every lookup of such a session admin reads `GET /internal/tenants/superadmins/{user_id}`, so a removed superadmin is signed out of the platform. Both answer only admin's service identity (403 `service_forbidden`); internal network only.
- **Audit:** `GET /api/tenants/audit`.

## Rights
`tenants.event.write` (name, time zone, dates, series view, the event's storage), `tenants.access.write` (`info_page_mode`, `membership`, `admin_access`; role only), `tenants.lifecycle.write` (status; role only), `tenants.admins.write` (event admins; role only), `tenants.members.read`, `tenants.members.write` (members and the join link), `tenants.flags.write`, `tenants.venue_info.write`, `tenants.venue_ip_check.write`, `tenants.audit.read`. Cloning needs the event-admin role itself. The superadmin's actions need the role, not a right.

## Events (version 1)
Envelope, naming and transport: [admin.md](admin.md#events); the envelope's `tenant` field and the platform stream: [events.md](events.md#tenant-in-the-envelope). Listed in the catalog: [events.md](events.md#tenants). Events carry ids and changed field names, never secret values or Discord ids.

On the tenant's stream `t:<tenant>:events:tenants`, with `tenant` set:

| Type | When | `data` |
|---|---|---|
| `tenants.tenant.changed` | The event's fields changed (also its venue or series) | `changed` (field names), `revision`, `actor_user_id` |
| `tenants.status.changed` | The lifecycle moved | `from`, `to`, `presence_delete_at` and `personal_anonymise_at` (when archived), `actor_user_id` |
| `tenants.tenant.cloned` | The tenants part of a clone ran | `source_tenant_id`, `shift_seconds`, `actor_user_id` |
| `tenants.flags.changed` | Feature flags were set | `flags_version`, `changed` (flag names), `flags` (all, with defaults), `actor_user_id` |
| `tenants.venue_info.changed` | The event's venue info was edited, copied again, or copied in because the event got a new venue | `changed`, `copied` (true for a copy from the venue), `actor_user_id` |
| `tenants.venue_ip_check.changed` | The venue IP check was switched | `enabled`, `until`, `actor_user_id` (`null` for the automatic switch back) |
| `tenants.admin.added`, `tenants.admin.removed` | A user became or stopped being an event admin | `user_id`, `actor_user_id` |
| `tenants.member.joined`, `tenants.member.left` | A user joined or left, or an admin added or removed them | `user_id`, `actor_user_id` |
| `tenants.support.opened`, `tenants.support.closed` | A superadmin's support window opened or closed | `user_id`, `until` |
| `tenants.retention.reached` | A retention date of the event was reached | `data_class` (`presence` or `personal`) |

On the platform stream `events:tenants`, without `tenant`:

| Type | When | `data` |
|---|---|---|
| `tenants.tenant.created` | A tenant was created; consumers start reading its streams without a restart (0013 item 7) | `tenant_id`, `status` |
| `tenants.tenant.deleted` | A tenant was deleted; every module deletes its data | `tenant_id` |
| `tenants.hostname.changed` | A hostname was added, verified, made primary, held or released | `hostname`, `tenant_id`, `status`, `primary` |
| `tenants.venue.changed` | A venue was created, edited or deleted | `venue_id`, `changed` (field names), `deleted` |
| `tenants.privacy.changed` | A user's privacy flags changed | `user_id`, `memories_opt_in` |
| `tenants.user.deleted` | A user was deleted; every module deletes their data in every tenant | `user_id` |

```json
{"id": "01928f3e-7a2b-7c4d-9e8f-0a1b2c3d4e61", "type": "tenants.venue_ip_check.changed", "version": 1,
 "time": "2026-01-01T17:40:00Z", "source": "tenants", "tenant": "demo",
 "data": {"enabled": false, "until": "2026-01-02T06:00:00Z", "actor_user_id": "u_123"}}
```

## Not in this contract
The implementation (the tenants module, #50; the kit's tenancy, #49). Devices, their tokens, zones and assignments (the screen contract, #35). The central sign-in and its sessions (#52; its provider interface and the providers setting: [admin.md](admin.md#sign-in-providers)). Bot connections and Discord bindings (the bot contract, #53). The admin module's rework for tenants (#56).

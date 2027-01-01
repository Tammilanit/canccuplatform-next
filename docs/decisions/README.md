# Decisions

The settled decisions behind [the roadmap](../roadmap.md), one record each. A decision changes only through an issue the product owner (the maintainer) agreed, and its PR adds a new record and marks the old one superseded; old records are never rewritten, except their Status line. Sessions that answer questions escalate a new decision to the maintainer rather than add a record. Records merge like any other PR ([0016](0016-merge-policy.md)). The section [How the records are applied](#how-the-records-are-applied) below notes refinements of how a record is applied; they never change a record's decision.

Each record has Status, Date, Context, Decision and Consequences. New records take the next number: `NNNN-<slug>.md`.

| # | Decision | Date |
|---|---|---|
| [0001](0001-port-dont-rewrite.md) | Port, don't rewrite (superseded by 0020) | 2026-11-03 |
| [0002](0002-no-legacy-history-or-docs.md) | No legacy git history and no legacy docs | 2026-11-03 |
| [0003](0003-event-content-scrubbed.md) | Event content is scrubbed from the platform | 2026-11-02 |
| [0004](0004-nothing-migrated.md) | Nothing is migrated except the legacy bot data (superseded by 0033) | 2026-11-03 |
| [0005](0005-signup-site-stays-outside.md) | The event signup site stays outside the platform | 2026-11-02 |
| [0006](0006-stack.md) | The stack | 2026-11-02 |
| [0007](0007-stateless-containers.md) | Containers are stateless | 2026-11-02 |
| [0008](0008-contract-first.md) | Contract first, with shared conventions (amended by 0029) | 2026-11-02 |
| [0009](0009-rust-rejected.md) | Rust is not used | 2026-11-04 |
| [0010](0010-scope.md) | Scope: what is dropped, Moments, PPTX | 2026-11-03 |
| [0011](0011-hosting-on-remote-vm.md) | The platform is hosted on a remote VM | 2026-11-04 |
| [0012](0012-development-on-the-vm.md) | Development runs on the VM, for now | 2026-11-05 |
| [0013](0013-multi-tenant-core.md) | Multi-tenant from day 1, on one shared stack (item 34 amended by 0028; its legacy bot data migration dropped by 0033) | 2026-11-05 |
| [0014](0014-independent-review.md) | Every PR gets an independent review | 2026-11-05 |
| [0015](0015-dependency-auditing.md) | Dependency auditing | 2026-11-05 |
| [0016](0016-merge-policy.md) | Merge policy | 2026-11-05 |
| [0017](0017-naming.md) | Naming: one platform prefix (its repo name at the switch amended by 0035, the prefix by 0036) | 2026-11-05 |
| [0018](0018-ticker-manual.md) | The ticker is manual: set by a person, from admin or the bot | 2026-11-06 |
| [0019](0019-work-packages.md) | Work runs in packages, with risk classes, a health pass and a checkpoint per step | 2026-11-06 |
| [0020](0020-best-of-old-freely-new.md) | The best of the old, freely new | 2026-11-06 |
| [0021](0021-no-fixed-dates.md) | No freeze and no target dates | 2026-11-06 |
| [0022](0022-product-vision.md) | The product vision: who it is for, the Pulse screen at its heart, what is planned and what is not (amended by 0027, and on 2026-11-23 by the PO: admin open from the internet by default) | 2026-11-06 |
| [0023](0023-step-design-briefs.md) | Every step starts with a design brief, and issues leave room to design (its round replaced by 0026) | 2026-11-06 |
| [0024](0024-additive-contract-docs-normal-risk.md) | Additive contract docs are normal risk; the maintainer reviews contracts at the checkpoint (amended by 0029) | 2026-11-07 |
| [0025](0025-finals-and-games-modules.md) | Finals and games are separate modules, on a shared tourney core (superseded in part by 0030) | 2026-11-07 |
| [0026](0026-briefs-are-research-packs.md) | A step brief is a research pack for an extensive brainstorming session | 2026-11-08 |
| [0027](0027-product-decisions-2026-11-07-08.md) | The product decisions of 2026-11-07/08: joining, accounts, retention, check-in, finals, Go public and brainstorming (amends 0022; its finals item settled by 0030) | 2026-11-08 |
| [0028](0028-pairing-sets-a-new-devices-event.md) | Pairing sets a new device's event; moves stay the superadmin's (amends 0013 item 34) | 2026-11-08 |
| [0029](0029-additive-contracts-ship-with-consumers.md) | Additive contract changes ship with the code that uses them; contract-first only for breaking changes (amends 0008 and 0024) | 2026-11-14 |
| [0030](0030-finals-integrated-one-tourney-core.md) | Finals is integrated as it is; one tourney core for Tournament and Games (supersedes parts of 0025; points 4 and 5 narrowed by 0031; point 3 superseded by 0037) | 2026-11-20 |
| [0031](0031-mini-tournaments-after-v1-day-schedules.md) | Mini tournaments for any game wait until after version 1; things planned in time are shown as a day schedule (narrows 0030 point 4 and the competition-rules part of point 5) | 2026-11-21 |
| [0032](0032-hub-equal-on-pc-and-phone.md) | The hub and every attendee page are equal on PC and phone; alerts by app push or browser notification | 2026-11-21 |
| [0033](0033-nothing-migrated-only-the-token-moves.md) | Nothing is migrated; only the bot token moves (supersedes 0004; point 2 superseded by 0037: no token moves) | 2026-12-09 |
| [0034](0034-names-are-public.md) | Names are public: nicks may show in any list, page or screen, and the "Don't show my name" option goes (supersedes the name part of #880) | 2026-12-12 |
| [0035](0035-the-product-is-lanstage.md) | The product is LANstage; the repo takes the name `lanstage` at the switch (amends 0017's repo name) | 2026-12-19 |
| [0036](0036-internal-names-are-lanstage.md) | Every internal name becomes `lanstage` before the platform goes public (supersedes 0035 item 4, amends 0017's prefix) | 2026-12-19 |
| [0037](0037-finals-one-app-news-only.md) | Finals: one running app, each side keeps its own engine, one bot at a time answers `/finals`, the rank follows the Discord account, no bot token moves, and only the news takes the main spot (supersedes 0030 point 3 and 0033 point 2) | 2027-01-01 |

## How the records are applied
- **Bundling packages** ([0019](0019-work-packages.md), 2026-11-07, #144). In step 2 most packages held one issue, so each issue paid for its own run, review, fix round and fix-check. The planner now bundles related issues into fuller packages, while a breaking contract change still goes apart from its consumers and merges first (an additive one ships with them since [0029](0029-additive-contracts-ship-with-consumers.md)); the rules live in [AGENTS.md, Package plan](../../AGENTS.md#how-work-flows). This refines how 0019 is applied; its text is unchanged.

# 0035. The product is LANstage

- **Status:** Accepted (amends the repo name at the switch in 0017; item 4 superseded by [0036](0036-internal-names-are-lanstage.md))
- **Date:** 2026-12-19

## Context
CanccuPlatform was only a working name. It showed in a few places a person sees: the platform's poster on a front door no event claims, the platform's mark on a screen's own pages, the README and the module descriptions. [0017](0017-naming.md) gave the code its `canccu` prefix and said the repo becomes `canccuplatform` at the switch. The product owner chose a name for the product on 2026-12-19 (#1316).

## Decision
1. **The product is called LANstage:** one word, "LAN" in capitals, "stage" in lower case. Every name a person sees uses it: page titles and the shell, sign-in and error pages, the screens' platform mark, Discord bot texts and Notify's texts that name the platform, the hub and the README.
2. **The name is free.** It was checked before the decision: the domains, GitHub, npm and PyPI, and no trademark was found.
3. **The address follows the product.** The platform goes public first on a subdomain of the organiser's own domain, and moves to its own domain, `lanstage.com`, when the product is proven.
4. **The internal names stay.** The `canccu_*` packages, the `CANCCU_*` variables, `@canccu/` npm, cookies, CSS classes, module names, image names and the Compose project keep their names ([0017](0017-naming.md)); renaming them would cost a migration and buy nothing a person sees.
5. **The repo takes the name `lanstage` at the switch** (step 15), not `canccuplatform` as 0017 said.

## Consequences
- The shared shell (`packages/ui`, `packages/kit-py`) and the screen player name LANstage where no event's name stands; an event's own name still comes first wherever one resolves.
- `scripts/check-naming` keeps enforcing the `canccu` prefix for code; it does not check the product name.
- The roadmap's step 15 renames the repo to `lanstage`.
- A logo and the Discord application's own name are the product owner's, decided later and outside the repo.
- Briefs, plans and mockups written before this record (`docs/briefs/`, `docs/plans/`) are history and keep the old name.

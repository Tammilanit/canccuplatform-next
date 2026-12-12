# 0034. Names are public

- **Status:** Accepted (supersedes the name part of the product owner's decision of 2026-11-29, #880)
- **Date:** 2026-12-12

## Context
On 2026-11-29 (#880) the product owner settled that nobody hides from the counts, and kept one privacy choice for names: "Don't show my name" (`name_hidden`, a global per-user flag in tenants), which kept a user's name out of every list that names people's activity (who plays what, who is in which voice room). No list read the flag yet, but every contract that names people carried it, and reviews kept asking for names to be hidden, shortened or left out for privacy.

People join an event's Discord on purpose and are there under their nicks, visible to everyone on the server. A platform list that shows the same nick shows nothing the person has not already made public. The product owner decided (#1133) that the option goes.

## Decision
1. **Nicks on the event's Discord are public, by the people's own choice.** A nick may appear in any list, page or screen where it helps.
2. **Privacy never decides a design.** It never keeps a nick off a screen or a list, never shortens one, and adds no risk class by itself. Nobody is left out of a count.
3. **The name option goes.** `name_hidden` leaves tenants' privacy flags, its API and `tenants.privacy.changed`; a stored value is ignored on read and dropped on the next write. `memories_opt_in` stays.
4. **The mechanical rules stay.** A module that stores personal or presence data still serves the privacy page's export and delete ([contracts/README.md](../../contracts/README.md#privacy-export-and-delete)) and follows the retention rules ([0027](0027-product-decisions-2026-11-07-08.md), Retention; [contracts/tenants.md](../../contracts/tenants.md#privacy-and-retention)). That is a requirement on what a module keeps and deletes, not a constraint on what it shows.

## Consequences
- The hub's privacy page offers no name option; its other parts stay.
- Lists that named people "unless hidden" name everyone they list (contracts/bot.md, Who plays what; games.md; tournament.md; notify.md; events.md).
- Reviewers no longer ask to hide, shorten or leave out a nick for privacy (REVIEW.md).
- Briefs and plans written before this record (`docs/briefs/`, `docs/plans/`) are history and keep the old wording.

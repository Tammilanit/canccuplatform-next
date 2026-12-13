# REVIEW.md — rules a reviewer holds every PR to

- **A brand save merges and never rebuilds** (#823): a route that writes `brand` starts from the stored brand and changes what it names; it never builds a new one from the fields it knows, or a field added later is lost by default.
- **Text is never cut** (#1088): on every screen and surface a name, label or line is shown whole. The fit order is grow, scale to the floor, columns, pages, then "+N more"; only an item wider than its whole row at the floor may end in "…", and a guard or test that would let more than one item of a list end in "…" is never loosened to pass a PR.
- **Docs follow the code** (#1095, #1104): a PR that changes what a view, widget, endpoint or CI job does updates the matching sentences of its `contracts/*.md` or `docs/ci.md` in the same PR. A sentence the PR's code now contradicts is blocking.
- **Measured layout refits when fonts arrive** (#1088): a fit that measures text is keyed on the font/measure epoch as well as the box size, so a late web font cannot leave text clipped.
- **Text on art keeps 3:1 in every theme** (#1088): text over an image, generated art or a gradient keeps at least 3:1 contrast in light and dark themes alike; a change to such text shows a light-theme shot or test.
- **A screen view change keeps its plan-vs-build shot** (#1088): a PR that changes a view with a `pvb-*` shot keeps that shot taking the same view and data as its frame (Synthwave); a new frame-driven view adds one.
- **Timed items are a day schedule** (amendment 4): items with a time are a schedule like the run of show (rows in time order, day headings past midnight), never a card grid.
- **Names are public** (0034): never ask to hide, shorten or leave out a nick for privacy; nobody is left out of a count. A module that stores personal data serves export and delete (contracts/README.md).
- **The hub works the same on PC and phone** (amendment 5, #707): a hub change is checked at a phone width and a desktop width; alerts are app push or browser notification.
- **Property tests use the code's own predicates** (#1175): a property or coverage test imports the code's own predicates (what counts as a line, a run of show, a drawn type); a local copy of one is a finding.

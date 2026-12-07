# Plan: issue #974 — the presets tests, both ways and strict

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task, test first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the presets tests of `modules/admin/tests/test_rights_presets.py` catch a preset or a right drifting from the contracts: both directions, the 403 for the `admin` role, and strict preset parsing.

**Architecture:** tests only, in one file. `defined_presets` reads each module's own contract by blocks (a paragraph, or a bullet with its continuation lines), not by lines, and answers each preset with the rights its contract lists; a preset it finds but cannot read fails the test run.

**Tech stack:** Python 3, pytest.

**Status:** lead decision on PR #976 (2026-12-07): **C for the routes, Task 1 now.** `GET` and `PUT /api/admin/rights/{user_id}` would store grants that cannot take effect before #150 and #52, so they wait for #52 (noted there). This issue is now only Task 1. Risk low, no migration. Q2 and Q3 fell away with the routes.

**Spec:** [issue #974](https://github.com/Tammilanit/canccuplatform-next/issues/974), criteria 2–4, as the lead's decision leaves it; [contracts/admin.md](../../contracts/admin.md#granting-rights) (Granting rights: Presets).

## Global constraints
- Tests only: no change to `presets.py`, `roles.py`, `app.py`, the contracts or a migration.
- No real event, venue or person in the tests; the names of the existing tests (`Olli`, `Aino`), and a made-up module `demo` for the parser's own cases.
- Comments say why, not what (AGENTS.md, the comment rule).

## Review Focus
1. "Preset" means other things in some contracts (moments' scene presets, theming's presets): a paragraph about those that names an own token that is not a rights preset must not be read as one. Today none does; the run over every contract is the check.
2. A preset paragraph that also names other rights after the list (screen.md names `admin.rights.write` and `admin.rights.changed` after `screen_crew`'s six): only the first run of rights is the preset's.

### Task 1: The presets tests, both ways and strict

**Files:** Modify `modules/admin/tests/test_rights_presets.py` only.

- [x] **Step 1: The 403 also for the `admin` role.** In `test_the_presets_need_the_right_to_grant`, after the member's 403, make the member `admin` the way `test_rights.py::test_owner_makes_a_member_admin` does (`POST /admin/people/{id}` with `role=admin`), then assert `GET PATH` as that member is 403 with code `missing_right` and `"screen_crew" not in r.text`. Run `pytest tests/test_rights_presets.py`: passes (the route already needs `admin.rights.write`). Check that the test is real: change `rights_presets` in `app.py` to need `admin.settings.read`, run it, and confirm it fails; then undo.
- [x] **Step 2: Both directions.** Rename `test_each_preset_holds_the_rights_its_contract_names` to `test_each_preset_holds_exactly_the_rights_its_contract_names`. For each preset, the rights its contract lists (`defined_presets()[preset.id]`, Step 3) equal `set(preset.rights)`. Run it and confirm it fails when one right is dropped from `PRESETS`, and when one is added to a scratch copy of the contract text (the test takes the text through `defined_presets(texts)`, see Step 3).
- [x] **Step 3: Find presets robustly.** Change `defined_presets` to `defined_presets(texts: dict[str, str] | None = None) -> dict[str, tuple[str, ...]]` (module → contract text; default reads `contracts/*.md`), answering preset id → the rights its contract lists, in the contract's order. Blocks:
  - A bullet `- \`<module>_<name>\`: …` defines a preset; its block is the bullet with its indented continuation lines.
  - Any other mention of `` `<module>_<name>` `` in a module's own contract, within the same paragraph (lines up to a blank line or a heading) as the word "preset", defines it too, with that paragraph as its block. A mention in another module's contract (matches.md names the tournament's) is not a definition.
  - The shape of a definition defines a preset too, wherever it stands: `` `<module>_<name>` `` (optionally closed by `)` or `**`), a `:`, then a right, as moments.md's `` (`moments_crew`): `moments.read`, … ``.
  - A preset's rights are the first run of rights in its block (rights joined by `,`, `and` and white space, newlines too); a block that defines more than one preset gives each the first run after its own name. A preset whose run is empty fails loudly: `pytest.fail(f"{module}.md: cannot read the rights of the preset {name}")`.
  - Ruling (2026-12-07): no list of known non-presets. The scan found 22 own tokens that are not presets (`agenda_version`, `bot_token`, `pizza_crew`, …), too long a list to keep; the definition shape and the paragraph rule are the narrower rule this step allowed. `defined_presets` answers id → rights, not the defining line.
  - New test `test_a_preset_split_over_lines_is_still_found`: `defined_presets({"demo": "Presets:\n\n- `demo_crew`:\n  `demo.a.read`,\n  `demo.b.write`\n"})` → `{"demo_crew": ("demo.a.read", "demo.b.write")}`; and a paragraph form `"The\npreset `demo_lead`\nholds `demo.a.read`."` → `{"demo_lead": ("demo.a.read",)}`.
  - New test `test_a_preset_found_by_its_shape`: `defined_presets({"demo": "Crew (`demo_crew`): `demo.a.read` and `demo.b.write`."})` → `{"demo_crew": ("demo.a.read", "demo.b.write")}`.
  - New test `test_a_preset_whose_rights_cannot_be_read_fails_loudly`: `defined_presets({"demo": "The preset `demo_crew` holds the demo rights."})` raises `pytest.fail.Exception`.
  - New test `test_only_its_own_module_defines_a_preset`: `defined_presets({"other": "The preset `demo_crew`: `demo.a.read`."})` → `{}`.
  Run `pytest tests/test_rights_presets.py`: all pass on today's contracts.
- [x] **Step 4: Commit** `test(admin): rights presets checked both ways, for the admin role, and parsed strictly`.

### Task 2: Checks and the PR
- [x] `scripts/check-module admin`, `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size`: all pass.
- [ ] The PR: `Closes #974`, `Risk: low`, `Tier: fix`, and `Follow-up: GET and PUT /api/admin/rights/{user_id} (issue 974's first criterion) wait for #52, as the lead decided on PR #976.`

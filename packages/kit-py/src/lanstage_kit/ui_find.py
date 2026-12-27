"""The find field at the top of the organiser menu (#1605): More's on a phone, the side menu's on
a PC; the twin of packages/ui's find.ts, both held to packages/ui/test/find-cases.json. find.js
(served by admin, loaded by every shell) asks admin's find as it is typed and fills the list."""

from __future__ import annotations

_WORDS = "Find a page or a setting"

FIND_FIELD = (
    '<div class="lanstage-find" role="search">'
    '<span class="lanstage-i lanstage-i--search" aria-hidden="true"></span>'
    '<input class="lanstage-input lanstage-find__input" type="search" role="combobox" '
    f'aria-label="{_WORDS}" aria-expanded="false" aria-autocomplete="list" '
    f'aria-controls="lanstage-find-list" placeholder="{_WORDS}" autocomplete="off" '
    'spellcheck="false" enterkeyhint="go">'
    '<ul class="lanstage-find__list" id="lanstage-find-list" role="listbox" aria-label="Found" '
    "hidden></ul>"
    '<p class="lanstage-find__none" role="status" hidden></p></div>'
)

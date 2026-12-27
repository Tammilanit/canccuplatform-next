/**
 * The find field at the top of the organiser menu (#1605): More's on a phone, the side menu's on
 * a PC. find.js (served by admin, loaded by every shell) asks admin's find as it is typed and
 * fills the list; kit-py's `lanstage_kit.ui_find` writes the same markup, and both kits' tests
 * hold it to test/find-cases.json.
 */
import { raw } from "./html.js";

const WORDS = "Find a page or a setting";

export const FIND_FIELD = raw(
  `<div class="lanstage-find" role="search"><span class="lanstage-i lanstage-i--search" aria-hidden="true"></span><input class="lanstage-input lanstage-find__input" type="search" role="combobox" aria-label="${WORDS}" aria-expanded="false" aria-autocomplete="list" aria-controls="lanstage-find-list" placeholder="${WORDS}" autocomplete="off" spellcheck="false" enterkeyhint="go"><ul class="lanstage-find__list" id="lanstage-find-list" role="listbox" aria-label="Found" hidden></ul><p class="lanstage-find__none" role="status" hidden></p></div>`,
);

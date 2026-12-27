# Languages

English and Finnish (#1601; D13 A, D15 A, D16 A, E13 A of [the step 14 brief](../briefs/step-14-hardening.md)). Organiser pages stay English (the product owner, 2026-12-25).

## Where the texts are
Each module and package keeps its texts in one JSON file per language, `i18n/en.json` and `i18n/fi.json` in its source folder (`modules/notify/src/lanstage_notify/i18n/`, `modules/pizza/src/i18n/`, `modules/games/src/i18n/`, `modules/tournament/src/i18n/`, `modules/screen/src/i18n/` (the screens, server and player share it), `modules/moments/src/i18n/`, `modules/matches/src/i18n/` (the lobby's room name in Discord, #1666), `modules/bot/src/lanstage_bot/i18n/` (the bot's messages in Discord, #1607), `modules/admin/src/lanstage_admin/i18n/` (the sign-in page visitors meet, #1655; organiser pages stay English), `packages/ui/src/i18n/`, `packages/kit-py/src/lanstage_kit/i18n/`). Keys are by page (`now.title`, `schedule.follow`). A text is plain text with `{name}` for a value, or an ICU plural: `{n, plural, =0 {none} one {# seat} other {# seats}}`.

One small helper in each kit reads them: `lanstage_kit.i18n` (`Catalog.load(folder).words(lang)("now.title")`) and `@lanstage/kit`'s `catalog(name, {en, fi}).words(lang)`. They also format times (`20.30`, `20:30`), days (`la 14.11.`, `Sat 14 Nov`) and numbers (`1 234,5`, `1,234.5`) by language. A Finnish text that is missing reads in English, logged once, never as its key.

## Whose language
The event's language (admin's `language` setting) is the language of its screens and visitors' pages. A screen follows a change at once, redrawing in place (#1606); a screen template may read the catalog's words as `{{say.<key>}}` ([contracts/theming.md](../../contracts/theming.md#widget-templates)), and Moments' built-in stories switch only where the organiser has not changed the text. Each person may choose their own for the visitors' pages under More, Language (`/notify/language`): kept in the browser (the cookie `lanstage_lang`, which every module's visitors' pages read; organiser pages keep the event's language) and, for a member, with the person, so their alerts come in it too ([contracts/notify.md](../../contracts/notify.md#the-hub)). A person's stored choice comes first, then the browser's, then the event's. Every page says its language in `<html lang>`. Admin's sign-in page, where visitors sign in with Discord, follows the same rule as far as it is known without signing in: the browser's choice, else the language of the event whose hostname it is on, else English (#1655; [contracts/admin.md](../../contracts/admin.md)).

The bot posts in the event's Discord in the event's language and answers one person in their own choice, else the event's; crew alerts and `/platform` stay English ([contracts/bot.md](../../contracts/bot.md), The event's voice).

A topic's trigger may write its title and body in Finnish too (`"fi": {"title", "body"}`), and each reader then reads a notification in their language: its details for the push, the inbox, the bell page and a Discord DM.

## The coverage check
Each catalog's own tests fail when an English text has no Finnish one, an empty one, or other placeholders (Notify's `tests/test_language.py`, Food's `test/messages.test.ts`, packages/ui's `test/hub-bar.test.ts`, kit-py's `tests/test_i18n.py`), so CI refuses a new English text without its Finnish one. `scripts/check-i18n` runs the same check on every catalog at once. Every visitor's page reads its texts from a catalog; the last, admin's sign-in page, moved in #1655.

The words: [glossary.md](glossary.md).

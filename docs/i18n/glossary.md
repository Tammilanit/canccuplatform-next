# Finnish glossary

The Finnish word for each thing the platform names (#1601; L8 A of [the step 14 brief](../briefs/step-14-hardening.md)): plain spoken Finnish, "sinä", short verbs on buttons, and the same word for the same thing everywhere. It starts from Food's words and the drawing's (`hubfi-390`); a new word is added here in the PR that first uses it, and the product owner reads it with that PR.

## The event and its parts

| English | Finnish | Notes |
|---|---|---|
| event | tapahtuma | "tapahtumassa Demo Event" |
| Now (the first page) | Nyt | |
| schedule (the visitors' page) | ohjelma | the tab is Ohjelma |
| run of show (the organisers' tool) | ajo-ohjelma | organiser pages stay English; for the screens and messages |
| item (of the schedule) | ohjelmanumero | "Tätä ohjelmanumeroa ei pidetä" |
| zone | alue | the hall's name is the zone's own ("Pääsali") |
| screen, the big screen | näyttö, iso näyttö | "Isolla näytöllä" |
| venue | paikka | "paikan päällä", "paikan Wi-Fi" |
| crew | crew | kept as is, inflected with an apostrophe: crew'lta, crew'lle, crew'n |
| organiser | järjestäjä | |
| member, to join | jäsen, liittyä | "Liity tapahtumaan" |
| guest | vieras | |

## Alerts and the phone

| English | Finnish | Notes |
|---|---|---|
| alert, notification | ilmoitus | one word for both: "Laita ilmoitukset päälle" |
| news (the bell) | uutiset | |
| quiet hours | hiljaiset tunnit | |
| urgent | kiireellinen | |
| shortcut | pikakuvake | never "sovellus" (an app): it is a web page (#1582) |
| home screen | kotivalikko | Apple's own word; Android's menu says "aloitusnäyttö" |
| device | laite | |
| to follow, following | seurata, seuraat | the star |
| check in (arrive) | ilmoittautua paikalle | the noun: paikalle ilmoittautuminen |
| sign in, sign out | kirjaudu, kirjaudu ulos | |
| privacy | tietosuoja | |
| language, follow the event | kieli, seuraa tapahtumaa | each language names itself: Suomi, English |

## Food and the tournament

| English | Finnish | Notes |
|---|---|---|
| food | ruoka | |
| order (food) | tilaus | "Pizzatilaus on auki" |
| to join an order | mukaan | the button: Mukaan |
| tournament | turnaus | |
| match | ottelu | |
| team | joukkue | |
| bracket | kaavio | |
| standings | tilanne | |
| semi-finals, final | välierät, finaali | |
| sign-up | ilmoittautuminen | |
| play | pelaa | the tab |
| game | peli | "Kuuma peli" |
| round | kierros | |
| champion | mestari | |
| finalist | finalisti | |
| best of 3 | eriä enintään 3 | |
| points, season points | pisteet, kauden pisteet | |
| last call | viimeinen kutsu | Food's word too |
| pickup | nouto, noutopiste | "Noutopiste: Sisäänkäynti" |

## The screens

| English | Finnish | Notes |
|---|---|---|
| Now, Next, Delayed | Nyt, Seuraavaksi, Myöhässä | a run-of-show row's label |
| coming next | tulossa | |
| online (people) | linjoilla | "eniten linjoilla klo 19.40" |
| in voice | puhehuoneissa | |
| checked in | paikalla | |
| milestone, record | merkkipaalu, ennätys | |
| moment | hetki | |
| photo wall | kuvaseinä | |
| prize draw, group photo | arvonta, ryhmäkuva | |
| premiere | ensi-ilta | |
| lost and found, info desk | löytötavara, infopiste | |
| floor plan | pohjapiirros | |
| offline since | offline klo … alkaen | |
| in 12 min, 3 min ago | 12 min päästä, 3 min sitten | a countdown's lead: "Alkuun 12:34" |

## Buttons and states

| English | Finnish |
|---|---|
| Save | Tallenna |
| Undo | Kumoa |
| Try again | Yritä uudelleen |
| Not now | Ei nyt |
| Turn on | Laita päälle |
| Remove, Delete | Poista |
| Close | Sulje |
| Cancelled | Peruttu |
| Draft | Luonnos |
| Live | Käynnissä |
| Archived | Arkistoitu |

## Times and numbers

- A time: `20.30`, with "klo" where a sentence names it ("klo 20.55 asti"); a list's time column has none.
- A day: `la 14.11.` (weekday, day, month, dots); a range `la 14.11. – su 15.11.`.
- A number: `1 500` (a no-break space between thousands), `2,5` (a comma for decimals).
- The kits format them (`lanstage_kit.i18n`, `@lanstage/kit`'s `i18n.ts`): never by hand.

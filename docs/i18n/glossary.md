# Finnish glossary

The Finnish word for each thing the platform names (#1601; L8 A of [the step 14 brief](../briefs/step-14-hardening.md)): plain spoken Finnish, "sinä", short verbs on buttons, and the same word for the same thing everywhere. It starts from Food's words and the drawing's (`hubfi-390`); a new word is added here in the PR that first uses it, and the product owner reads it with that PR.

## The event and its parts

| English | Finnish | Notes |
|---|---|---|
| event | tapahtuma | "tapahtumassa Demo Event" |
| Now (the first page) | Nyt | |
| schedule (the visitors' page) | ohjelma | the tab is Ohjelma |
| run of show (the organisers' tool) | ajo-ohjelma | organiser pages stay English; for the screens and messages |
| the schedule's starter kinds | Ovet, Seremonia, Turnaus, Ruokailu, Hiljaiset tunnit, Aktiviteetti, Muu | Doors, Ceremony, Tournament, Meal, Quiet hours, Activity, Other; a kind the organisers named stays as written |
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
| to follow, following | seurata, seuraat | the star; one followed item: Seurattu, the filter of them all: Seuratut |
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
| holder (of an order) | vastuuhenkilö | never "hoitaja" or "tilaaja" |
| to call an order in, called in | soittaa (pizzeriaan), soitettu | never "tilattu": every order is "tilaus" |
| last call | viimeinen kutsu | |
| to collect, pickup | noutaa, nouto | "Nouda: Aula" |
| on the way, arrived | matkalla, perillä | "Pizza on täällä" for the person waiting |
| share, even shares | osuus, tasajako | |
| the app (did it by itself) | järjestelmä | "sovellus" is never used |
| tournament | turnaus | |
| match | ottelu | |
| team | joukkue | |
| bracket | kaavio | |
| standings | tilanne | |
| semi-finals, final | välierät, finaali | |
| sign-up | ilmoittautuminen | |
| play | pelaa | the tab |
| game | peli | "Kuuma peli" |
| session (of the tournament) | kisa | "Omat kisat", "Liity kisaan" |
| sign up, Ask to join, I can't make it | ilmoittaudu, Pyydä mukaan, En pääse | |
| Remind me | Muistuta | |
| champion, awards | mestari, palkinnot | |
| game master | pelinjohtaja | |
| score screen | tulosruutu | the screenshot a player sends |
| Share a moment | Jaa hetki | a clip, photo or link: video, kuva, linkki |
| season points, the cut | kauden pisteet, raja | |
| Podium, First win, Win streak (the player card's badges) | Palkintopalli, Ensimmäinen voitto, Voittoputki | "Palkintopalli ×2" |
| Solo, Teams of N | Yksin, N hengen joukkueet | |
| How to play | Pelin ohjeet | |
| hot now | nyt kuumaa | the hot game's tag |
| Games (the page), Main games, Most played here | Pelit, Pääpelit, Eniten pelattu täällä | |
| playing now, players today | pelaa nyt, pelaajat tänään | |
| store page, wiki page | kauppasivu, wikisivu | "Avaa Steam-kaupassa" |
| Notes from the crew | Crew'n muistiinpanot | |
| the event's LAN | tapahtuman lähiverkko | |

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
| Search, Clear the search | Hae, Tyhjennä haku |
| Done | Valmis |

## Times and numbers

- Offline: "Ei verkkoa, tilanne klo 18.40" (the state as it was then).
- A time: `20.30`, with "klo" where a sentence names it ("klo 20.55 asti"); a list's time column has none.
- A day: `la 14.11.` (weekday, day, month, dots); a range `la 14.11. – su 15.11.`.
- A number: `1 500` (a no-break space between thousands), `2,5` (a comma for decimals).
- The kits format them (`lanstage_kit.i18n`, `@lanstage/kit`'s `i18n.ts`): never by hand.

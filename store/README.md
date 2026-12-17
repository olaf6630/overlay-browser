# Microsoft Store

Everything needed to submit Overlay Browser to the Microsoft Store from
[Partner Center](https://partner.microsoft.com/dashboard): the listing texts,
the screenshots and the privacy policy. Nothing here goes into the app's
packages (only the folders in `build.files` of `package.json` do).

```
store/
  README.md          this guide
  listing/<lang>.md  listing texts, one file per language of the package
  listings.csv       the listings to import into Partner Center (listings.js)
  listings.js        generates listings.csv from listing/<lang>.md
  screenshots/       screenshots, one folder per language (screenshots.js)
  screenshots.js     generates the screenshots
  privacy.md         privacy policy (its URL goes in the submission)
```

## Submitting a version

1. **Package.** Run the *Microsoft Store package* workflow on the version's
   tag (GitHub: *Actions → Microsoft Store package → Run workflow*, or
   `gh workflow run store.yml --ref v1.0.0`) and download the `.appx` from
   the run's artifacts. It is unsigned on purpose: the Store signs it.
   Locally: `npm run dist:store` on Windows.
2. **Screenshots.** Generate them for the version (see below) if the
   interface changed.
3. **Listings.** Update the texts of `listing/<lang>.md` (at least *What's
   new in this version*), then `npm run store-listings` to regenerate
   `listings.csv` (see [Importing the listings](#importing-the-listings)).
4. **Partner Center**, new submission of the app:
   - *Packages*: upload the `.appx`.
   - *Store listings*: one listing per language of the package (`appx.languages`
     in `package.json`: en-US, it-IT, de-DE, es-ES, fr-FR, pt-BR, ru-RU, zh-CN):
     import `listings.csv` with the screenshots, see below.
   - *Properties* and *Age ratings*: see below; they rarely change between
     versions.
5. **Submit** and wait for the certification (from a few hours to some days).

## Importing the listings

`listings.csv` is in the format of Partner Center's *Export listings* /
*Import listings* (submission overview, *Store listings*): one row per
field, one column per language. The texts are written in
`listing/<lang>.md`, never in the CSV: `npm run store-listings` rewrites,
in every language column, the fields taken from the listings (product name,
description, what's new, product features, screenshots and their captions,
short description, search terms, copyright, license terms). The other rows
and cells (IDs, developer name, logos…) are kept as they are; a new
`listing/<lang>.md` gets its column, with those cells copied from English.
The script stops if a listing exceeds the limits below. A unit test fails
when the CSV is not up to date with the listings.

The screenshots are given as paths relative to `store/`
(`screenshots/<lang>/1-site.png`): in *Import listings* choose the `store`
folder, not only the CSV, so that Partner Center finds them.

If Partner Center's format changes (new rows or columns), export the
listings of the current submission, save them over `listings.csv` and run
`npm run store-listings` again. The CSV keeps its bytes as exported (records
ending with CRLF, line breaks inside a cell LF): `.gitattributes` keeps Git
from converting them.

## Listing fields

Each `listing/<lang>.md` has one section per Partner Center field, in the
order of the listing page; the lists (product features, screenshots, search
terms) are numbered `1.`, `2.`…, and a screenshot is written
``1. `1-site.png`: caption``. The limits below are the ones of Partner Center
at the time of writing, checked by `listings.js` (`LIMITS`): check them
there if a field is refused.

| Field | Limit |
|---|---|
| Description | 10,000 characters |
| What's new in this version | 1,500 characters |
| Product features | up to 20, 200 characters each |
| Screenshots | up to 10 (desktop), at least 1366×768, PNG; caption up to 200 characters each |
| Short description | 1,000 characters |
| Search terms | up to 7, 30 characters each, 21 words in all |
| Copyright and trademark info | 200 characters |
| Additional license terms | 10,000 characters |

*What's new in this version* is the only field to update at every version.
The texts describe the Store version: Windows only, `Win+F10`, no update
check of its own (the Store updates it). They name no real game: game names
are trademarks, and the listing must not suggest an endorsement.

## Screenshots

```sh
node store/screenshots.js          # all languages
node store/screenshots.js it en    # only these (codes of locales/, e.g. zh-Hans)
```

The script starts the real app in test mode (like the UI tests) with demo
preferences and fictional games and sites (`scripts/demo.js`, shared with
the pictures of the welcome panel): the games *Starfall*, *Ironvale Tactics*
and *Skyreach Rally*, a wiki of Starfall, a history and saved window
positions on two screens, all served by the app itself: no network, no real
brand. The sites' pages are the same in every language, in English. For
each language it saves, at 1366×768:

1. `1-bookmarks.png`: the Bookmarks page, the list in use closed so that
   all the lists show, another one open with its bookmarks;
2. `2-browse.png`: the tab of a bookmark, an article of the wiki;
3. `3-history.png`: the History page, with the menu of the saved window
   positions open;
4. `4-settings.png`: the Settings at the Memory section, the pages of the
   list in use shown.

The folder of a language is emptied first: a screenshot no longer made does
not stay. The captions are in `listing/<lang>.md`, by file name.

**Generate the screenshots for the Store on Windows**, after setting the
new version in `package.json`: the Bookmarks page shows the version, and the
fonts are the system's. The screen must be at least 1366×768.

Not generated: a screenshot of the overlay over a game, which is the best
one to show what the app is for. If you make one by hand, use a game whose
screenshots you may publish, with its sites in the overlay.

## Properties

- **Category:** Utilities & tools.
- **Privacy policy URL:**
  `https://github.com/siculo/overlay-browser/blob/main/store/privacy.md`
  (required: the app accesses the internet and keeps browsing data).
- **Website:** `https://github.com/siculo/overlay-browser`
- **Support contact info:** `https://github.com/siculo/overlay-browser/issues`
- **System requirements:** Windows 10 or later, x64 (Electron 45); keyboard
  and mouse.
- **Product declarations:** the app does not need a Microsoft account and
  has no in-app purchases.

## Age ratings

The IARC questionnaire: the app is a web browser, so the answer to
*unrestricted internet access* is **yes** (any site can be opened); no
content of its own, no purchases, no sharing of the user's location or
personal information, no communication between users through the app
itself.

## Restricted capability

The package declares `runFullTrust`, like every Electron desktop app.
If the certification asks why:

> Overlay Browser is a desktop (Win32) application packaged with the
> Desktop Bridge. It needs full trust to run as a desktop process, to keep
> its window on top of games, to register a global keyboard shortcut that
> shows and hides it, and to detect which application is in the foreground
> so as to show that application's list of sites.

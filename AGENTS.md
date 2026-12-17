# Overlay Browser

Electron app for Windows, Linux (X11) and macOS: an overlay browser, always on top, shown/hidden with a global shortcut (Win/Super+F10, Cmd+Shift+Space on macOS) or from the notification area icon. Meant for browsing sites (wikis, calculators) while playing. Sites are kept in one list per application (game) the overlay is opened over, each site in its own tab.

## Development guidelines

- Before working, check which branch is checked out and whether the change is a fix (release branch) or a feature (`main`/feature branch); ask if unclear. See [Branches and releases](#branches-and-releases).
- Commit messages are written in English.
- A change of behavior comes with its test (see [Tests](#tests)), except on `experiment/` branches.
- `main.js` contains no OS-specific code: everything that depends on the OS goes through `platform/`.
- Pure logic is kept out of `main.js` and the overlay page (`index.html`, `index.js`) so that it can be unit tested. New modules must be added to `build.files` in `package.json`.
- Preferences format: raise `PREFS_VERSION`, with a conversion in `loadPrefs`, when `prefs.json` changes in a way older versions cannot read.
- UI texts go in `locales/*.json`, in every language, with the terms of [`docs/terminology.md`](docs/terminology.md).
- The diagnostic log never contains the keys pressed nor anything about the browsing (no addresses, page titles or domains).
- A change of what the app stores or sends over the network goes in `store/privacy.md` too.
- Keep `docs/` up to date in the same change as the code:
  - after a change, check in the [Documentation](#documentation) table which documents cover the area touched, read the relevant section and update it;
  - a new feature gets its section in `docs/features.md`; a new IPC channel goes in the table of `docs/architecture.md`; a new OS-dependent function in `docs/platforms.md`; a new log line in `docs/diagnostics.md`;
  - a new document in `docs/` gets its row in the Documentation table.

## Documentation

Read the relevant document when the task needs it, not up front:

| Document | Read it when |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Changing how `main.js`, `preload.js` and `index.html` communicate (IPC channels), the preferences file or its format, the data model of lists and sites, the pure logic modules, the localization; or needing an overview of the components. |
| [`docs/features.md`](docs/features.md) | Changing or fixing a feature: window, shortcut and tray, lists, Bookmarks page (Home), tabs, Browse tab, browsing history and History page, page menu, popups, context menu, freeing memory, Settings, bookmarks import and export, ready-made lists, update checks, Google login. |
| [`docs/platforms.md`](docs/platforms.md) | Touching `platform/` or anything that behaves differently on Windows, Linux or macOS (focus, foreground app detection, opacity, keyboard hook, memory measurement, bookmark folders). |
| [`docs/diagnostics.md`](docs/diagnostics.md) | Adding or changing log lines, or anything about what the app records. |
| [`docs/build.md`](docs/build.md) | Changing packaging, icons, `build.files`, or the Microsoft Store version. |
| [`docs/terminology.md`](docs/terminology.md) | Writing or changing UI texts in any language: the term for each entity of the app. |
| [`docs/security.md`](docs/security.md) | Touching the overlay page's protections, IPC, webview options, permissions, popups, downloads, sessions and cookies, fuses or dependencies: the defenses in place, the decisions behind them and the known gaps. |
| [`test/README.md`](test/README.md) | Writing or running tests, the test mode of `main.js`, the UI test helpers. |
| [`store/README.md`](store/README.md) | Preparing a Microsoft Store submission. |
| [`lists/README.md`](lists/README.md) | Editing the predefined lists. |

## Repository layout

| Path | Content |
| --- | --- |
| `main.js` | Main process: window, preferences, tray, shortcut, popups, updates, context menu, permissions of the site pages, Client Hints, diagnostic log, IPC handlers. |
| `index.html`, `index.js`, `index.css` | The overlay page (renderer): Bookmarks page (Home), lists, tabs with one `<webview>` per site, Browse tab, History page, Settings. Markup, script and style in separate files: the page's Content-Security-Policy allows no inline scripts or styles. |
| `preload.js` | IPC bridge between the page and the main process (`window.overlay`). |
| `chrome-hints.js` | Session preload of the site pages (Chrome's Client Hints, for the Google login). |
| `platform/` | One module per OS behind a common interface. |
| `bookmarks.js` | Bookmark import (read-only) and export. |
| `urls.js`, `suggest.js`, `settings.js`, `history.js`, `versions.js`, `accelerator.js`, `context-menu.js`, `permissions.js`, `data-dir.js`, `downloads.js`, `overlay-page.js`, `languages.js`, `window-zoom.js`, `welcome.js` | Pure logic modules, unit tested. |
| `locales/*.json` | UI texts, one file per language. |
| `lists/` | Predefined lists shipped with the app (disabled for now). |
| `assets/` | Tray icons, logo. |
| `build/` | Package icons and AppX tiles. |
| `store/` | Microsoft Store submission material: listing texts, `listings.csv` to import into Partner Center (generated by `listings.js`, `npm run store-listings`), screenshots, privacy policy. |
| `test/` | Unit tests (`test/unit/`) and UI tests (`test/e2e/`). |
| `scripts/` | Development scripts: `welcome-pictures.js` makes the pictures of the welcome panel's steps (`npm run welcome-pictures`); `demo.js`, the fictional games and sites of those pictures and of the Store screenshots (`store/screenshots.js`). |
| `docs/` | Documentation, see [Documentation](#documentation). |
| `.github/workflows/` | `test.yml` (tests on pushes to `release/**` and on pull requests), release workflow (on `v*` tags), `store.yml` (manual AppX build). |

## Branches and releases

- `release/<major.minor>` (now `release/1.0`): fixes and small polish for the version being released. Release tags (`v1.0.0-beta.2`, `v1.0.0`, `v1.0.1`…) are created here; the release workflow runs on any `v*` tag, whatever the branch.
- `main`: development of the next version (now 1.1; bookmark import/export, unloading of unused pages and the Browse tab, first planned for 1.1, were moved into 1.0 during its beta). New features go on `feature/<name>` branches from `main`, merged back into `main`.
- Experiments go on `experiment/<name>` branches from `main`. On them no tests are added nor run, unless the user asks for it explicitly.
- A fix for the released version is always made on the release branch, then the release branch is merged into `main` (`git merge release/1.0`); never merge `main` into a release branch or cherry-pick features into it. Only exception: while a version is still in beta (no stable tag yet), if the user decides that the features on `main` go into it, the release branch is moved forward to `main` (`git checkout release/1.0 && git merge --ff-only main`), only when the release branch has no commits missing from `main` (merge it into `main` first); then a new beta is tagged.
- Changes on `main` that only touch the project's documentation (`AGENTS.md`, `docs/`, `README.md`) can be brought into the release branch with `git cherry-pick`, so that fixes are made with the current documentation; never commits that change code, packaging or the version.
- When the next version is ready for beta, create `release/<next>` from `main`.

## Tests

- `npm test`: unit tests with `node:test` (`test/unit/`) and UI tests with Playwright on the real app (`test/e2e/`). Details in `test/README.md`.
- A JavaScript error in the overlay page, or a violation of its Content-Security-Policy, fails any UI test.
- They run on Windows, Linux (xvfb) and macOS by `.github/workflows/test.yml` on pushes to `release/**` and on pull requests; for other branches, `main` included, start it by hand (`gh workflow run test.yml --ref <branch>`).

## Build

`npm run dist` builds the packages for the current OS into `dist/`; per-OS scripts and the Store package in [`docs/build.md`](docs/build.md).

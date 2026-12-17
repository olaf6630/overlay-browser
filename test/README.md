# Tests

```sh
npm test            # all
npm run test:unit   # unit tests only (a second)
npm run test:e2e    # UI tests only (the real app, ~20 s)
```

They also run on Windows, Linux and macOS on GitHub on pushes to
`release/**` and on pull requests, or started by hand for other branches
(`.github/workflows/test.yml`); when a UI test fails there, the
`test-results-<OS>` artifact of the run has a screenshot and a Playwright
trace (`npx playwright show-trace trace.zip`) of the failure.

## Unit tests (`test/unit/`)

`node:test`, no dependencies: the modules that do not need Electron
(`urls.js`, `suggest.js`, `settings.js`, `history.js`, `downloads.js`, `versions.js`, `welcome.js`, `accelerator.js`, `context-menu.js`, `window-zoom.js`,
`bookmarks.js`, `platform/hosted.js`,
`platform/desktop-entries.js`) and the data shipped with the app
(locales: same keys and placeholders as `en.json`, keys used by the code
present; predefined lists valid as described in `lists/README.md`; Store
listings within the limits of Partner Center and `store/listings.csv` up to
date with them, see `store/README.md`).

## UI tests (`test/e2e/`)

Playwright starts the real app (`_electron.launch`) and drives its window
like a web page. `helpers.js`:

- `launch({ prefs, foregroundApp, show })`: the app on a new temporary data
  folder (`OVERLAY_TEST_DIR`, see `main.js`) with a `prefs.json` built from
  `prefs` (English, no hide on blur, no update checks unless given):
  the user's preferences, sessions and log are never touched, and the app
  can run while the real one is open. `launch({ dir })` restarts on the
  same folder (persistence); `history` and `downloads` write a
  `history.json` and a `downloads.json` too; `welcome` turns the welcome
  panel on (off otherwise), `install` writes no `prefs.json` (a new
  install: the language is then the system's).
  In test mode `main.js` starts no keyboard hook
  and no update check, and exposes `global.overlayTest` to the test.
- `o.show(app)` / `o.hide()`: shows and hides the overlay as the shortcut
  does; `app` (`{ exe, name, title }`, null = none) is the application it
  is opened over, which chooses the current list.
- `o.inSite(urlPrefix, fn)`: runs `fn(document)` in a site's `<webview>`
  (reached from the main process: Playwright does not see webviews as pages).
- `o.savedPrefs()`: `prefs.json` as on disk; `o.savedDownloads()`: `downloads.json`
  (`o.test('downloads')`: the downloads in memory, with their path; the files
  shown in their folder and opened are in the arrays `shownInFolder` and
  `openedFiles` of `global.overlayTest`); `o.savedHistory()`: `history.json`
  (`o.test('history')`: the entries in memory, `o.test('saveHistory')`:
  written now instead of after the delay).
- `o.close({ keepDir })`: closes the app (and removes its folder unless
  `keepDir`); a JavaScript error in the overlay page, or a violation of its
  Content-Security-Policy, fails the test there.
- `startServer()`: local web server with test pages (`/<name>` has the
  title `<name>`, `?blank=` a `target=_blank` link, `?open=` a
  `window.open` button, `?desc=` and `?og=` a meta description and an `og:description`, `?download=` a file to save, with `&slow=1` one
  that stays in progress, a favicon): tests never use the network, except
  the predefined list test, whose sites are real.
- `o.test(name, ...args)`: calls `global.overlayTest[name]` in the main
  process (`hook` for the keyboard hook's state, `send` for a message to
  the page as `main.js` sends it); `o.contentsId(urlPrefix)`: a webview's
  webContents id, for the messages that name their page.
- System dialogs (file open/save) are replaced from the main process
  (`app.evaluate(({ dialog }) => ...)`, see `bookmarks.spec.js`), and so is
  the native context menu, whose items are recorded and clicked from the
  test (`pages.spec.js`).
- Do not press Enter in the address bar on the address the tab is already on: the page moves the keyboard to the webview at the keydown, the keyup reaches the page while it reloads, and Playwright can wait forever for its acknowledgement (a real keyboard does not). To visit the page again use the Reload button (`#nav-reload`).
- Downloads: in test mode the system's Downloads folder is `downloads` in the test's folder (`main.js`), never the user's.
- `focus.spec.js` needs a window manager that moves the focus between
  windows: skipped on the Linux runner (xvfb has none); so is the
  maximizing test of `zoom-button.spec.js`.

In test mode Chromium has a fake camera and microphone, so that a site's request reaches the permission handler also on machines without them. The developer tools are off, as in the packages (`DEV_TOOLS` in `main.js`), so that the UI tests check it.

The Electron fuses exist only in the packages: `npm run check:fuses` checks
those built in `dist/` against `package.json` (run by the release workflow),
its comparison is unit tested (`check-fuses.test.js`).

Not covered (needs a real system): the global shortcut and the keyboard
hook in a game, focus given back to the game, the foreground app detection
itself (`platform/*`), edge snapping, the tray icon, the Google login, a
link to another application actually opened after the confirmation, a page
actually opened in the system browser.

## Manual checks

Some defenses depend on how each OS delivers the input, and the tests cannot simulate them. A real drop from another application is one example: on Linux (X11), a drop on the overlay does not even arrive as a navigation. See [docs/security.md](../docs/security.md).

When changing one of the areas below, or when updating Electron to a new major version, check on Windows and macOS. Linux is checked too, where the case applies. Use `npm start` with the detailed log on, unless the check says otherwise.

| Area | Check | Expected |
| --- | --- | --- |
| Overlay page (`protectOverlayWindow`) | Drag a link from another browser, then a file from the file manager, onto the Settings; then a file onto the Bookmarks page | The overlay stays on its page; the log has `overlay page: navigation blocked` |
| Links dropped (`index.js`, `droppedUrl`) | Drag a link from another browser onto the empty Browse tab, then onto the Bookmarks page; then onto the tab bar and the address bar | The page is highlighted while the link is over it; the link opens in Browse; on the Bookmarks page it is offered for the current list; the bars do not take the drop |
| Overlay page (`overlay-page.js`, fuses) | Start a package, not `npm start`, on the three systems | The Bookmarks page shows with its logo and style, a site opens in its tab; the log has no `overlay page: failed to load` |
| Site pages (`will-navigate`, `isLocalUrl`) | Drag a file (`.html`, PDF) onto a site page that does not handle drops | The page stays where it is; the log has `site page: navigation to a local address blocked` |
| Open in default browser (`openInSystemBrowser`) | Choose it from a tab's menu, also over a full-screen game, with "hide when it loses focus" on and then off | The page opens and the browser comes to the front; the overlay hides with the option on, stays on top with it off |
| Site pages (reverse check) | Drag a link onto a page that accepts drops, such as Google Docs | The link is inserted in the document |
| Cookie encryption (fuses) | With a package, not `npm start`: start it on the data folder of the previous version (back it up first), then reload sites where you are logged in | The logins are still valid. macOS: the request to access the Keychain is expected (see "Electron fuses" in [docs/build.md](../docs/build.md)); the logins are valid after allowing it |
| Address suggestions (`#suggest`) | Type part of a bookmark's name in the address bar of a bookmark tab whose page is loaded, then in Browse | The dropdown shows above the page, not behind it; a click on a suggestion opens it |
| Popups | "Continue with Google" from a site | The popup's title shows `accounts.google.com`; the login completes |
| Downloads | With "Ask where to save" on every file, download a file from a site, then open it; with the default, download a `.zip` and then a program | The save dialog, titled with the site (macOS: in its message); the file is complete. The `.zip` lands in the download folder without a dialog, the program asks. Windows: opening a downloaded `.exe` shows the SmartScreen warning (Mark of the Web kept after the file is moved) |
| Download manager | Download a large file, watch the button's ring, then from the panel "Show in folder" and "Open file" on a document, over a full-screen game | The ring fills; the overlay hides and the file manager, or the document's application, comes to the front, not under the game |

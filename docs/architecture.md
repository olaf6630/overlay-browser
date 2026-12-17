# Overlay Browser Architecture

## Components and Dependencies

`main.js` manages the window, system tray, preferences, and operating system integration. `index.html` (markup, with its script `index.js` and style `index.css`) manages Home, Settings, lists, and tabs. The `preload.js` bridge exposes the `window.overlay` API to the renderer.

```svgbob
                             Operating system
                       global shortcut or tray
                                        |
                                        v
                             +---------------------+
                             | main.js             |
                             | Main process        |
                             +----------+----------+
                                        |
      +------------------+--------------+--------------+----------------+
      |                  |              |              |                |
      v                  v              v              v                v
+------------+   +------------+  +--------------+  +----------+ +-----------------+
| prefs.json |   | platform   |  | bookmarks.js |  | Pure     | | chrome-hints.js |
| Prefs      |   | index.js   |  | Bookmarks    |  | logic    | | Guest preload   |
+------------+   +-------+----+  +--------------+  +----------+ +-----------------+
                         |
                         v
             +----------------------------+
             | win32 / linux / darwin     |
             | generic: base and fallback |
             +----------------------------+

+------------+   Electron IPC   +--------------+   window.overlay   +--------------+
| main.js    |<---------------->| preload.js   |<------------------>| index.html   |
+------------+                  +--------------+                    +------+-------+
                                                                           |
                                                                           | creates and
                                                                           | controls
                                                                           v
+------------+    tab or popup requests                             +--------------+
| main.js    |<-----------------------------------------------------| Webview      |
+------------+                                                      +--------------+
```

- `index.html` loads `urls.js`, `suggest.js`, `accelerator.js`, `downloads.js`, `history.js` and `index.js`. `main.js` uses `urls.js`, `suggest.js`, `settings.js`, `history.js`, `versions.js`, `accelerator.js`, `context-menu.js`, `permissions.js`, `downloads.js`, `overlay-page.js`, `window-zoom.js` and `welcome.js`.
- `platform/index.js` selects the adapter. The adapters build on `generic.js`, call native APIs through `koffi`, and use `hosted.js` to identify applications such as Minecraft Java Edition. The Linux adapter also uses `desktop-entries.js`.
- `main.js` gets browser profile paths from the adapter and passes them to `bookmarks.js`, which reads bookmarks and handles HTML import and export.
- Electron loads `index.html` and its bridge in the overlay’s `BrowserWindow`. `chrome-hints.js` is a separate session preload that exposes Client Hints to web pages.

References · [Window and startup](../main.js#L1244) · [IPC bridge](../preload.js) · [Platform adapters](../platform/index.js) · [Bookmarks](../bookmarks.js)

## Processes and IPC

- **Main process** (`main.js`): the overlay window, preferences, tray, global shortcut and keyboard hook, site popups, update checks, context menu, permissions of the site pages, Client Hints, cookies, favicon download, bookmark sources and files, diagnostic log, memory measurement. It contains no OS-specific code: everything that depends on the OS goes through `platform/`.
- **Overlay page** (`index.html`, `index.js`, `index.css`): all the UI and the state of lists and tabs; each site page is a `<webview allowpopups>`. Its Content-Security-Policy (in `index.html`) allows only the app's own scripts, styles and images, plus `data:` images (the favicons) and Electron's own style of the `<webview>` (by its hash). It is served from `app://overlay/` (`setupOverlayPage`) in a session of its own, in memory (`overlay-page`): a new file loaded by `index.html` must be added to `PAGE_FILES` in `overlay-page.js`; a picture with one file per language (`data-i18n-picture`, `{lang}` in its path, set by `applyI18n`) to `LOCALIZED_FILES`, which adds a file for each language of `locales/`.
- **Bridge** (`preload.js`): exposes `window.overlay` to the page and carries the IPC channels between the two.
- **Site pages**: run in the shared default session, with the `chrome-hints.js` session preload run in the page's world.

IPC channels, grouped by subject:

| Subject | Channels |
| --- | --- |
| State and navigation | `state:load`, `nav:home`, `nav:settings`, `win:visible`, `app:foreground` |
| Window zoom and positions | `win:zoom`, `win:zoomed`, `win:moved`, `win:zoomMenu`, `win:applyPosition`, `win:savePosition`, `win:removePosition` |
| Lists and sites | `lists:save`, `lists:pin`, `site:open`, `site:openNew`, `site:title`, `site:icon`, `site:zoom`, `tab:menu`, `cookies:clear` |
| Settings | `settings:set`, `settings:changed`, `language:set`, `shortcut:set`, `shortcut:suspend` |
| Browsing history | `history:visit`, `history:title`, `history:description`, `history:icon`, `history:suggest`, `history:get`, `history:remove`, `history:removeHost`, `history:clear` |
| Downloads | `downloads:get`, `downloads:chooseDir`, `downloads:changed`, `downloads:whichList`, `downloads:list`, `downloads:check`, `downloads:cancel`, `downloads:show`, `downloads:open`, `downloads:remove`, `downloads:clearList`, `downloads:clearHistory`, `downloads:page` |
| Predefined lists | `presets:find`, `presets:applied` |
| Bookmarks | `bookmarks:sources`, `bookmarks:read`, `bookmarks:file`, `bookmarks:export` |
| Updates | `update:available`, `update:open`, `update:dismiss` |
| About | `about:open`, `about:copy` |
| Welcome panel | `welcome:ready`, `welcome:close` |
| Start at login | `loginItem:get`, `loginItem:set`, `loginItem:openSettings` |
| Diagnostics and memory | `log:action`, `log:memory`, `log:show`, `log:clear`, `memory:get` |

Every channel the page sends is registered with `handle` / `on` (in place of `ipcMain.handle` / `ipcMain.on`), which answer only the overlay's page (`fromOverlay`: the main frame of the window's webContents, on `app://overlay/index.html`); a message from anything else is refused and logged as an error.

`main.js` sends the page the foreground app at every show (`app:foreground`), the visibility of the overlay (`win:visible`), the window maximized or restored (`win:zoomed`) and moved or resized (`win:moved`), the newer version (`update:available`) and the settings changed from the tray (`settings:changed`); the app version, the locale texts and the content of the welcome panel to show at startup (`welcome`), the steps of its introduction (`welcomeIntro`) and the state of start at login (`loginItem`: null where not offered, `{ development: true }` run from the sources) come with the initial state.

## Classes and Data Model

The application uses JavaScript modules, functions, and objects. `BrowserWindow` and `Tray` are Electron classes. Lists and sites are stored as objects in `prefs.json`. Webviews are created on first access and kept in memory.

```svgbob
+--------------------------+
| Prefs                    |
| settings, pinnedList     |
+------------+-------------+
             | lists
             v
+--------------------------+      match       +-------------------------+
| List                     |<-----------------| Detected application    |
| id, name, match          |                  | executable or title     |
| activeTab                |                  +-------------------------+
+------------+-------------+
             | sites: zero or more
             v
+--------------------------+                  +-------------------------+
| Site                     |                  | Browse                  |
| id, url, title           |                  | shared across lists     |
| icon, iconSrc (optional) |                  +------------+------------+
+------------+-------------+                               |
             | webviews[id]                                | webviews[BROWSE]
             | zero or one                                 | zero or one
             v                                             v
+--------------------------+                  +-------------------------+
| Site webview             |                  | Browse webview          |
+--------------------------+                  +-------------------------+
```

`match` associates a list with an application’s executable or window title. The general list has `match: null`. `activeTab` records the last active tab for each list. When an idle webview closes, the renderer keeps its last visited URL in memory.

References · [List data](../index.js#L8) · [Webview creation](../index.js#L140) · [Unloading idle webviews](../index.js#L276)

### Preferences File

- Location: `userData/prefs.json`, that is `%APPDATA%\overlay-browser` on Windows, `~/.config/overlay-browser` on Linux, `~/Library/Application Support/overlay-browser` on macOS; the Store version's `userData` is redirected under `%LOCALAPPDATA%\Packages\…`.
- Run from the sources (`npm start`, `app.isPackaged` false) the folder is `overlay-browser-dev` (`data-dir.js`): the packages encrypt the cookies, which the Electron of `node_modules` cannot read (see the fuses in [build.md](build.md)). When it does not exist yet, it is created with a copy of the packaged app's `prefs.json` only (lists, settings; no cookies nor browsing data); afterwards the two are independent. The UI tests use their own folder (`OVERLAY_TEST_DIR`).
- Contents: `version`, `settings` (validated by `settings.js`), `lists`, `pinnedList`, `presetsApplied`, `bookmarkSource`, `updateDismissed`, `window` (the window's bounds), `windowPositions` (the saved positions of the window, see [features.md](features.md#window-zoom-and-saved-positions); added without changing `PREFS_VERSION`: older versions ignore it, and drop it at their next save), `lastVersion` (the version the preferences were last used with, set when the welcome panel is closed, see [features.md](features.md#welcome-panel); added without changing `PREFS_VERSION` either: after going back to an older version and forward again, the panel shows the highlights again), `introPending` (the introduction of a new install not closed yet, shown again at the next start).
- Format version: `version`, `PREFS_VERSION`, to be raised with a conversion in `loadPrefs` when the file changes in a way older versions cannot read; no `version` = 1.
- A file of a newer format is read as far as possible and first copied to `prefs.v<N>.json` (`keepNewerPrefs`).
- Migrations: the old single list (`sites`) goes to the general list, without the sites of the predefined lists; until 1.0 there were two unload delays, the current list's `unloadCurrentAfter` is migrated to `settings.unloadAfter`.

### History File

- `userData/history.json`, next to `prefs.json`: the browsing history (see [features.md](features.md#browsing-history)), in a file of its own since it grows and changes at every navigation. The page sends the visits, titles, descriptions and favicons (`history:visit`, `history:title`, `history:description`, `history:icon`), `main.js` keeps the entries and the favicons in memory (`historyEntries`, `historyIcons`) and writes the file 2 s after the last change and at quit (`saveHistory`), through a temporary file and a rename, like the prefs.
- Contents: `version` (`HISTORY_VERSION`), `entries`, each `{ url, title, description, lastVisit, visits, lists }` (`history.js`; `description` only when the page has one), and `icons`, `{ host: data: URL }`, one favicon per host of the entries. Read by `loadHistory` and `loadIcons`, which keep the valid entries within the limits and the favicons of their hosts; a missing or unreadable file starts an empty history. The description and the favicons were added without changing `HISTORY_VERSION`: an older version reads the file, ignoring them (and drops them at its next save). A file of a newer format is first copied to `history.v<N>.json`.

### Download File

- `userData/downloads.json`: the download history (see [features.md](features.md#download-manager)), a file of its own like the browsing history, and only while `settings.keepDownloads` is on (turning it off deletes it). `main.js` keeps the downloads in memory (`downloadEntries`) and writes the file at every change but the progress (a download confirmed, ended, removed, the history cleared) and at quit while downloads are in progress (`saveDownloads`), through a temporary file and a rename.
- Contents: `version` (`DOWNLOADS_VERSION`) and `entries`, each `{ id, name, path, size, time, state, site, list }` (`downloads.js`): `state` is `completed`, `cancelled` or `failed` (a download still in progress at quit is saved as failed), `site` the host of the page that asked, never its address. Read by `loadDownloads`, which keeps the valid entries within the limits (`pruneDownloads`: 90 days, 200 entries); a missing or unreadable file starts an empty history. The page never gets the paths.

## Pure Logic Modules

Kept out of `main.js` and the overlay page so that they can be unit tested:

- `urls.js`: the page's addresses, loaded by `index.html` with a `<script>` as `OverlayUrls`: `normalizeUrl`, `addressOrSearch`, `droppedUrl` (the address of a link dropped on the overlay's pages), `pageKey` used by `pageMatch`, `samePage`, `sameHost`, `cookieDomain`, `tabPageUrl` (the address opened in the system browser for a tab); also used by `main.js` for `isLocalUrl` (the addresses the site pages never navigate to) and `popupTitle` (the title of the site popups, their page's origin).
- `suggest.js`: the suggestions of the address fields, loaded by `index.html` as `OverlaySuggest` and used by `main.js` for the history: `queryWords`, `matchTier` (how well a page matches), `frecency`, `searchHistory` (the history entries matching a text, the best first), `suggest` (the bookmarks and history pages to show, grouped, without the same page twice), `highlights`, `displayUrl`, `inlineCompletion`.
- `history.js`: the browsing history's entries: `historyKey` (the entry of an address, by `pageKey`), `listMatch` (the key of a list), `recordVisit`, `updateTitle`, `cleanDescription` and `updateDescription` (the page's description, untrusted), `historyHost` (the host the entries are grouped by), `removeEntry`, `removeHost`, `setIcon` and `pruneIcons` (the favicons per host), `pruneHistory` (the age and size limits), `loadHistory`, `loadIcons` and `historyFile` (the content of `history.json`); also loaded by `index.html` as `OverlayHistory`, for the History page: `groupHistory` (grouping, order, search and filter by list), `normalizeText`, `visitAge`, `ofHost`.
- `settings.js`: `DEFAULT_SETTINGS` (`keepDownloads` among them), ranges, `HISTORY_DAYS`, `ACCENTS`, `SEARCH_ENGINES`, `isValidSetting`, `loadSettings`.
- `languages.js`: `matchLanguage`, the app's language that matches the system languages (exact tag, then the Chinese variant by script or region, then the base language).
- `versions.js`: `parseVersion`, `compareVersions`, `newestRelease` (which GitHub release is offered).
- `welcome.js`: what the welcome panel shows at startup (`welcomeContent`: the steps of the introduction after an install, then the choices; after an update a general step, then those of the versions in between; nothing otherwise; without the steps this system cannot show), `introSteps` (the introduction opened from About), `FEATURES` (the steps on the features, each with the version that brought it), `RELEASES` (the other content tied to each version: its smaller highlights, `notes`, and other content, `extras`), `isNewerVersion` (whether `prefs.lastVersion` is to be updated).
- `accelerator.js`: `parseAccelerator` (the shortcut as the keyboard hook sees it); `acceleratorLabel` (as it is shown: Settings page, tray tooltip, messages, with the Super key named as on each OS, Win/Cmd/Super, the saved value unchanged); also loaded by `index.html` as `OverlayAccelerator`.
- `downloads.js`: `shownFileName` (a downloaded file's name as shown, in the save dialog and the downloads), `isRunnableFile` (programs, scripts, installers and shortcuts, never opened from the downloads), `asksWhereToSave` (whether a download goes through the save dialog, by `settings.downloadConfirm`), `savedFileName` and `numberedName` (the name of a file saved without asking, and of the next free one); the download history: `loadDownloads`, `pruneDownloads`, `downloadsFile` (the content of `downloads.json`), `panelEntries`; also loaded by `index.html` as `OverlayDownloads`, for `filterDownloads`, `downloadLists`, `groupByDay` and `formatSize`.
- `overlay-page.js`: the overlay page's address (`PAGE_URL`), the files served (`PAGE_FILES`, with those of `LOCALIZED_FILES` for each language) and `pageFile` (the file an address asks for).
- `data-dir.js`: `userDataDir` (the data folder of the packages, of the app run from the sources, of a test), `seedDevData` (the first development folder, from the packaged app's preferences).
- `window-zoom.js`: the window's saved positions (`loadPositions`, `addPosition`, `removePosition`, `sameBounds`, `isValidBounds`), the names of the screens by where they are compared with the primary one (`screenNames`), the drawing of a position on its screen (`screenPreview`) and the content of the zoom button's menu (`zoomMenuState`).
- `context-menu.js`: `contextMenuItems` and `tabMenuItems`, which items the context menus of the pages and of the tabs have, turned into the menus by `main.js`.
- `platform/login-item.js`: the pure logic of start at login (see [platforms.md](platforms.md)): `windowsExecutable` (the portable file, not its extraction folder), `windowsEntryMoved`, `startupTaskLoginItem` (the state of the Microsoft Store version's startup task for the page), `autostartDir`, `autostartEntry` (the XDG Autostart file) and `autostartEnabled`.
- `permissions.js`: `permissionDecision` (allow, deny or ask the user, for the permissions asked by the site pages), `permissionGranted` (the synchronous checks), `linkScheme` and `requestingHost` (shown in the confirmation of a link to another application).

New modules must be added to `build.files` in `package.json`.

## Localization

`locales/*.json`: UI texts, one file per language (code = file name); read by `main.js` and passed to the page. Language: user setting, else first available system language, else English.

A system language matches a file by its exact tag (`pt-BR`), then by its base language (`pt`) (`languages.js`). Chinese has one file per script, `zh-Hans` (Simplified) and `zh-Hant` (Traditional): a tag without a script, such as `zh-CN` or `zh-TW`, gets it from its region (Taiwan, Hong Kong and Macao Traditional, the others Simplified). A Traditional tag never leads to the Simplified file: without `zh-Hant` the next system language is tried.

## Interactions

### Showing the Overlay

```svgbob
+---------+         +---------------+            +----------------+   +------------+     +--------------+
| User    |         | main.js       |            | OS adapter     |   | preload.js |     | index.html   |
+----+----+         +-------+-------+            +--------+-------+   +------+-----+     +-------+------+
     |                      |                             |                  |                   |
     | Shortcut or tray     |                             |                  |                   |
     +--------------------->|                             |                  |                   |
     |                      |                             |                  |                   |
     |                      | beforeShow                  |                  |                   |
     |                      +---------------------------->|                  |                   |
     |                      |                             |                  |                   |
     |                      | shows the BrowserWindow     |                  |                   |
     |                      | afterShow                   |                  |                   |
     |                      +---------------------------->|                  |                   |
     |                      |                             |                  |                   |
     |                      | win:visible                 |                  |                   |
     |                      +----------------------------------------------->|                   |
     |                      |                             |                  |                   |
     |                      |                             |                  | visibility        |
     |                      |                             |                  +------------------>|
     |                      |                             |                  |                   |
     |                      | foregroundApp               |                  |                   |
     |                      +---------------------------->|                  |                   |
     |                      |                             |                  |                   |
     |                      | detected app                |                  |                   |
     |                      |<----------------------------+                  |                   |
     |                      |                             |                  |                   |
     |                      | app:foreground              |                  |                   |
     |                      +----------------------------------------------->|                   |
     |                      |                             |                  |                   |
     |                      |                             |                  | detected app      |
     |                      |                             |                  +------------------>|
     |                      |                             |                  |                   |
     |                      |                             |                  |                   | selects the list
     |                      |                             |                  |                   | restores the tab
```

On platforms that support foreground detection, `beforeShow` remembers the window that had focus. The renderer gives priority to the manually pinned list. When it switches lists, it restores the last active tab for the selected list.

### Saving Lists and Opening Pages

- **Saving a list.** `index.js` calls `window.overlay.saveLists()`. `preload.js` sends `lists:save`, and `main.js` updates `prefs.json`.
- **Opening a page in a tab.** The webview asks Electron to open a page. `main.js` sends `site:open` through the bridge, and `index.html` decides where to open it.
- **Opening a popup.** For an explicit window request, such as a login popup, Electron creates a child `BrowserWindow` of the overlay. `main.js` coordinates its visibility and focus.

References · [Showing the overlay](../main.js#L397) · [List selection](../index.js#L1178) · [Saving lists](../main.js#L1086) · [Tabs and popups](../main.js#L723)

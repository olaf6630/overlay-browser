# Features and Implementation Details

What each feature does and where it is implemented. The overall structure is in [architecture.md](architecture.md), the OS-dependent parts in [platforms.md](platforms.md), the diagnostic log in [diagnostics.md](diagnostics.md).

Contents: [Window, shortcut and tray](#window-shortcut-and-tray) · [Window zoom and saved positions](#window-zoom-and-saved-positions) · [Menus and panels](#menus-and-panels) · [Lists](#lists) · [Bookmarks page](#bookmarks-page) · [Bookmark tabs](#bookmark-tabs) · [Browse tab](#browse-tab) · [Address suggestions](#address-suggestions) · [Page menu](#page-menu-) · [Site popups and new tabs](#site-popups-and-new-tabs) · [Context menu](#context-menu) · [Permissions and links to other applications](#permissions-and-links-to-other-applications) · [Downloads](#downloads) · [Freeing memory](#freeing-memory) · [Browsing history](#browsing-history) · [History page](#history-page) · [Settings page](#settings-page) · [Bookmarks](#bookmarks-import-and-export) · [Ready-made lists](#ready-made-lists) · [Update checks](#update-checks) · [Welcome panel](#welcome-panel) · [Start at login](#start-at-login) · [Google login](#google-login-user-agent-and-client-hints)

## Window, shortcut and tray

- Shown/hidden with a global shortcut (`platform.defaultShortcut`) or from the notification area icon.
- Shortcut: globalShortcut + `uiohook-napi` keyboard hook, required in game (no hook on macOS, see [platforms.md](platforms.md)). The log records which source fired (hook/globalShortcut).
- Tray menu: Show/Hide, Bookmarks, Settings, the "hide when it loses focus" option as a checkbox (`settings.hideOnBlur`, the same as on the Settings page, which is told of the change, `settings:changed`), Quit.
- The window shows only the overlay's page, which has the bridge to the main process (`protectOverlayWindow`): it never navigates (`will-navigate` always prevented: a link or file dropped on it, a form, a script changing `location`; `index.html` is loaded by `loadURL` from `app://overlay/`, its `#` links stay in the page) and opens no windows (`setWindowOpenHandler`). The site pages are `<webview>`s, not affected.
- No application menu on Windows and Linux (`platform.init`, see [platforms.md](platforms.md)), Electron's default menu is removed: the window has no frame, so it was never shown, but its shortcuts worked (Ctrl+W closed the overlay and with it the app, Ctrl+R reloaded the page, Ctrl+Shift+I opened the developer tools, F11, zoom), easy to press by mistake while playing. Text fields keep their shortcuts (copy, paste, undo…) without a menu. On macOS the App and Edit menus alone.
- Developer tools only with `npm start` (`DEV_TOOLS` in `main.js`: `devTools` of the overlay window and of the webviews, in `will-attach-webview`; the popups ignore that option, their developer tools are closed as soon as they open, `devtools-opened`): off in the packages and in the UI tests. With `npm start` F12 opens or closes them, for the page that has the keyboard (overlay page, site page or popup), in a separate window (`before-input-event`): there is no menu to open them otherwise.
- Keyboard: when the window gets the focus it goes to the open site's page (`webview.focus()`), unless a dialog is open. While a dialog is open the keyboard stays in it: Chromium can hand the focus to the site's page behind it on its own (seen on macOS on a slow machine, a few ms after the dialog took the focus, without any `focus()` of the app; `inert` does not prevent it, #45), and the focus then goes back to the dialog's element that had it last (`dialogFocus` in `index.js`).
- Opacity (`settings.opacity`): applied by the page via CSS when `state.platform.opacity === 'css'`, natively by `main.js` otherwise, hidden when `'none'`.

## Window zoom and saved positions

A button at the right end of the tab bar, right of History and Settings (`#zoom-btn`; 'zoom button' in `index.js`, 'window zoom' in `main.js`, `window-zoom.js`): over a game the window often has a few places where it is useful (a corner of the screen, beside the map, on the other monitor).

- **Click**: maximizes the window or restores it, as the system does (`maximize()`, `unmaximize()`; `win:zoom`), the same as a double click on the bar, its drag region. Its icon shows what a click does (Material Icons "open_in_full" and "close_fullscreen"), from the window's `maximize` and `unmaximize` events (`win:zoomed`): also after a double click on the bar.
- **Menu**: held 400 ms (`ZOOM_HOLD`), or with the right click, Shift+F10 or the Menu key (the first item then has the focus; Up and Down move among the enabled buttons), the button opens a menu of the page under it (`#zoom-menu`, a menu of the page, not a native one, so that its items can be drawn): "Maximize" or "Restore", a separator, the saved positions, "Save current position". Its content comes from `main.js` (`win:zoomMenu`, `zoomMenuState`). Opened by holding the button, the item under the pointer when the mouse button is released is chosen, as in the system menus (not the removal of a position, which needs its own click).
- **Saved positions** (`prefs.windowPositions`, the window's bounds, at most 20, `MAX_POSITIONS`; `loadPositions` keeps the valid ones): on two columns, each drawn as its screen in proportion, with the screen's name in its middle and the window where the position puts it over it (`screenPreview`, `screenDrawing` in `index.js`). Checked: the one the window has. Disabled, its window dashed: a position on no screen any more (`isFullyVisible`, a monitor unplugged), drawn on the closest screen. Its screen, size and coordinates in words are its accessible name and its tooltip, with the screen's model when known. Chosen (`win:applyPosition`): the window restored if maximized, then moved there (centered on the primary screen if on none). Its × (`win:removePosition`) removes it, the menu stays open.
- **Save current position** (`win:savePosition`, `addPosition`): at the end of the list, the oldest dropped beyond the limit. Disabled while maximized (applied, the position would not be maximized) and when already saved.
- **Screen names** (`screenNames`): the systems number the screens differently and do not tell how, and the label of a screen (its model) is empty on some systems: the screens are named by where they are compared with the primary one, "Primary", "Right", "Top left"…, and "Right (2)" for the next one in the same direction (the closest first). From the edges, not the centers: a screen overlapping the primary one along an axis is only beside it along the other one (side by side but higher is "Right"). The model, when known, is in the tooltip.
- The menu closes as the other ones (see [Menus and panels](#menus-and-panels)), and when the window is maximized or restored meanwhile: it would show what no longer is.

## Menus and panels

The page's menu ("…", `#nav-menu`), the downloads panel (`#downloads-panel`) and the zoom button's menu (`#zoom-menu`) are handled alike ('menus and panels' in `index.js`, `makePopup`):

- One open at a time: opening one closes the other.
- Closed by a second click on their button, a click elsewhere, Esc (the focus back to their button; not while a dialog is open), the window losing the focus (a click in a site page too), moved or resized (`win:moved`, `main.js`), a tab change and when the overlay hides.
- The bars (tab bar, address bar) are the window's drag regions, where the page gets no click: while one is open they are not (`body.popup-open`), so that a click on them closes it. The drag starts at the next press.

## Lists

The terms the UI uses are in [terminology.md](terminology.md): what the code calls a site is a bookmark, the Home is the Bookmarks page.


- `prefs.lists`: one per application, matched on the normalized executable (`{ exe }`; `{ title }` if unknown; `null` = general list, used when nothing is detected, always present and not removable), created only when the first site is added.
- Named after the application (`foregroundApp().name`, else the window title); lists named after a window title are renamed once the app name is known, except ready-made ones (`renameContextList`).
- The current list is the one chosen by hand (`prefs.pinnedList`) or else the one of the app the overlay was opened over (`foregroundApp()`, sent by `main.js` at every show). "Use" says in its tooltip that the choice lasts (`lists.useTitle`); the notice above the lists says so too (`lists.pinnedDetail`), with "Back to" the application's list.
- A list always opens on its last tab (`activeTab`: a site id, `':home'`, `':settings'`, `':browse'` or `':history'`), its page reopened if it was closed (`showCurrentList`); except when it is chosen or restored by hand from the Bookmarks page ("Use", `pinned-restore`): then the Bookmarks page stays shown.
- The old single list (`sites`) is migrated to the general list, without the sites of the ready-made lists.

## Bookmarks page

The fixed tab `HOME` (`#home-btn`, star icon), named Bookmarks in the UI.


- At its top (`#home-info`): the logo (`assets/logo.png`: the icon's symbols without the tile) and the app name, below them the version (`app.getVersion()` sent by `main.js`) and the newer version if any (`#app-update`), at the right end the About button (`#about-btn`).
- Then all lists: the one in use first, others collapsible; edit sites, use a list, remove a list. Site rows reordered by dragging (`makeSortable`). In a site row the buttons are on a line of their own below the name and address, on the right (`.actions`), so that the name has the whole width; the row's buttons have a smaller text (13px) than the name.
- In the site rows of the other lists, "Add to the list in use" (`site.copyToCurrent`, its tooltip names the current list) copies the site to the end of the current list after a confirmation naming the site and the list (`confirmCopyToCurrent`), creating the list if still new (`copySite`, see [Copying a site to another list](#copying-a-site-to-another-list)); disabled, with "Already in the list in use" as its tooltip, when the current list has its address.
- At the end, the Import and export section: "Import bookmarks…" and "Export bookmarks…" (see [Bookmarks](#bookmarks-import-and-export)); ready-made lists offered on this page when enabled (see [Ready-made lists](#ready-made-lists)).
- About dialog (`#about-dialog`, `openAboutDialog`): logo, name, version and newer version, description, versions of Electron/Chromium/Node and the system (`state.about`, `aboutInfo`); "How it works" (`#about-more`), the introduction of the [welcome panel](#welcome-panel); links to the project, to report a problem, to this version's release notes and to the license, opened by `main.js` in the system browser by name (`about:open`, `ABOUT_LINKS` under `REPO_URL`; not in test mode, only logged); copyright; "Copy information" (`about:copy`: `aboutText`, versions and system in English for a bug report, copied by `main.js`).

## Bookmark tabs

- Tabs of the current list: one `<webview>` per site, created when its tab is first opened. Tabs reordered by dragging (`makeSortable`).
- Context menu of a tab (right click, Shift+F10 or Menu key on the focused tab; `openTabMenu`): a native menu shown by `main.js` (`tab:menu`, `showTabMenu`, items from `tabMenuItems` in `context-menu.js`, labels `tab.*`), which answers with the command chosen, run by the page:
  - Reload: the tab's page; disabled when it is not loaded.
  - Open in default browser (`openExternal`): the page's current address, the last one visited when the page was closed to free memory, the site's when it was never opened or the address is not http(s) (`tabPageUrl` in `urls.js`). Always enabled, without confirmation; the page is not loaded in the overlay and the current tab does not change. Opened by `main.js` (`openInSystemBrowser`; not in test mode), with the browser's own session: logins made in the overlay do not carry over.
  - Copy address: the site's address (`site.url`), not the page's current one; copied by `main.js`.
  - Add to another list…: a dialog (`#copy-dialog`, `openCopyDialog`) with the lists other than the tab's (`copyTargets`; an application's list still new is not one of them) in a list to choose from (`role="listbox"`, of fixed height, scrolled when the lists are many), the first one that can be chosen selected at first; selected by click or with the arrows, Home and End, confirmed by double click, Enter or the button; the lists that already have the address are shown disabled, "already in the list". The site is copied there (`copySite`), the tabs do not change. Disabled when there is no other list (`otherLists` sent with `tab:menu`).
  - Free memory: as "Free memory" in the Settings (`closePages`); disabled on the current tab and when the page is not loaded.
  - Remove bookmark: as the × and the middle click, with the same confirmation.
- The overlay does not hide on blur while this menu is open (`tabMenu`): when it closes the focus comes back if a command was chosen, otherwise the blur counts. After "Open in default browser" the focus is left to the browser and the blur counts: the overlay hides only with "hide when it loses focus" on, otherwise it stays on top of the browser. Hiding the overlay closes the menu.
- Keyboard: the Tab key reaches one tab of the bar (the current one, or the first), the arrows, Home and End move the focus between the tabs without opening them, Enter and Space open the focused one. The focus given with the keyboard survives the renders (`renderTabs`).
- The site's name follows the title of its page while the page is on the site's address, ignoring query and fragment (`samePage`), e.g. a renamed Google document.
- Titles of new sites without a name: read by `main.js` from the page's HTML (`site:title`, `fetchTitle`). `fetchTitle` and `fetchIcon` take http(s) addresses only (`net.fetch` would also read local files) and stop reading at their limit (`readBody`: the first 200 KB of a page; an icon over 256 KB is dropped), without downloading the rest. `fetchTitle` uses a session of its own, in memory (`ownFetch`, partition `app-requests`): the site, not open yet, does not get the cookies of the site pages; `fetchIcon` uses the site pages' session, with their cookies, since the page is already open (the favicons of sites behind a bot check or a login still load).
- Favicon: shown with the same rule (`page-favicon-updated`, `setSiteIcon`), downloaded by `main.js` (`site:icon`, `fetchIcon`: the overlay page is cross-site for the site, so `Cross-Origin-Resource-Policy` or hotlink protection would block an `<img>` there) and kept in the prefs as a data: URL (`site.icon`, its address in `site.iconSrc`), reset when the address changes, taken over by "Add to bookmarks".
- The address field is editable: an address on the host of the tab's page (`sameHost`: ignoring http/https and `www.`) opens in the tab; one on another host (or a search) opens in the Browse tab after a confirmation, the site's tab keeping its page (`openInSiteTab`). It suggests bookmarks and history pages (see [Address suggestions](#address-suggestions)); another bookmark of the current list is offered as its tab.
- "Add to bookmarks" is also available, but disabled on the tab's own address (see [Browse tab](#browse-tab)).

### Copying a site to another list

- Copy only, no move: to move a site, copy it, then remove it from its list (with its confirmation).
- The copy (`copySite`) is a new site at the end of the target list with the site's address (`site.url`, not the page's current one), its name and its favicon (`title`, `icon`, `iconSrc`), shown at once without fetching them again. Not the page nor its history: the new tab opens the site's address when first opened.
- A list that already has the address (same normalized `url`, `hasUrl`, as `addSites`) cannot be chosen.
- The Browse tab's page cannot be added to another list (only to the current one, "Add to bookmarks").

## Browse tab

- `BROWSE`, right after Bookmarks, one for all lists, always present.
- Address field, also for searches (`addressOrSearch`: an address when it has a scheme or starts with a host, otherwise a search with `settings.searchEngine`, one of `SEARCH_ENGINES` (names validated in `main.js`, addresses in the page) or `'custom'` with `settings.searchCustom`, an address with `%s`). It suggests bookmarks and history pages (see [Address suggestions](#address-suggestions)): a bookmark of the current list is offered as its tab.
- Start page `settings.browseStart` (field with an "×" that empties it); empty = none: the empty page then shows as an example ("Try for example: …") the name of the current list's application, not for the general list, as a link that searches it with the chosen engine (`renderBrowseSuggest`); the "back to the start page" button then closes the page and shows the empty one again.
- "Add to bookmarks" (`#nav-pin`, an outlined star, icon only) turns the page, with its history, into a new tab of the current list (after the site's tab, at the end from the Browse tab), `pinPage`. When its page is the address of one of the current list's tabs (`pageMatch`: ignoring http/https, `www.`, the final `/` and the fragment; also after in-page navigations), that tab is highlighted and the button is disabled.
- The pages it opens in a new tab stay in it.
- Context menu of the tab, opened as on the sites' tabs (`openTabMenu`, see [Bookmark tabs](#bookmark-tabs)): only Reload, Open in default browser and Copy address. The last two use the page's current address (the last one visited when the page was closed to free memory) and are disabled when there is none.

## Links dropped on the overlay's pages

- A link dragged from another application (a browser) onto the overlay's own pages is handled by the page (`dragover`/`drop` in `index.js`), never as a navigation of the window.
- Only an http(s) address with its scheme (`droppedUrl` in `urls.js`): the first address of `text/uri-list`, or else `text/plain`. Files, other schemes (`file:`, `javascript:`…) and plain text that is not an address are ignored. A drag that has both an address and a file is taken: Firefox drags a link with an internet shortcut file too (on Windows); a file alone is not.
- Empty page of the Browse tab: the address opens there, as if typed in the address bar. Its text says so ("You can also drag an address here…", `browse.dropHint`).
- Bookmarks page: an address that is already a bookmark of the current list (`pageMatch`) opens its tab; otherwise the user is asked whether to add it to the current list (`openDialog.newTab`, as "Open in new tab"), and the Bookmarks page stays (`dropOnHome`).
- While a link is dragged over one of these pages, it is highlighted (`.drop-over`).
- Not handled, as before: drops on the Settings, on the tab bar and the address bar (their draggable areas, `-webkit-app-region: drag`, are not expected to receive drops: checked by hand, see "Manual checks" in [test/README.md](../test/README.md)), on a field of a page (the text is inserted) and dragged files. The default drop, a navigation of the window, is blocked by `main.js` (see [Window, shortcut and tray](#window-shortcut-and-tray)). The site pages are `<webview>`s and get their own drops.

## Address suggestions

- Fields: the address bar (`#nav-url`, bookmark tabs and Browse), the address of the add dialog (`#add-input`) and the Browse start page in the Settings (`#opt-browse-start`), each made a combobox by `attachSuggest` in `index.js`.
- Sources: the bookmarks of all the lists, the current list first and then the others in their order (`siteCandidates`), and the history (`history:suggest`: `main.js` searches its entries with `searchHistory`, so the page never gets the whole history). No network suggestions, no browser bookmarks.
- Matching (`suggest.js`): every word typed (case ignored; a single word without its scheme and `www.`) in the name or the address. The best first: a host starting with the text, then words matching the start of a word, then elsewhere; the history by how often and how lately a page was visited (`frecency`). At most 6 bookmarks and 6 history pages; a page already suggested is not repeated (`pageKey`, as `pageMatch`).
- Dropdown (`#suggest`, one for all the fields, `position: fixed` under the field, above the pages and the dialogs): grouped as "Bookmarks — <list>", "Other lists" (each with its list's name) and "History"; favicon (a history page takes that of a bookmark on the same host), name or title and address, the matching parts highlighted.
- Keyboard and mouse (ARIA combobox: `role="combobox"`, `aria-expanded`, `aria-activedescendant`): Down and Up move (Down on a field with text opens it), Enter or a click chooses; Enter with nothing highlighted is the field's own Enter on its text. Esc closes it and takes the inline completion away; the next Esc does what it does in the field (the address bar shows the page again, the dialog closes). Closed when the field loses the focus, at a tab change, when the window loses the focus, is resized or a page scrolls, and when the overlay hides.
- Inline completion (`inlineCompletion`): when the text typed is the start of a suggested host (ignoring the scheme and `www.`), the rest of the host follows it, selected, so that the next key replaces it. Not while deleting (`inputType` `delete*`) nor composing.
- What a suggestion does: in the address bar, a bookmark of the current list other than the tab's own shows "Switch to tab" and activates its tab; any other opens as if typed (`openTyped`). In the add dialog the bookmarks of the target list and their pages in the history are not suggested (`hide`), and one chosen is added at once. In the Settings, one chosen is saved as the start page at once.

## Page menu ("…")

- Button right of the address (sites' tabs and Browse, `#nav-more`) with a menu of operations on the active page (`#nav-menu`, closed as the other menus, see [Menus and panels](#menus-and-panels)).
- Delete the cookies of its domain, after a confirmation (`cookieDomain`: the host without `www.`; `main.js` `cookies:clear` removes from the shared default session the cookies of that domain, its subdomains and its parent domains, then the page reloads; the log has the tab and the count, never the domain).

## Site popups and new tabs

- Site pages are `<webview allowpopups>`.
- Each webview gets the options of a plain web page whatever its attributes (`will-attach-webview`): no preload, no Node, context isolated, sandboxed; only http(s) addresses, only added by the overlay's page.
- The site pages and their popups never navigate to local files nor to the browser's internal pages (`will-navigate`, `isLocalUrl` in `urls.js`: `file:`, the overlay page's `app:`, `view-source:`, `chrome:`, `devtools:`…), e.g. a file dropped on a page. A list of refused schemes, not of allowed ones: the links to other applications go on to their confirmation (see [Permissions](#permissions-and-links-to-other-applications)), `blob:` documents still open.
- What a browser opens in a tab (`target=_blank` links, `window.open` without window features, Ctrl/middle click: `disposition` `foreground-tab`/`background-tab`) is denied and sent to the page (`site:open`), which shows it in the current list's tab of the same site (same host; the opener's tab first) or asks whether to add it as a new site (`openSiteUrl`).
- Explicit windows (`window.open` with features: logins such as "Continue with Google", which need `window.opener`) open as child windows of the overlay, always on top, also when a popup opens them (`handleWindowOpen`, set on the site pages and on each popup).
- A popup has no address bar: its title is the origin of its page (`popupTitle` in `urls.js`, updated at each navigation), never the page's title, which could imitate another site's address. Host and port; internationalized names in their `xn--` form, so that a look-alike of a known name shows; "Not secure" (`popup.notSecure`) for http; the scheme alone without an origin (`data:`), `about:blank` as it is.
- At most 5 popups open at a time (`MAX_POPUPS`, counted from their opening to their closing): beyond, `window.open` gets nothing.
- For the hide on blur the overlay and its popups count as one window (focus moving between them is not a blur, `overlayFocused`); the popups are hidden and shown again with the overlay (`hiddenPopups`); when one closes the overlay takes the focus back.
- While a system dialog is open (bookmark files, confirmation of a link to another application) the overlay does not hide on blur (`dialogOpen`, `withDialog`).

## Context menu

`context-menu` event in `main.js`, items from `contextMenuItems` (`context-menu.js`), acting on the clicked page, enabled from `editFlags`, labels `edit.*` in the locales:

- In the text fields (`isEditable`; overlay page, site pages and their popups): Undo, Redo, Cut, Copy, Paste, Select All.
- On text that cannot be edited: Copy and Select All only, anywhere in the site pages and their popups; in the overlay page only on a read-only text field (`formControlType`) or a selection.
- On a link of the site pages, first Open in new tab (http(s) only; `site:openNew`: the page asks whether to add it as a new tab of the current list, after the tab it comes from, and does nothing if refused; a tab already on that address is shown instead, `openLinkInNewTab`), Open in default browser (http(s) only, `openInSystemBrowser` in `main.js`; not in test mode) and Copy address. The link opens in the system's default browser without confirmation (the confirmation of the links to other applications is for the links opened by the pages), with that browser's own session: logins made in the overlay do not carry over. The overlay is not hidden: with "hide when it loses focus" on it hides when the browser takes the focus, otherwise it stays on top of the browser (hiding it first would give the focus back to the game, which could cover the browser).
- On an image (`mediaType`, `hasImageContents`): Copy image (`copyImageAt`), after the link items.

## Permissions and links to other applications

Without a handler Electron grants every permission a page asks for. `setupPermissions` in `main.js` sets the handlers of the default session (site pages and their popups); the decisions are in `permissions.js`:

- Granted: `fullscreen` (videos) and `clipboard-sanitized-write` (the sites' "copy" buttons).
- Denied: everything else (camera, microphone, location, notifications, reading the clipboard, screen capture, MIDI, pointer and keyboard lock, file system, permissions unknown today). The synchronous checks (`setPermissionCheckHandler`, e.g. `navigator.permissions.query`) answer the same; devices (HID, USB, serial) are always denied (`setDevicePermissionHandler`).
- Links to other applications (`openExternal`: `steam:`, `mailto:`…): a system dialog asks every time, naming the site and the link's scheme (`confirmExternalLink`; Cancel is the default). Never asked, always denied: files, network shares (`smb:` and similar, which on Windows can send the network credentials), Windows handlers abused to run code (`ms-msdt:`, `search-ms:`…), the schemes the overlay opens itself; also while the overlay is hidden or another confirmation is open.

## Downloads

Without a handler Electron saves what a page downloads after its own save dialog, which the overlay does not know about (it could hide on blur), with no sign of the site asking and no limit. `setupDownloads` in `main.js` handles `will-download` of the default session (site pages and their popups):

- The download starts paused into `download-parts` in the data folder (Electron wants the file's path at once; the folder is emptied at each start).
- Where it goes (`downloadTarget`), as the browsers do in their different ways: "Ask where to save" in the Settings (`settings.downloadConfirm`, `asksWhereToSave` in `downloads.js`) is `'all'` (every file), `'runnable'` (default: only programs, scripts, installers and shortcuts of the three systems, `isRunnableFile`) or `'none'`. There is no confirmation of the app: asking is the save dialog.
- Asked: the system save dialog, in the download folder with the file's name (`shownFileName`: without control characters nor bidirectional overrides, which could disguise `photo\u202Egpj.exe` as `photoexe.jpg`; at most 100 characters, extension kept), its title naming the site (`download.saveTitle`; on macOS, which shows no title, its message). Opened with `withDialog`: the overlay does not hide on blur meanwhile. One at a time (`downloadConfirmOpen`): a download that would ask while one is open is denied.
- Not asked: saved in the download folder (created if missing) with `savedFileName` (also without the characters that some system does not allow in a name, and never a Windows device name such as `con`); if the name is taken, by a file or by another download still in progress (`pendingTargets`), `numberedName` gives `map (1).zip` (`freeDownloadPath`); checked again at the end, so that a file that took the name meanwhile is not replaced.
- The download folder: the one chosen in the Settings (`settings.downloadDir`) if it still exists, otherwise the system's Downloads folder (`downloadDir()` in `main.js`; in test mode `downloads` in the test's folder).
- None while the overlay is hidden, asked or not: the user cannot have asked for it.
- The download goes on, and the file moves to its path when complete (copied when on another disk). Cancelled, denied or failed: the partial file is deleted.

### Download manager

Once its path is known (chosen or not), a download is shown as in the browsers: a button in the tab bar, its panel, and the download history page. `main.js` keeps the downloads (`downloadEntries`, see "Download File" in [architecture.md](architecture.md#download-file)) and sends them to the page at every change (`downloads:changed`, the progress at most every 250 ms), without their path: the page acts on them by id.

- **Downloads button**, left of the Settings (`#downloads-btn`): shown only while there is a download to show, that is while `downloadEntries` is not empty (in progress, in the panel or in the history). Nobody who never downloaded anything sees it; after a download it stays, after a restart too, while the history has entries. While downloads are in progress a ring around its icon fills with their progress (turning while a size is not known), and its tooltip says how many. Click: opens the panel.
- **Panel** (`#downloads-panel`): the downloads of the session (`panelIds`), those in progress and then the 10 most recent finished ones (`panelEntries`, `PANEL_MAX`), the most recent first. Each row: the file's name (`shownFileName` of the name chosen in the save dialog), its size or progress, the site (host only), its state (in progress, cancelled, failed, file missing), and its buttons: Cancel while in progress; Show in folder (a folder icon, its text in the tooltip and the accessible name) and Open file when complete. "Clear list" (`downloads:clearList`) empties the panel, not the history nor the files: the button stays; those in progress stay. "Show all downloads" opens the history page. It closes as the other menus (see [Menus and panels](#menus-and-panels)).
- **Download history page** (`#downloads-page`, `active` = `DOWNLOADS`): a page inside the overlay like the Settings, opened on demand and not a tab (never a list's `activeTab`): from the panel, with **Ctrl+J** (**Cmd+Shift+J** on macOS; from a site page `main.js` gets the keys and sends `downloads:page`), and with "Show download history" in the Settings. All the downloads kept, grouped by local day (Today, Yesterday, then the dates: `groupByDay`), with a search by file name and a filter by list (`filterDownloads`, `downloadLists`: the lists the downloads started from, a removed list by its application). Each row: name, size, time, site, list and state; Show in folder, Open file, and Remove from history (`downloads:remove`, never the file). "Clear download history" (`downloads:clearHistory`, after a confirmation) removes all the finished ones, in the panel too: the button disappears unless a download is in progress.
- **The list** a download started from: `main.js` asks the page (`downloads:whichList`, with the webContents id of the page that asked), which answers (`downloads:list`) with the list of that site's tab, the list in use for the Browse tab and the popups.
- **File missing**: when the panel or the history page opens, and when the overlay is shown again with one of them open (`win:visible`) (`downloads:check`), `main.js` checks that the files of the completed downloads still exist (`missing`, in memory only); such a download offers neither Show in folder nor Open file.
- **Actions** (`downloadFileAction`): Show in folder is `shell.showItemInFolder`, Open file `shell.openPath`; Open file is never offered, nor done by `main.js`, for programs and scripts (`isRunnableFile`): only Show in folder. The file manager or the application opened would end up under the overlay, which is always on top: the overlay hides right after the action, without giving the focus back to the game (as "Show log file"). In test mode the files are recorded in `overlayTest.shownInFolder` and `overlayTest.openedFiles`.
- **Settings**, Downloads section: "Ask where to save" (`settings.downloadConfirm`, see [Downloads](#downloads)); "Save downloads in" (`settings.downloadDir`, `''` = the system's Downloads folder, shown with "(default)"): "Change" opens the system's folder dialog (`downloads:chooseDir`, `main.js` sets the setting), "Reset to default" sets `''`; the page cannot set another folder itself (`settings:set` refuses any value but `''` for it). "Keep the download history" (`settings.keepDownloads`, on by default). Off: `downloads.json` is deleted, only the downloads of the panel stay in memory, and "Clear list" or the end of the session forgets them (the button goes too); on again: what there is gets saved. "Show download history", "Clear download history".
- No "download again" nor "copy address": they would need the download's address, which is not kept.

## Freeing memory

The code calls it unloading (`unloadPage`, `settings.unloadAfter`); the UI says Free memory, never close.


- Pages not in use, i.e. all but the active tab of the visible overlay (`win:visible` sent by `main.js`), are each closed after some minutes without use, whatever their list: 5–60, `settings.unloadAfter` (`sweepPages`). Until 1.0 there were two delays: the current list's `unloadCurrentAfter` is migrated to it.
- "Never free the memory of unused pages" (`settings.keepPages`, checkbox above the delay): no page is closed but by hand; the delay's slider stays visible, disabled, and `unloadAfter` is kept for when the box is unchecked. The memory section's rows show no "(memory freed in N min)" meanwhile. Unchecking it starts again the time without use of every page not in use (`setKeepPages`), so the pages unused for longer than the delay are not all closed at once. With #28 it is meant to become the default of a per-list and per-tab option.
- Or by hand from the Settings page, memory section: first the app's own processes (interface, main process, GPU, other processes); then, set apart, the processes of the pages grouped by list, each group with its total and a "Free memory" for all its pages, closed at first, opened and closed by clicking its row like the lists on the Bookmarks page (`memoryExpanded`); Browse and processes shared by pages of different lists as single rows; each part sorted by memory. "Free memory" on each page's row (pages sharing a process are freed together; the column is as wide as the label) and "Free the memory of all pages" (`closePages`).
- Or from the context menu of a tab (see [Bookmark tabs](#bookmark-tabs)).
- A page whose memory was freed loads again from the last address visited (`lastUrls`, kept in memory only).
- Memory per process measured by `platform.memoryUsage` (see [platforms.md](platforms.md)).

## Browsing history

- What is recorded: the pages visited in the site tabs and in the Browse tab, http(s) only (`did-navigate`, and `did-navigate-in-page` of the main frame, in `getWebview`, sent with `history:visit`); not the site popups, which are windows of `main.js` and not `<webview>`s. The page loaded again after its memory was freed, and a reload, are visits too.
- One entry per address (`history.js`), the same page as `pageMatch` sees it (`pageKey`: http/https, "www.", final "/" and fragment ignored), with the last address visited without its fragment, the page's title, the time of the last visit and the visit count. A navigation within the page that only changes the fragment updates the time, without counting a visit.
- The title follows `page-title-updated` (`history:title`): the entry of the address the page is on takes it.
- The description, for the search of the [History page](#history-page): after `did-stop-loading` and after an in-page navigation of the main frame, the page's `<meta name="description">`, or its `og:description` when it has none, is read with `executeJavaScript` on the webview (`DESCRIPTION_SCRIPT`, `readDescription` in `getWebview`), only for http(s) pages and dropped if the page changed meanwhile; sent with `history:description`. The site's page runs the script in its own world and controls the result: `main.js` keeps it only if it is a string, whitespace collapsed, cut to 300 characters (`cleanDescription`), on the entry of that address; none is kept when the page has none. Not for the popups (not `<webview>`s).
- The favicons: one per host (`historyHost`: with the port, without "www."), from `page-favicon-updated` (`history:icon`), downloaded by `main.js` as the tabs' icons (`fetchIcon`; a `data:` image as it is), once per address and session, kept only while the history has an entry of the host (`setIcon`, `pruneIcons`: dropped with its last entry, at the next save).
- The lists: each entry keeps every list it was visited from, by the key of the list as in `prefs.lists` (its `match`: `{ exe }`, `{ title }`, `null` for the general list): the site's list for a site tab, the current list for the Browse tab (also a list not created yet, the application's). The entry of a deleted list keeps its key: the History page shows it only when the history is not filtered by list.
- Kept by `main.js` in `history.json` (see [architecture.md](architecture.md#history-file)), saved 2 s after the last change and at quit.
- Limits: the visits older than `settings.historyDays` (7, 30, 90 or 365 days, default 90; `HISTORY_DAYS`) are dropped at load and at every save; at most `MAX_ENTRIES` (3000) entries, the least recent dropped.
- Settings, History section: "Keep the history for" (`settings.historyDays`): lowering it drops the older entries at once (the file is saved). "Clear history", after a confirmation (`history:clear`): empties it in memory and on disk.
- The address fields suggest its pages (see [Address suggestions](#address-suggestions)), the [History page](#history-page) shows them.

## History page

The fixed tab `HISTORY` (`':history'`, `#history-btn`, Material Icons "history"), on the right of the tab bar, left of Settings (after the Downloads button when it shows): icon and name, or icon only, like the other fixed tabs (`settings.fixedTabs`). A page like the Settings (`#history-page`), a list's `activeTab` too. Meant to find again a page visited in the last days and not bookmarked, so organized by site rather than as a flat list by date.

- The page gets the whole history and the favicons from `main.js` when it opens, when the overlay is shown again on it and after a deletion (`history:get`, `loadHistoryPage`); grouping, search and filter run in the page, in memory (`groupHistory` in `history.js`, loaded by `index.html` as `OverlayHistory`): the history has at most a few thousand entries.
- Groups by host (`historyHost`: "www." ignored, like `sameHost`), not by registrable domain: every Fandom wiki is a subdomain of `fandom.com`, grouping them together would make the groups useless (and no Public Suffix List is needed). Groups ordered by their most recent visit, the pages of a group by their last visit, the most recent first.
- Group header (`.hg-toggle`, `aria-expanded`): favicon (a generic icon when there is none), host, number of pages, time of the last visit; page row (`.he`): title (the address when there is none), address in small text, time of the last visit. The time: relative for today ("5 min ago", "Just now" under a minute; `visitAge`, `Intl.RelativeTimeFormat`), otherwise day and time (`toLocaleString`).
- Expansion: the groups are closed except the first one; a click opens or closes one, the choice kept until the app is closed (`historyOpen`). A group of more than 10 pages shows the 10 most recent and "Show all (N)" (`historyAll`).
- Search (`#history-search`), as you type: every word of the query in the host, address, title or description of a page (each word in any of them), case and accents ignored (`normalizeText`: lowercase, NFD without the combining marks). With a query: only the groups with matching pages, all open, with only those pages (not cut at 10); a group whose host has every word shows all its pages (`hostMatch`). "No pages found." when nothing matches, "No pages in the history." when it is empty.
- "Only <list>" (`#history-only`): only the visits made from the current list (the entry's `lists`, see [Browsing history](#browsing-history)). Off by default; the choice is kept until the app is closed (`historyOnlyList`), whatever the list: its name follows the current list.
- A page: a click opens it in the Browse tab (`browseTo`). "Add to bookmarks" adds it as a bookmark at the end of the current list (`addFromHistory`: its title, the host's favicon as its icon until its page reports its own), without a confirmation; disabled when the address is already one of the list's tabs (`pageMatch`). "Delete" (×) removes its entry (`history:remove`).
- A site: "Delete" (× in its header) removes all the entries of the host after a confirmation that says how many (`history:removeHost`); its favicon goes at the next save.
- The log never has anything of the history: no addresses, hosts, titles nor searches (see [diagnostics.md](diagnostics.md)).

## Settings page

Besides the settings described in the other sections (shortcut, start at login, hide on blur, unload delay and "never" option, search engine, Browse start page, update checks, detailed log), all validated by `settings.js`:

- Window opacity (`settings.opacity`, see [Window, shortcut and tray](#window-shortcut-and-tray)).
- Accent color (`settings.accent`): a name from the predefined palette; names validated in `main.js` (`ACCENTS`), colors in the page (`ACCENT_COLORS`, CSS variables `--accent`/`--accent-text`); the fixed tabs (Bookmarks, Browse, History and Settings) have their text in the accent color.
- Fixed tabs with icon and name or icon only (`settings.fixedTabs`: `'labels'`/`'icons'`, class `fixed-icons` on body).
- Language (see [Localization](architecture.md#localization)).
- Memory section (see [Freeing memory](#freeing-memory)).
- History section (see [Browsing history](#browsing-history)).
- Downloads section (see [Download manager](#download-manager)).
- Diagnostics section: the detailed log option and buttons to show the log file and to empty it (see [diagnostics.md](diagnostics.md)). "Show log file" (`log:show`) opens the file manager on `overlay.log` (`shell.showItemInFolder`; not in test mode, the file is recorded in `overlayTest.shownInFolder`), then hides the overlay, which is always on top and would cover the file manager. The focus is not given back to the window the overlay was opened over (`hideWindow` without `beforeHide`): the game would take it and could cover the file manager. Same on Windows, Linux and macOS.

## Bookmarks import and export

`bookmarks.js`, read-only on the browsers' data.

- Sources: one per browser profile, from the folders given by `platform.bookmarkStores()`:
  - Chromium browsers: `Bookmarks` JSON + profile names from `Local State`. The profile folders are `Default` and `Profile <n>`, plus those `Local State` (`profile.info_cache`) lists with other names (created with `--profile-directory`). Chrome's Beta, Dev and Canary channels are separate browsers (`Chrome Beta`, `Chrome Dev`, `Chrome Canary`) with their own data folders. Opera also with its Speed Dials and other `custom_root` folders. A profile signed in to a Google account without sync keeps the account's bookmarks in `AccountBookmarks`, next to `Bookmarks`: both are read, the account's first, merged into the same top folders as Chrome shows them; a profile with only one of the two is listed too. Chrome also writes encrypted copies (`EncryptedBookmarks2`, `EncryptedAccountBookmarks2`; on Windows with "v20" app-bound encryption, which other apps cannot read): they are not read, and a browser that has only those is logged as such.
  - For the log, what the Chromium data folders have (profiles numbered, files by kind), and the browsers whose data folder is missing, with whether their program is installed or their data folder moved by a policy (see [diagnostics.md](diagnostics.md)).
  - Firefox and derivatives: `profiles.ini` + `places.sqlite`, read from a temporary copy with its `-wal` through `node:sqlite`, so it works with Firefox open.
  - Firefox's profile manager (profile groups): the profiles it creates are not in `profiles.ini`, only in the `Profiles` table (`path`, `name`) of `Profile Groups/<StoreID>.sqlite`, read the same way. Only the groups whose `StoreID` is in `profiles.ini` are read: Firefox creates the database also for those who never use the profile manager. `path` is relative to the data folder (with `\` on Windows) or absolute; a profile in both is one source, named as in the database (as Firefox shows it). A group that cannot be read leaves the profiles of `profiles.ini`, and is logged.
  - A browser can be installed more than once (Snap and Flatpak on Linux, Microsoft Store on Windows): each installation's profiles are sources, named by profile when the browser has several; a profile listed by two installations is one source.
  - A part of a folder can have a `*` (`expandDir`): the Microsoft Store package folders, named after the publisher.
  - Folders found without bookmarks to read are returned as `empty` with the reason, for the log (see [diagnostics.md](diagnostics.md)).
  - Or an HTML file in the Netscape format chosen with the system dialog (`bookmarks:file`; the overlay does not hide on blur while it is open, `fileDialogOpen`).
- Returns a tree of folders (`root`: bar/menu/other/mobile) and http(s) bookmarks.
- The browser source read last is remembered across restarts (`prefs.bookmarkSource`: its bookmarks file, since the sources' ids are positions in the list) and shown first when the dialog opens.
- In test mode the browsers' folders come from `bookmark-stores.json` in the test's data folder.
- Import, from the add dialog (`openAddDialog`):
  - from the "+" in the bar, with the Address and From browsers tabs, into the list in use;
  - from "Import bookmarks…" in the Import and export section at the end of the Bookmarks page (`home`), bookmarks only, into a list chosen in the dialog (the current one at first);
  - tree with checkboxes, search, addresses already in the list not selectable, selection by address (`addSites` skips duplicates).
- Export (`openExportDialog`, "Export bookmarks…" in the same section): the same tree component (`treePicker`) with one folder per list and its sites, all selected at first, plus an "all bookmarks" checkbox; saved by `main.js` (`bookmarks:export`, system save dialog) as a Netscape HTML file with one folder per list (`toHtml`).

## Ready-made lists

Called predefined lists in the code (`lists/`, `PRESETS_ENABLED`, `findPreset`).


- `lists/`: ready-made lists shipped with the app (`index.json` maps executables to files, see `lists/README.md`).
- Disabled for now: `PRESETS_ENABLED` false in `main.js`, so `findPreset` finds none, none is loaded or offered, and the migration of the old single list keeps their sites. The UI tests can turn them on with `launch({ presets: true })` (`OVERLAY_TEST_PRESETS`); their two tests are skipped meanwhile.
- When enabled: loaded automatically the first time the overlay is opened over an app that has no list yet (`prefs.presetsApplied`), then only offered on the Bookmarks page if that list is removed.

## Update checks

- The GitHub releases (`RELEASES_API`) are checked 10 s after startup and then every 6 hours, from the session of the app's own requests (`ownFetch`), without the cookies of the site pages (a GitHub login in the overlay would tie the check to the account; `checkForUpdate`, `settings.checkUpdates`, Settings, Behavior section).
- Not in the Store version (`process.windowsStore`: option hidden); not in test mode.
- Prereleases count only when the running version is a prerelease (`newestRelease`).
- The newer version is sent to the page (`update:available`), which shows it next to the app version at the top of the Bookmarks page (`#app-update`, a link to the release page) and as a strip below the address bar (`#update`) with a button opening the release page in the system browser (`update:open`) and a close button (`update:dismiss`, `prefs.updateDismissed`: the strip is not shown again for that version, the Bookmarks page still shows it).

## Welcome panel

After an install the app starts hidden, with only the tray icon: without the panel a user who does not know the shortcut could think nothing happened. A panel of the overlay page (`#welcome`, a `.modal` like the dialogs, before them in the page so that a dialog opens above it; 'welcome panel' in `main.js` and `index.js`), shown at startup:

- **Steps**: the content is a sequence of steps (`steps` in `welcome.js`, each `{ id }` and its data), shown one at a time, each a section of the panel (`.welcome-step`, `data-step` = its id; a step the page has no section for is skipped). "Back" (`#welcome-back`, not on the first step) and the main button (`#welcome-next`) move between them, with which step of how many at their left (`#welcome-progress`, only with more than one step); on the last step the main button closes the panel. The panel is as large as the window but for a 24 px border, at every step, so that it hides what is below: the head and the buttons stay in place, a step longer than the room scrolls. Its label is "Next", or the locale key in `data-next-label` of the section it leads to (e.g. "Initial setup" before a step of choices). A step of choices applies them at once, as the Settings page does (e.g. `startAtLogin`, see [Start at login](#start-at-login)).
- **Features**: a step per feature of the app (`FEATURES` in `welcome.js`, in the order shown, each with `since`, the release that brought it, from 1.0.0: the betas before it do not count): a description and a picture. Now: one list of bookmarks per game (`lists`, 1.0), the Browse tab (`browse`, 1.0), the history (`history`, 1.1), the downloads (`downloads`, 1.1), the window positions (`positions`, 1.1). A new feature worth presenting gets its step there, with its version: whoever updates past that version sees it.
- **Pictures**: one per step and per language, `assets/welcome/<step>-<code>.png`, chosen by `data-i18n-picture` in `index.html` (`{lang}` in its path, set by `applyI18n`), all of the same size, 852×387 px: the room of a step below three lines of text in the window of the default size (1000×700), with a 24 px margin around their frame, smaller only in a smaller window. Screenshots of the app with fictional games and sites, made by `npm run welcome-pictures` (`scripts/welcome-pictures.js`, a scene per step: the window as wide as the pictures with its texts at 90%, about what the window of the default size shows; a list in use with two bookmarks, whose tabs have room for their names; the sites served by the app itself, the screens of the positions replaced). To make again after changing the look of what they show; a new language or step needs its pictures, see `LOCALIZED_FILES` in `overlay-page.js`.
- **New install** (no `prefs.json`): the introduction: what the app is and how to show it (`welcome`: the current shortcut, `<kbd>`, or that it could not be registered, `state.shortcut` null; where the tray icon is on this OS, `welcome.trayWindows`, `trayMac`, `trayLinux`), then every feature, then the choices (`installSteps`): start at login (`startAtLogin`). Last button "Get started". Until it is closed `prefs.introPending` is true: the next start shows the introduction again, although `prefs.json` now exists.
- **Update** (`prefs.lastVersion` older than the running version; missing or invalid: preferences of 1.0.x, which did not save it): first a general step, as the introduction starts with one (`updated`: welcome to the version, the running release, `welcome.updated`; every feature can be seen again from About, `welcome.updatedAbout`); then the steps of the features newer than the version last used, each with "New in version <x.y>" in the head (`#welcome-new`, from the step's `since`); then the smaller highlights of the versions in between (`RELEASES` in `welcome.js`: `notes`, a locale key per version, `welcome.notes.<major.minor>`, one item per line, "Also new in version <x.y>" after steps of features), all in one step (`notes`); then a step per other content tied to a version (`extras`, by name, its section in the page: `startAtLogin` for 1.1, so that who updates from 1.0 is asked too). Shown only if there is something: nothing for a version with fixes only. A version in `FEATURES` or `RELEASES` is a release (x.y.z): its prereleases, the development version included, show it too, and the release no longer does after them. Button "Continue".
- **Same version or older** (a downgrade): nothing.
- `main.js` decides at startup (`initWelcome`, `welcomeContent`; the steps that cannot be shown on this system are left out, `skip`: `startAtLogin` where start at login is not offered) and sends the content with the initial state (`state.welcome`). The page opens the panel, then asks to be shown (`welcome:ready`): the overlay shows without looking for the application it is opened over (`showWindow(…, { detectApp: false })`: it would be the installer or the desktop), on the list in use.
- While it is open `hideOnBlur` is ignored: the overlay hides only with the shortcut or the tray. Esc and a click outside do not close it.
- `prefs.lastVersion` is set to the running version only when the panel is closed with its button (`welcome:close`): hidden with the panel open, the overlay shows it again at the next show, on the same step, and at the next start, from its first step. When there is nothing to show it is set at startup. Never lowered by an older version.
- From About, "How it works" (`#about-more`) opens the steps of the introduction again, every feature (`introSteps`, `state.welcomeIntro`: not a setup step), closed as the other dialogs (Esc, a click outside, "Close"), without touching `prefs.lastVersion`.
- In test mode the panel is off unless the test turns it on (`OVERLAY_TEST_WELCOME`, `launch({ welcome: true })`).

## Start at login

The app is meant to run in the background: it can start by itself at login, hidden, with only the tray icon (nothing special for it: the window is always created hidden). 'start at login' in `main.js` and `index.js`; the OS side in `platform.loginItem` (see [platforms.md](platforms.md)).

- Asked once in the welcome panel, in a step of its own (`startAtLogin`): after a new install, and after an update from a version older than 1.1 (`prefs.lastVersion` missing or older, `extras` of 1.1.0 in `RELEASES`), even without other highlights. The same option in the Settings, first in the Behavior section (`#login-item-setting`), to change it later.
- A checkbox (`.login-item-check`, the same markup in both places, `renderLoginItem`), off by default: it shows the real state, read from the system with the initial state (`state.loginItem`) and again whenever the option comes into sight (the step shown, the Settings page opened, the overlay shown again on either: `loginItem:get`), since the user can change it from the system's settings too. Never kept in `prefs.json`.
- Applied at once on click (`loginItem:set`, which answers with the new state), not when the panel is closed.
- Not offered (`state.loginItem` null: the option hidden, the step left out of the panel) where the system does not allow it: Linux outside an AppImage, macOS outside `/Applications`. Run from the sources (`npm start`, `!app.isPackaged`) it is not offered either, but the Settings show the option disabled (`{ development: true }`, `LOGIN_ITEM_DEVELOPMENT` in `main.js`), with a tooltip that says why (`loginItem.development`); still no step in the panel.
- Microsoft Store version: the package's startup task, through the WinRT API, with the same checkbox. Where the app cannot change it (turned off by the user in Windows Settings, or a policy) or cannot read it (`{ manual: true }`), a text and a button opening Windows Settings → Apps → Startup (`loginItem:openSettings`) take the checkbox's place; the overlay hides once they are opened (it would cover them), without giving the focus back to the game. Turned on again there, the checkbox comes back when the overlay is shown again.
- A state that cannot be read (an error of the system) leaves the button to the system's settings where there is one, otherwise the option is not offered.
- macOS, when the system asks the user to allow the login item (`approval`): the checkbox stays on, with a text and a button opening System Settings → General → Login Items below it (the overlay hides, as for the Store version).
- In test mode the system's side is a login item in memory (`testLoginItem`, `OVERLAY_TEST_LOGIN_ITEM`, `launch({ loginItem: 'off' | 'on' | 'approval' | 'manual' | 'store' | 'unreadable' | 'development' })`; not offered by default); `overlayTest.loginItem()` gives its state and how many times the system's settings were opened, `overlayTest.setLoginItem(enabled)` changes it as the system's settings would.

## Google login: user agent and Client Hints

- User agent without the `Electron/` and app tokens (`app.userAgentFallback`), otherwise Google refuses the login.
- The site pages and their popups also get the Client Hints of Chrome, which Google checks as well:
  - `Sec-CH-UA*` headers with the "Google Chrome" brand on every https request (Electron sends none; `setupClientHints`);
  - in the http(s) pages, `navigator.userAgentData` with that brand and `window.chrome` with `app`/`csi`/`loadTimes` (`chrome-hints.js`, session preload run in the page's world).

# Diagnostic Log and Privacy

## What the log may contain

Diagnostic log `userData/overlay.log`: only what happens in the app, never the keys pressed nor anything about the browsing:

- no addresses or page titles; of the browsing history, at most its number of entries, never its addresses, titles or lists;
- sites by position in their list, lists by application;
- address settings, and the download folder (`downloadDir`, whose path can have the user's name), as set/empty;
- for the cookie deletion, the tab and the count, never the domain;
- for the context menu of a tab, the command and the tab, never the address (also for Copy address and Open in default browser); for Open in default browser on a link in the context menu of the pages, only that a link was opened.

A change of what the app stores or sends over the network goes in `store/privacy.md` too.

## Errors

Errors and crashes are always logged (`logError`), preceded once per session by the `session` line: start time, version, platform, and the current settings.

Also always logged, since they must never happen: `overlay page: failed to load (<reason>)` (the overlay stays empty), `overlay page: navigation blocked` and `overlay page: new window blocked` (the overlay's window asked to show something else), `overlay page: file refused, not one of the page`, `overlay page: cannot read <file> (<code>)` (a file of the app, by name) and `overlay page: download blocked`, `ipc: <channel> refused, not from the overlay page` (an IPC message not sent by the overlay's page), `site page: webview refused (...)` (a webview not added by the overlay's page or not on an http(s) address), `<site page|popup>: navigation to a local address blocked`, `system browser: address refused, not http(s)`. Without the address.

A page that the system browser could not open is logged as `system browser: ERROR opening a page`, without the system's message, which could contain the address. On Linux the failure may not be reported at all (`xdg-open` is not waited for).

## Detailed log

With the detailed log (`settings.verboseLog`; Settings, Diagnostics section, with buttons to show the file, `log:show`, and to empty it, `log:clear`, after a confirmation), also what happens (`log`):

- startup, shortcut source (hook/globalShortcut), shows and hides with the foreground state and their reason (`hide (log)` after "Show log file", `hide (download shown in folder)` and `hide (download opened)` after the actions on a download), blur, foreground app;
- links opened in the system browser from the context menu of the pages (`context menu: link opened in the system browser`), without the address;
- the user's actions (`ui:` lines, from the page through `logAction`, `log:action`): tabs, commands of the tabs' context menu (`tab menu: <command>, site <n>/<total> of <list>`, or `Browse`), sites and lists added/removed/reordered, sites copied to another list (`site copied: site <n>/<total> of <list> to <list>`, or `copy of site <n>/<total> of <list> cancelled` when its dialog or confirmation is cancelled), Pin, address suggestions chosen (`address suggestion: bookmark opened in <tab>` or `history opened in <tab>`, `… in the add dialog`, `… as the start page`, `switched to site <n>/<total> of <list>`; never the address nor what was typed), the History page (`history: page opened in Browse`, `site added from the history: site <n>/<total> of <list>`; never the page nor the search), links dropped on the overlay's pages (`link dropped: opened in Browse`, `Home, already site <n>/<total> of <list>`, `Home, cancelled`, `not an http(s) address, ignored`; the addition itself as `site added`), predefined lists, settings, shortcut, bookmark import (add dialog opened/confirmed/cancelled, sources found, source or file read with its number of bookmarks) and export;
- the browsers' data folders found without bookmarks to read (`bookmarks: <browser> [(<install>)] data folder found, <reason>`: `no profiles.ini`, `no profile in profiles.ini`, `no profile with places.sqlite`, `no profile with Bookmarks`, `only encrypted bookmarks`), so that a browser missing from the import explains itself; and what could not be read in a folder whose other profiles are listed (`bookmarks: <browser> [(<install>)]: profile group cannot be read`); the browser, its kind of installation and the reason only, never the folder nor the profile names;
- what the Chromium data folders have, so that a missing browser or missing bookmarks can be explained from the log alone (`bookmarks: <browser> [(<install>)]: <note>`): `Local State: <n> profiles[, <n> in folders with other names][, <n> without folder]` (or `no Local State`, `Local State cannot be read (<reason>)`); for each profile, numbered and never named, its bookmark files by the names Chromium gives them, the encrypted ones with their format (`profile 1 of 2: AccountBookmarks, Bookmarks, EncryptedBookmarks2 (v20)`, or `no bookmark files`), a plain file no longer updated (`Bookmarks older than EncryptedBookmarks2`) and a file that cannot be read (`AccountBookmarks cannot be read (invalid JSON)`);
- the known browsers none of whose data folders exist (`bookmarks: no data folder for Brave, Chrome (program found), …`): `program found` when the browser's executable (or its Snap or Flatpak app folder) is there, so its data is elsewhere (`--user-data-dir`, a portable install); and the browsers whose data folder an administrator moved (`bookmarks: <browser> data folder moved by the UserDataDir policy`, only whether it is set, checked once per session);
- a browser's bookmarks that cannot be read (`bookmarks: cannot read <browser>: <reason>`, an error): the error code or `invalid JSON`, never the path nor the error's message, which can have the path or quote the file;
- the permissions (`permission: <name> denied`, with the permission's name only) and the links to other applications (`external link: opened`/`cancelled`/`denied`), never the site nor the link;
- the site popups (`popup opened by a site page`, `popup closed`, `popup denied: too many open`), without the address;
- the downloads (`download: saved without asking`, `saved`, `cancelled in the save dialog`, `denied (overlay hidden)`, `denied (save dialog already open)`, `failed (<state>)`), never the site nor the file's name; errors: `download: ERROR in the save dialog`, `download: ERROR with the download folder (<code>)`, `download: ERROR saving the file (<code>)`;
- the download history: only `downloads: history cleared`, never its number of entries, names, sites or lists; errors (always logged): `downloads: cannot read the file, starting empty: <reason>`, `downloads: ERROR cannot save: <reason>`, `downloads: ERROR cannot delete the file: <reason>` (history turned off), `downloads: ERROR opening a file` (Open file); the reason as for the browsing history;
- the browsing history: `history: <n> entries` at startup, `history: <n> entries dropped (limits)` when the age or size limit drops some, `history: cleared (<n> entries)`, `history: 1 entry deleted` and `history: <n> entries of a site deleted` (History page; never which one); errors (always logged): `history: cannot read the file, starting empty: <reason>`, `history: ERROR cannot save: <reason>`, `history: format <n> newer than <n>, copy kept in history.v<n>.json`; the reason is `invalid JSON` or the error code, never the error's message, which can quote the file or have its path;
- the welcome panel (`welcome: shown (install)` or `(update)`, `welcome: closed` with its button; `ui: welcome panel opened from About`);
- the window zoom and its saved positions (`window: maximize`, `window: restore`, `window: saved position applied`, `window: position saved (<n> saved)`, `window: position removed (<n> saved)`), never the bounds;
- the memory (`memory:` lines, `logMemory`, `log:memory`: total as on the Settings page, processes, open site pages) when a page is first loaded and after pages are closed for inactivity.

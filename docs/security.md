# Security

The overlay is a browser built on Electron. A browser such as Chrome surrounds its engine with protections. Electron leaves them to the app, and an Electron app exposes more than a browser does: a main process with Node.js, an IPC bridge, files and settings on disk.

This page has three parts:

- [Defenses in place](#defenses-in-place): what protects what, with a link to the document that describes how it works.
- [Decisions](#decisions): choices that look like gaps, and why they were made.
- [Known gaps](#known-gaps): open issues.

Read it before changing anything listed here: removing a defense can look like a harmless clean-up.

## Defenses in place

### The overlay page and the IPC bridge

The overlay page (`index.html`) is the only page with the bridge to the main process (`preload.js`), so it must never run anything but the app's own code.

- **It never navigates and opens no windows** (`protectOverlayWindow`). A link or a file dropped on it, a form, or a script changing `location` is blocked. The page itself handles only the http(s) links dropped on its Bookmarks page and on the empty Browse tab (`droppedUrl`, see "Links dropped on the overlay's pages" in features.md), and never by navigating its window. See "Window, shortcut and tray" in [features.md](features.md).
- **It has an address of its own**, `app://overlay/index.html`, not a `file://` one (`overlay-page.js`, 'overlay page' in `main.js`). The protocol serves only the files in a list, and exists only in the page's own session, so a site cannot load the page or its files, not even in a frame. Links of the sites to `app:` are blocked.
- **Its Content-Security-Policy** allows only the app's own scripts, styles and images: no inline scripts, no remote code. See "Processes and IPC" in [architecture.md](architecture.md). A CSP violation fails any UI test.
- **Every IPC channel answers the overlay page only** (`fromOverlay`). A message from any other frame is refused and logged. See [architecture.md](architecture.md).
- **No developer tools in the packages** (`DEV_TOOLS` in `main.js`, also for the site pages and their popups): their console on the overlay page could use the bridge, and a user could be talked into pasting code there. Electron's default menu is removed on Windows and Linux (`platform.init`), with its shortcuts (Ctrl+Shift+I, Ctrl+R, Ctrl+W…); macOS has the App and Edit menus only. See "Window, shortcut and tray" in [features.md](features.md).
- **The menu of the tabs** (`tab:menu`) takes from the page the tab's state and its addresses (the site's, the page's), and only http(s) addresses are copied; its items and labels are chosen by `main.js`.
- **The browsing history** (`history:visit`, `history:title`, `history:description`, `history:icon`): the page sends the addresses, titles, descriptions and favicons, which `main.js` only stores in `history.json` (never opens nor sends them anywhere but to the page): http(s) addresses of at most 4096 characters, titles cut to 500, descriptions cut to 300 (strings only), list keys of the form of `prefs.lists` (`history.js`), at most 3000 entries; a favicon is downloaded by `main.js` (`fetchIcon`: http(s), images only, size limit) or is a `data:image` URL, kept only for a host the history has. It never reaches the log. The page reads it through `history:suggest`, which answers the entries matching a text (at most 18 addresses and titles, a text of at most 2048 characters), for the suggestions of its address fields, and whole through `history:get`, for the History page; it shows the titles, addresses and hosts as text (`textContent`), the favicons as `data:` images, which its CSP allows. See "Browsing history" and "History page" in [features.md](features.md).
- **Addresses opened in the system browser** (`openInSystemBrowser`): http(s) only, checked by `main.js`, because the system would open any other address with whatever application handles it. For the About links (`about:open`) the page sends only a name; for a tab (`tab:menu`) it sends the page's address, which is opened only if the user chooses the command in the native menu; for a link of the site pages and their popups (context menu, Open link in default browser) the address is the one Chromium gives in the `context-menu` event, opened only from the native menu, without the confirmation of the links to other applications.

### Site pages and popups

- **Webviews are plain web pages, whatever their attributes** (`will-attach-webview`): no preload, no Node, context isolated, sandboxed; only http(s) addresses. See "Site popups and new tabs" in [features.md](features.md).
- **No navigation to local files** or to the browser's internal pages (`isLocalUrl`).
- **Permissions** (`permissions.js`): only the harmless ones are allowed. Camera, microphone, location, notifications, clipboard reading, devices and any permission unknown today are denied. A link to another application asks the user first, showing the site, and is denied while the overlay is hidden. See "Permissions and links to other applications" in [features.md](features.md).
- **The description of the pages** (`DESCRIPTION_SCRIPT` in `index.js`): a short script, run with `executeJavaScript` in the site's page (its main world) after each load, reads its `<meta name="description">` or `og:description`. The page can change what the script sees and returns, so the result is untrusted: only a string is kept, cut to 300 characters by `main.js`, and shown as text. The script only reads: it gives the page nothing and changes nothing in it. Not run in the popups nor in non-http(s) pages.
- **Popups:** the title shows the origin of the page, not its title, so a page cannot pass itself off as another site. At most 5 are open at a time. Popups opened by a popup get the same rules.
- **Downloads:** as in the browsers, the user chooses in the Settings which downloads ask where to save (the system's save dialog, titled with the site): every file, only programs and scripts (the default), or none; the others are saved in the download folder, never replacing a file. Nothing is downloaded while the overlay is hidden, where no click of the user can have asked for it. Known gap: with "never", a site can save any file, programs included, in the download folder without the user seeing a dialog; it is not opened, and the Downloads button shows it. Once downloaded, programs and scripts (`isRunnableFile`) are never opened from the downloads panel or page, only shown in their folder: `main.js` refuses `downloads:open` for them whatever the page asks. The page never gets the downloads' paths, only their ids: `downloads:show` and `downloads:open` act only on a completed download that `main.js` itself recorded. The download folder (`settings.downloadDir`) is set only from the system's folder dialog (`downloads:chooseDir`): `settings:set` from the page can only reset it, and is where the save dialog opens and the files not asked about go: a page cannot choose it. See "Downloads" and "Download manager" in [features.md](features.md).

### Requests made by the app

The app's own requests, for the title of a site being added and for the update check, use a session in memory, without the cookies of the site pages (`ownFetch`). `fetchTitle` and `fetchIcon` accept http(s) addresses only, and stop reading at a size limit. See "Site tabs" and "Update checks" in [features.md](features.md).

### Packages

- **Electron fuses:** the executable cannot be used as a Node interpreter, and ignores `NODE_OPTIONS` and `--inspect`. `file://` pages get no extra privileges. Cookies are encrypted on disk. `npm run check:fuses` checks them in the release workflow. See "Electron fuses" in [build.md](build.md).
- **Checksums of the packages:** each GitHub release has a `SHA256SUMS.txt`. It reveals corrupted downloads and altered copies from other sites, but it is not a signature: whoever can change the release can change it too. See "Checksums" in [build.md](build.md).
- **Install scripts:** `allowScripts` in `package.json` lets only known packages run install scripts.
- **Build tools:** vulnerable versions with no fix in the major version accepted by the tool are forced with `overrides`. See "Overridden dependencies" in [build.md](build.md).

### Privacy

- The diagnostic log never records the browsing: no addresses, titles or domains. See [diagnostics.md](diagnostics.md).
- What the app stores and sends is listed in `store/privacy.md`.

## Decisions

- **The site pages stay in the default session**, and the overlay page has one of its own, in memory. Moving the sites to a dedicated partition instead would log every user out: cookies can be copied, but localStorage and IndexedDB cannot. The app's own requests have a session of their own too (`ownFetch`).
- **Favicons are downloaded with the site's cookies** (`fetchIcon`). The page is already open, so the site learns nothing new. Without the cookies, the favicons of sites behind a bot check or a login would not load.
- **Cookie encryption is one-way.** Once a package has encrypted the cookies, an executable without the fuse can no longer read them. That includes 1.0.0 and `npm start`. For this reason `npm start` uses its own data folder, `overlay-browser-dev`.
- **The asar integrity fuses are not on yet.** `onlyLoadAppFromAsar` and `enableEmbeddedAsarIntegrityValidation` protect only a signed executable: whoever can change the asar can also change an unsigned executable. They come with code signing (#40; on macOS they also need #41).
- **The site pages present themselves as Chrome** (`chrome-hints.js`, user agent without `Electron/`). Without it, Google refuses "Continue with Google" in an embedded browser. Its code runs in every page, so it must stay minimal. See "Google login" in [features.md](features.md); its declaration is #12.

## Known gaps

| Gap | Issue |
| --- | --- |
| No Safe Browsing: known malware, phishing and scam sites open without warning | #5 (HaGeZi TIF), #4 (full ad, tracker and malware blocker) |
| No automatic updates: a user who ignores the notice keeps an old Chromium | #7 |
| Windows packages not signed; asar integrity fuses off | #40 |
| macOS app not signed with a Developer ID nor notarized | #41 |
| GitHub Actions pinned by tag; native modules (`uiohook-napi`, `koffi`) with version ranges | #8 |
| Dependencies and Electron checked by hand | #9 |
| Moderate vulnerabilities in the build tools; `tar` override to remove | #10 |
| Chrome presentation and anti-cheat risk not declared | #12 |

Some of these defenses depend on the OS: a link or file dropped on a window, for example. The tests cannot simulate those cases, so they are checked by hand. See "Manual checks" in [test/README.md](../test/README.md).

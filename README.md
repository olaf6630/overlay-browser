<p align="center"><img src="docs/logo.png" alt="Overlay Browser logo" width="160"></p>

# Overlay Browser

A browser made for gaming: it stays on top of the game, shows and hides with a keyboard shortcut (**Win+F10** by default, **Super+F10** on Linux, **Cmd+Shift+Space** on macOS) and remembers the bookmarks of each game.

Keep wikis, calculators, maps and databases within reach while you play, without leaving the game: when you hide Overlay Browser the keyboard goes back to the game, and the pages stay where you left them.

## Installation

Download the file for your system from the [**Releases**](https://github.com/siculo/overlay-browser/releases) page (the latest one is at the top). To check that a download is intact, compare its SHA-256 checksum with the one in the release's `SHA256SUMS.txt`: the release notes say how.

### Windows

There are three versions, pick one:

- **[Microsoft Store](https://apps.microsoft.com/detail/9P2HSMRSMN7Q)**: installed and updated by the Store, with no security warning on first launch.
- **`Overlay Browser-Setup-x.y.z.exe`**: installs it on your PC. No administrator rights are needed, and a Start menu shortcut is created.
- **`Overlay Browser-Portable-x.y.z.exe`**: installs nothing, just run it. It starts up a bit more slowly.

The Store version and the other two keep their bookmarks and settings in different places (see [Preferences and uninstalling](#preferences-and-uninstalling)).

The two executables from the Releases page are not digitally signed (signing costs money and this is a project among friends), so on first launch Windows shows a blue SmartScreen warning, *"Windows protected your PC"*. Click **More info**, then **Run anyway**. This only happens the first time. If your antivirus flags the file, it is almost certainly a false positive caused by the missing signature.

### Linux

Download **`Overlay Browser-x.y.z-x86_64.AppImage`**, make it executable (`chmod +x`, or *Properties → Permissions*) and run it. Some distributions need the `libfuse2` package to run AppImages.

- An **X11** session is required. Under Wayland the app runs through XWayland, but the keyboard shortcut is not seen while a native Wayland window is active.
- The window's translucency requires a compositing window manager (Cinnamon, KDE, GNOME, and Xfce with compositing enabled): without one the window stays opaque.
- The notification area icon uses AppIndicator: on GNOME the *AppIndicator and KStatusNotifierItem Support* extension is needed. In some environments clicking the icon opens the menu instead of showing the window: use the *Show/Hide* item.

### macOS

Download **`Overlay Browser-x.y.z-arm64.dmg`** (Apple Silicon) or **`-x64.dmg`** (Intel), open it and drag the app into *Applications*. The app is not signed by an Apple developer, so on first launch macOS refuses to open it: go to *System Settings → Privacy & Security* and click **Open Anyway** (or run `xattr -dr com.apple.quarantine "/Applications/Overlay Browser.app"` in the Terminal).

- macOS asks to let the app access the *Keychain*: allow it. The app keeps there the key that encrypts the cookies of the sites, so that your logins are not saved in clear on the disk.
- The app has no Dock icon: it lives in the **menu bar**, at the top right. Clicking the icon opens its menu.
- The window also appears over fullscreen apps and games, without taking the active application's place: when it hides, the keyboard goes back to the game.
- If you choose a function key as the shortcut, remember that by default F1–F12 control brightness, volume and so on: press them together with **fn**, or enable *System Settings → Keyboard → Use F1, F2, etc. keys as standard function keys*.

## Getting started

- On startup the window stays hidden: the app waits in the notification area (the menu bar on macOS). Press the keyboard shortcut to show Overlay Browser and press it again to hide it. It can also hide by itself when you click another window, for example when you go back to the game: turn on *Hide Overlay Browser when it loses focus* in the Settings or in the icon menu.
- The app **does not appear in the taskbar** or in Alt+Tab. On Windows its icon is in the notification area, next to the clock: if you can't see it, click the **^** arrow and drag the icon onto the taskbar to keep it always visible.
  - **Click** the icon: shows or hides Overlay Browser.
  - **Right-click**: menu with *Show/Hide*, *Bookmarks*, *Settings*, *Hide Overlay Browser when it loses focus* and *Quit*.
- To **close** the app use *Quit* from the icon menu (or Alt+F4 while Overlay Browser is in the foreground).
- **Move** the window by dragging the top bar (the empty space next to the tabs) and **resize** it from the edges. Position and size are remembered.

> **Careful in game:** while you play the keyboard shortcut also reaches the game, not just Overlay Browser. Pick one that isn't bound to any command in the game, otherwise showing Overlay Browser will also trigger that command.

> **Exclusive fullscreen:** some games in "exclusive" fullscreen cover any window. In that case set the game to *borderless windowed* mode.

## Bookmarks and lists

Each game (more generally, each application) has its **own list of bookmarks**, each one in its own tab. When you show Overlay Browser over a game, you get that game's tabs; over another game, its own. The **General** list is used when no application is detected, for example over the desktop.

- A game's list is created when you add its first bookmark, and is named after the game.
- Overlay Browser always reopens the list on the last tab you used, with the page where you left it.
- To use another list regardless of the game, click **Use** next to it on the **Bookmarks** page: it stays in use with any application until you choose **Back to …**.

### Tabs

The top bar has the fixed tabs **Bookmarks** and **Browse**, then one tab per bookmark of the list and the **+** button to add a bookmark, and on the right **History** and **Settings**. If the tabs don't fit, use the ◀ ▶ arrows or the mouse wheel over the bar. Tabs can be reordered by dragging them.

- A tab takes its name and icon from its bookmark's page.
- Each tab keeps its page: when you switch to another tab and come back, you'll find the page exactly where you left it.
- Right-click a tab to reload it, open it in your default browser (with that browser's own logins), copy its bookmark's address, free its memory, or remove its bookmark from the list. With the keyboard: Tab to reach the tabs, the arrows to move between them, Enter to open one, Shift+F10 or the Menu key for its menu. The **Browse** tab has a menu too, to reload its page, open it in your default browser or copy its address.
- The memory of the pages you are not looking at is freed after a while (30 minutes by default, from 5 to 60 in the Settings): opening the tab again reloads the last address visited.

### Managing the lists

**Add a bookmark** with the **+** button, typing its address (`example.com` is enough), or from the field at the bottom of the list on the **Bookmarks** page.

The **Bookmarks** page shows the list in use first, then the other ones (click a list to expand it). For each bookmark you can:

- click its name to open it;
- **Edit** its address (Enter to save, Esc to cancel);
- **Remove** it from the list;
- drag it to change its position.

**Remove list** removes a list together with its bookmarks.

### Browsing

- In the address bar type an address or any text to search for it. In a bookmark's tab, an address of the same site opens in the tab, while another site opens in the **Browse** tab.
- The **Browse** tab opens any address or search without adding it to a list. The search engine (Google, Bing, DuckDuckGo, Brave Search, Ecosia, Startpage, or a custom search address with `%s` in place of the searched text) and a start page can be chosen in the Settings.
- The star (**Add to bookmarks**) turns the open page, with its history, into a new bookmark of the list, in its own tab. If the page is already one of the list's bookmarks, its tab is highlighted.
- Links that a page opens in a new tab open in the list's tab of the same site; if the list has no tab for that site, Overlay Browser asks whether to add it. Right-click a link for **Open in new tab**, or **Open in default browser** to open it in your usual browser (with its own logins).
- Sign-in windows, such as "Sign in with Google", open in a window over Overlay Browser.
- The **…** menu, next to the address, has the page zoom (**−**, **+**, click the percentage to return to 100%; also **Ctrl++**, **Ctrl+-** and **Ctrl+0**, with **⌘** on macOS) and **Delete cookies** for the site, to sign out or start over on it.

### History

The **History** tab shows the pages you visited in the tabs, grouped by site, the most recent first: click a site to see its pages, click a page to open it in the **Browse** tab. Type in the search box to find a page by its title, address, site or description. **Only …** shows only the pages visited from the list in use. Each page can be added to the list's bookmarks or deleted from the history; the **×** of a site deletes all its pages.

### Downloads

When a site downloads a file, Overlay Browser asks where to save it, or saves it in the download folder: by default it asks only for programs and scripts, and in the Settings you can choose to be asked for every file or never. Then the **Downloads** button appears in the tab bar, with the progress of the downloads in progress around its icon: click it for the downloads of the session, to cancel them, show them in their folder or open them (programs and scripts are only shown in their folder). **Show all downloads**, or **Ctrl+J** (**Cmd+Shift+J** on macOS), opens the download history, by day, with a search and a filter by list.

### Import and export

The *Import and export* section at the end of the **Bookmarks** page imports and exports bookmarks:

- **Import bookmarks…** adds bookmarks to a list from a browser's bookmarks (Chrome, Edge, Brave, Opera, Vivaldi, Chromium, Firefox, LibreWolf and other similar browsers; Firefox can stay open) or from an HTML bookmark file exported by any browser. Choose bookmarks and folders with the checkboxes, or find them with the search; bookmarks already in the list are skipped. The *From browsers* tab of the **+** dialog does the same for the list in use. On macOS bookmarks can only be imported from a file: export them from the browser first.
- **Export bookmarks…** saves the bookmarks to an HTML bookmark file, with one folder per list, that any browser can import.

## Settings

Open the **Settings** tab (or *Settings* from the icon menu).

- **Keyboard**: click **Change** and press the shortcut you prefer, for example `Ctrl+Shift+O` (Esc to cancel). Keys F1–F24 are allowed on their own, or any key together with Ctrl, Alt, Shift or Win (Super on Linux, Cmd on macOS). If the shortcut is already used by another application a message appears and the previous one is kept. *Reset to default* goes back to the default shortcut.
- **Behavior**: hide Overlay Browser when it loses focus; check for new versions; start page and search engine of the Browse tab.
- **Appearance**: accent color; fixed tabs with icon and name, or icon only; **window opacity** (from 30% to 100%, i.e. opaque), to glimpse the game behind the window.
- **Language**: the app uses the system language if it is available (English, French, German, Italian, Portuguese, Russian, Spanish), otherwise English; you can choose another one here.
- **Memory**: after how long the memory of unused pages is freed, and the memory used by Overlay Browser and by each page, with buttons to free it.
- **History**: how long the pages you visit in the tabs are kept on your computer (7, 30, 90 or 365 days; 90 by default), and *Clear history*. The pages are shown in the **History** tab.
- **Downloads**: which files ask where to save (every file, only programs and scripts, or none); the folder where downloads are saved (the system's Downloads folder by default); keep the download history (on by default), show it, clear it.
- **Diagnostics**: the detailed log, useful to report a problem. The log never contains the addresses or anything about your browsing.

Changes apply immediately.

### New versions

The app checks GitHub for a newer version at startup and then every 6 hours. When there is one, a strip below the address bar tells you, with a button that opens its download page. It can be turned off in the Settings (*Behavior*). The Microsoft Store version is updated by the Store instead.

## Preferences and uninstalling

Lists, bookmarks, settings and window position are saved in:

```
%APPDATA%\overlay-browser\prefs.json                       (Windows)
~/.config/overlay-browser/prefs.json                       (Linux)
~/Library/Application Support/overlay-browser/prefs.json   (macOS)
```

The same folder holds the browsing history, `history.json`, the download history, `downloads.json`, the log, `overlay.log`, and the browsing data (cookies, cache). To start from scratch, close the app and delete the folder.

The version installed from the **Microsoft Store** keeps its data in its own package folder instead, where Windows redirects `%APPDATA%`:

```
%LOCALAPPDATA%\Packages\FabrizioDiGiuseppe.overlaybrowser_<id>\LocalCache\Roaming\overlay-browser\
```

So the Store version and the installer/portable version do not share bookmarks and settings: when switching from one to the other you start from scratch (or copy `prefs.json` by hand, with the app closed).

To **uninstall**:

- installed version: *Windows Settings → Apps → Installed apps → Overlay Browser → Uninstall*; delete the `%APPDATA%\overlay-browser` folder too if you also want to remove the preferences;
- Store version: uninstall it like any other app, its data is removed with it;
- portable version: delete the `.exe` file;
- Linux: delete the `.AppImage` file;
- macOS: drag the app from *Applications* to the Trash.

---

## Development

Requires [Node.js](https://nodejs.org/).

```sh
npm install          # install dependencies
npm start            # run the app in development
npm test             # unit tests and UI tests (see test/README.md)
npm run dist         # build the packages for the current system in dist/
npm run dist:win     # Windows: installer and portable version (dist:installer, dist:portable)
npm run dist:store   # Windows: AppX package for the Microsoft Store
npm run dist:linux   # Linux: AppImage (must be built on Linux)
npm run dist:mac     # macOS: DMG for Apple Silicon and Intel (must be built on macOS)
```

Everything that depends on the operating system lives in `platform/`, one module per system (`win32.js`, `linux.js`, `darwin.js`, and `generic.js` with Electron alone, used for the other systems). Each module declares in `features` which functions it supports; the interface is described in `platform/index.js`. A description of the whole code, for developers and AI agents, is in [`docs/`](docs/) (architecture, features, platforms, diagnostic log, build, security); the development guidelines and the branch rules are in [`AGENTS.md`](AGENTS.md).

Interface texts live in `locales/`, one JSON file per language (the file name is the language code, e.g. `it.json`). To add a language, copy `en.json` and translate its values: the app picks it up automatically. Missing keys fall back to English.

The Microsoft Store listing (texts, screenshots, privacy policy) and how to submit a version are in [`store/`](store/README.md).

Run from the sources, the app keeps its data (lists, settings, logins) in its own folder, `overlay-browser-dev` next to the packaged app's one: created the first time with a copy of the packaged app's lists and settings, then independent. Logins are not copied: the packages encrypt the cookies, which `npm start` cannot read. The two can run at the same time: give the development one another shortcut in its Settings, or both open and close together.

In IntelliJ, the *Electron (npm start)* and *Electron (debug main)* run configurations are available in the `.run/` folder.

## License

[Apache License 2.0](LICENSE).

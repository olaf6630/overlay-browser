# Overlay Browser privacy policy

*Effective date: December 17, 2026*

Overlay Browser is a web browser that stays on top of games. It is free,
open-source software made by an individual developer, Fabrizio Di Giuseppe.
This policy applies to all versions of the app: the one from the Microsoft
Store and those downloaded from GitHub.

**In short: the app collects nothing about you and sends nothing to its
developer.** It has no account, no analytics, no telemetry and no ads.
What it saves stays on your computer.

## What the app keeps on your computer

- **Your lists and settings**: the sites you add, the lists they belong to,
  the window's position, the window positions you save, your settings and
  the version of the app they were last used with (to tell you what is new
  after an update), in a `prefs.json` file in the
  app's data folder. A list is linked to the application it belongs to by the
  name of that application's executable or, when it cannot be known, by the
  title of its window.
- **Your browsing history**: the addresses, titles and descriptions of the
  pages you visit in the app's tabs, the icon of their sites, when you last
  visited them, how many times, and the lists you visited them from, in a
  `history.json` file in the same folder, to find them again (*History*
  tab). Visits older than the number of days you choose in the settings (90
  by default) are deleted; you can delete a page or all the pages of a site
  from the *History* tab, and clear the whole history from the settings
  (*Clear history*). It never leaves your computer.
- **Browsing data**: cookies, cache and the data that websites store, like
  in any browser, in the same folder. The cookies are encrypted with your
  operating system's keys, as Chrome does. You can delete the cookies of a
  site from the app (*Delete cookies*).
- **Downloaded files**: where you choose, or in the download folder of the
  settings for the files you chose not to be asked about. While
  a file downloads it is kept in the same folder, and deleted if the
  download does not complete.
- **Your download history**: the name, folder, size and date of the files
  you download, the site they come from (its name only, not the address of
  the file) and the list you downloaded them from, in a `downloads.json`
  file in the same folder, to find them again. Downloads older than 90 days
  are deleted. You can remove a download from the history, clear the whole
  history, or turn it off in the settings (*Keep the download history*):
  then nothing is saved. Removing a download from the history never deletes
  the file. It never leaves your computer.
- **A diagnostic log** (`overlay.log`) of what happens in the app, used to
  investigate problems. It never contains the addresses or titles of the
  pages you visit, the files you download, nor the keys you press. It stays on your computer: it
  reaches the developer only if you choose to attach it to a problem report.

- **Start at login**, only if you turn it on (when the app is first
  started, or in the settings): an entry in your system's list of the
  programs started at login (Windows: the `Run` key of your user in the
  registry, or Windows Settings for the Microsoft Store version; macOS: the
  login items; Linux: a file in `~/.config/autostart`). Turning the option
  off removes it.

Uninstalling the Microsoft Store version removes all of it. For the other
versions, delete the app's data folder (see the
[README](https://github.com/siculo/overlay-browser#preferences-and-uninstalling)).

## What the app reads on your computer

- **The application in the foreground** when you open the overlay (its
  executable's name, its window's title), to show that application's list of
  sites. It is used on your computer only.
- **The keyboard**, to recognize the key combination that shows and hides the
  overlay while a game has the focus. Only that combination is acted on:
  other keys are neither recorded nor saved nor sent anywhere.
- **Your browsers' bookmarks**, only when you choose to import them, and
  only the bookmarks you select are added to your lists.

## What the app sends over the internet

- **The websites you open**, like any browser. What those websites collect is
  governed by their own privacy policies.
- **Your searches**, to the search engine you chose in the settings.
- **Page titles and site icons**: the app downloads a site's page title
  from that site when you add it, without your cookies for that site (the
  site does not see it as a visit of your account), and its icon when its
  page loads, like the page itself.
- **Update check** (not in the Microsoft Store version, which the Store
  updates): the versions downloaded from GitHub ask GitHub's public
  interface for newer versions at startup and every 6 hours. The request
  is sent without cookies, even if you signed in to GitHub in the app, and
  contains no information about you beyond what any internet connection
  shows (such as your IP address, under
  [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)).
  It can be turned off in the settings.

Links to the project's pages (in the *About* window), and the pages you choose
to open there, open in your default browser, which follows its own privacy
policy.

## Children

The app does not knowingly collect information from anyone, children
included, because it collects none.

## Changes

Changes to this policy are published at this address, with a new effective
date. Its history is in the
[project's repository](https://github.com/siculo/overlay-browser/commits/main/store/privacy.md).

## Contact

Questions about this policy:
[open an issue](https://github.com/siculo/overlay-browser/issues) on the
project's page.

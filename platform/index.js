// Operating system abstraction.
//
// Everything that depends on the operating system lives in one module per
// platform; main.js only talks to the interface below. Each module may
// support only part of the features: what it supports is declared in
// `features`, and the app (main process and page) adapts to it.
//
// Interface of a platform module:
//
//   id                 short name, written to the log
//   features           what the module supports:
//     keyboardHook       the low-level keyboard hook (uiohook-napi) works,
//                        so the shortcut is seen even inside games that
//                        read the keyboard exclusively
//     focusRestore       focus is taken from the game when showing and
//                        given back to it when hiding
//     edgeSnap           the overlay adapts edge snapping / maximizing
//                        to the whole screen over fullscreen games
//     appDetect          foregroundApp() can tell which application
//                        (e.g. which game) the overlay was opened over
//   opacity            how the window's translucency is obtained:
//                        'native'  BrowserWindow `opacity` option
//                        'css'     transparent window + CSS opacity on the page
//                        'none'    not available
//   windowOptions      extra BrowserWindow options for the overlay window
//   topLevel           always-on-top level of the overlay and its popups:
//                      [level, relativeLevel] for win.setAlwaysOnTop
//   defaultShortcut    accelerator used when the user has not chosen one
//   configureApp(app)  called at load time, before the app is ready
//                      (command line switches and the like)
//   init(win)          called once the window has been created
//   trayImage(small, large)
//                      image of the notification area icon, from the app's
//                      16 px (simplified drawing) and 32 px icons
//   beforeShow(win)    called before the window is shown
//   afterShow(win)     called after win.show(), to bring it to the foreground
//   beforeHide(win)    called before the window is hidden
//   foregroundApp()    application whose window had focus when the overlay
//                      was last shown (read by beforeShow), or null:
//                        { pid, exe, path, name, title, steamAppId }
//                      exe/path: executable (for Windows games run with
//                      Wine/Proton, the game's .exe, not Wine's; for
//                      apps run by Java, the app's key from hosted.js,
//                      e.g. 'minecraft', with its path java's); name:
//                      application name (e.g. "IntelliJ IDEA"), used to name
//                      its site list; title: window title (which for many
//                      apps is the document's or project's name);
//                      steamAppId: Steam AppID, when known.
//                      Each field may be null.
//   ownsForeground(win) true if a window of the overlay is the foreground
//                      window now, false if another one is, null if
//                      unknown: lets main.js ignore a blur that is only a
//                      keyboard focus change (see hideOnBlur)
//   memoryUsage(metrics) memory used by each process of the app, from
//                      app.getAppMetrics(): { kind, bytes } where bytes is a
//                      Map pid -> bytes and kind tells what was measured:
//                        'private'     memory private to each process (Windows)
//                        'pss'         proportional set size: shared memory
//                                      split among the processes sharing it,
//                                      so the sum is the real total (Linux)
//                        'footprint'   physical footprint, as shown by
//                                      Activity Monitor (macOS)
//                        'workingSet'  physical memory in use, shared memory
//                                      included: the sum overestimates
//   bookmarkStores()   where the installed browsers keep their data, for the
//                      bookmark import (see bookmarks.js): a list of
//                      { browser, engine, dir, install?, programs? },
//                      where engine is
//                        'chromium'  user data folder: Local State plus
//                                    one folder per profile, each with its
//                                    Bookmarks file (older Opera versions:
//                                    the Bookmarks file in the folder itself)
//                        'firefox'   folder with profiles.ini, each
//                                    profile with its places.sqlite
//                      Folders that do not exist are skipped by the caller.
//                      A part of dir can have a "*" (folders named after
//                      a Microsoft Store publisher). install names an
//                      installation other than the usual one ('Microsoft
//                      Store', 'Snap', 'Flatpak'), for the diagnostic log.
//                      programs: where the browser's executable (or its
//                      Snap or Flatpak app folder) is when installed, for
//                      the log when no data folder of the browser exists.
//                      Empty where the browsers cannot be read (macOS):
//                      bookmarks are then imported from a file only.
//   browserPolicies()  the browsers whose data folder is moved by the
//                      UserDataDir policy, for the diagnostic log (only
//                      whether it is set); empty where not checked.
//   loginItem()        starting the app at login, called once at startup:
//                      null where it is not offered (run from the sources,
//                      Linux outside an AppImage, macOS outside
//                      /Applications), otherwise
//     get()              the state, always read from the system (the user
//                        can change it there too), never kept in prefs.json:
//                        { enabled, approval } where approval (macOS) means
//                        on but waiting to be allowed in the system's
//                        settings; or { manual: true } where the app can
//                        neither read nor change it, only open the
//                        system's settings (Microsoft Store version)
//     set(enabled)       turns it on or off (absent with manual)
//     update()           at startup: if on, points it again at the
//                        executable, which may have moved (portable file,
//                        AppImage with the version in its name)
//     openSettings()     opens the system's settings of the apps started at
//                        login (only with manual or approval)
//
// generic.js implements the interface with Electron alone: the other
// modules start from it and override what they do natively.

function load() {
  switch (process.platform) {
    case 'win32': return require('./win32');
    case 'linux': return require('./linux');
    case 'darwin': return require('./darwin');
    default: return require('./generic');
  }
}

module.exports = load();

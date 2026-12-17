// Platform implemented with Electron alone: used where there is no
// dedicated module, and as the base the other modules extend.
// See index.js for the interface.

const { Menu, nativeImage } = require('electron');

module.exports = {
  id: 'generic',
  features: {
    keyboardHook: false,
    focusRestore: false,
    edgeSnap: false,
    appDetect: false,
  },
  opacity: 'none',
  windowOptions: {},
  topLevel: ['screen-saver', 0],
  // A bare F10 is too easy to press by mistake, and often bound in games.
  defaultShortcut: 'Super+F10',
  configureApp() {},
  // No application menu: the window has no frame, so Electron's default
  // menu is never shown, but its shortcuts would work (Ctrl+W closes the
  // overlay and the app, Ctrl+R reloads its page, Ctrl+Shift+I opens the
  // developer tools...), easy to press by mistake while playing. Text
  // fields keep their shortcuts (copy, paste, undo...) without a menu.
  init() {
    Menu.setApplicationMenu(null);
  },
  // The 16 px icon (simplified drawing) at normal density, the 32 px one at
  // high density: the system picks the representation for its scale.
  trayImage(small, large) {
    const tray = nativeImage.createEmpty();
    tray.addRepresentation({ scaleFactor: 1, buffer: small.toPNG() });
    tray.addRepresentation({ scaleFactor: 2, buffer: large.toPNG() });
    return tray;
  },
  beforeShow() {},
  afterShow(win) { win.focus(); },
  beforeHide() {},
  foregroundApp() { return null; },
  ownsForeground() { return null; },
  bookmarkStores() { return []; },
  browserPolicies() { return []; },
  // Starting at login is not offered.
  loginItem() { return null; },
  // Electron's values are in kilobytes.
  memoryUsage(metrics) {
    return { kind: 'workingSet', bytes: new Map(metrics.map((m) => [m.pid, m.memory.workingSetSize * 1024])) };
  },
};

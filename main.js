const { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, protocol, screen, session, shell, Tray, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const platform = require('./platform');
const { STARTUP_TASK_STATE, startupTaskLoginItem } = require('./platform/login-item');
const bookmarks = require('./bookmarks');
const { OPACITY_RANGE, UNLOAD_RANGE, HISTORY_DAYS, isValidSetting, loadSettings } = require('./settings');
const history = require('./history');
const { searchHistory } = require('./suggest');
const { newestRelease } = require('./versions');
const { welcomeContent, introSteps, isNewerVersion } = require('./welcome');
const { parseAccelerator, acceleratorLabel } = require('./accelerator');
const { contextMenuItems, tabMenuItems } = require('./context-menu');
const { isLocalUrl, popupTitle } = require('./urls');
const { userDataDir, seedDevData } = require('./data-dir');
const { permissionDecision, permissionGranted, linkScheme, requestingHost } = require('./permissions');
const downloadsLib = require('./downloads');
const { shownFileName, isRunnableFile } = downloadsLib;
const { PAGE_SCHEME, PAGE_URL, pageFile } = require('./overlay-page');
const { matchLanguage } = require('./languages');
const windowZoom = require('./window-zoom');
const crypto = require('crypto');

platform.configureApp(app);

// Low-level keyboard hook (see below), only where the platform supports it.
// Loaded here rather than with a plain require so that a missing native
// library disables the hook instead of preventing the app from starting.
const uiohook = (() => {
  if (!platform.features.keyboardHook) return null;
  try {
    return require('uiohook-napi');
  } catch (err) {
    console.error('Keyboard hook not available:', err);
    return null;
  }
})();

const DEFAULT_SHORTCUT = platform.defaultShortcut;
const DEFAULT_SIZE = { width: 1000, height: 700 };
const MIN_SIZE = { width: 480, height: 320 };

// Window options for the translucency, depending on how the platform obtains it.
function opacityOptions() {
  switch (platform.opacity) {
    case 'native': return { opacity: prefs.settings.opacity };
    // The page applies the opacity itself (see 'state:load').
    case 'css': return { transparent: true, backgroundColor: '#00000000' };
    default: return {};
  }
}

// Applies a new opacity: natively here, or in the page, which has already
// done it while the user moved the slider.
function applyOpacity() {
  if (platform.opacity === 'native') win.setOpacity(prefs.settings.opacity);
}

// ---------- preferences ----------

// Automated UI tests (test/e2e): the data folder given by the test, so
// that the user's preferences, sessions and log are never touched; no
// keyboard hook nor update checks, and the application the overlay is
// opened over is set by the test (see global.overlayTest at the end).
const TEST_DIR = process.env.OVERLAY_TEST_DIR || null;

// In the tests a fake camera and microphone (no permission granted by
// them): a request from a site reaches the permission handler on any
// machine, also without such devices (the CI's).
if (TEST_DIR) app.commandLine.appendSwitch('use-fake-device-for-media-stream');

// Developer tools only with `npm start`, for the overlay page, the site
// pages and their popups: in the packages their console could use the
// bridge to the main process (window.overlay), and a user could be talked
// into pasting code there. Off in the tests too, which check it.
const DEV_TOOLS = !app.isPackaged && !TEST_DIR;

// With `npm start`, F12 opens or closes the developer tools of the page that
// has the keyboard (overlay page, site page, popup), in a window of their
// own: the overlay's is small and has no frame. There is no application
// menu, hence no other shortcut (see 'init' in platform/generic.js). The
// developer tools' own page is left alone: F12 there closes them already.
if (DEV_TOOLS) {
  app.on('web-contents-created', (_e, contents) => {
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.key !== 'F12' ||
        input.control || input.shift || input.alt || input.meta) return;
      if (webContents.getAllWebContents().some((w) => w.devToolsWebContents === contents)) return;
      event.preventDefault();
      if (contents.isDevToolsOpened()) contents.closeDevTools();
      else contents.openDevTools({ mode: 'detach' });
    });
  });
}

// Fixed data folder: without this line the packaged app would use the
// productName ("Overlay Browser") and would not find the existing
// preferences. Run from the sources, a folder of its own, started from the
// packaged app's preferences (see data-dir.js).
{
  const appData = app.getPath('appData');
  const dir = userDataDir({ appData, packaged: app.isPackaged, testDir: TEST_DIR });
  if (!app.isPackaged && !TEST_DIR) {
    try {
      seedDevData(dir, userDataDir({ appData, packaged: true }));
    } catch (err) {
      console.error('Cannot prepare the development data folder:', err);
    }
  }
  app.setPath('userData', dir);
  // The tests never save into the user's Downloads folder.
  if (TEST_DIR) app.setPath('downloads', path.join(TEST_DIR, 'downloads'));
}

// Same user agent as Chrome: without the app and Electron versions that
// Electron adds, some sites (Google sign-in above all) refuse the login as an
// "embedded browser".
app.userAgentFallback = app.userAgentFallback.split(' ')
  .filter((token) => !token.startsWith('Electron/') && !token.endsWith(`/${app.getVersion()}`))
  .join(' ');

const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
let prefs;

// Format of prefs.json, saved in it as `version`. To be raised when the
// file changes in a way older versions of the app cannot read, the old
// format then being converted here when loading. Files without it were
// written before it existed (up to 1.0.0-beta.10): format 1.
const PREFS_VERSION = 1;

function loadPrefs() {
  let loaded = {};
  try {
    loaded = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) || {};
  } catch {
    // Missing or corrupted file: start over from the defaults.
  }
  const version = Number.isInteger(loaded.version) ? loaded.version : 1;
  if (version > PREFS_VERSION) keepNewerPrefs(version);
  return {
    version: PREFS_VERSION,
    lists: loadLists(loaded),
    pinnedList: typeof loaded.pinnedList === 'string' ? loaded.pinnedList : null,
    // Executables whose predefined list was already loaded automatically
    // (see index.js): it is not loaded again if the list is removed.
    presetsApplied: Array.isArray(loaded.presetsApplied) ? loaded.presetsApplied.filter((x) => typeof x === 'string') : [],
    window: loaded.window ?? null,
    // Window positions saved from the zoom button's menu (window-zoom.js).
    windowPositions: windowZoom.loadPositions(loaded.windowPositions, MIN_SIZE),
    shortcut: typeof loaded.shortcut === 'string' && loaded.shortcut ? loaded.shortcut : DEFAULT_SHORTCUT,
    settings: loadSettings(loaded.settings),
    // Newer version whose notice the user closed: not shown again for it.
    updateDismissed: typeof loaded.updateDismissed === 'string' ? loaded.updateDismissed : null,
    // Version these preferences were last used with, once the welcome panel
    // was closed (see 'welcome panel'); null in those of 1.0 and older.
    lastVersion: typeof loaded.lastVersion === 'string' ? loaded.lastVersion : null,
    // The introduction of a new install not closed yet: shown again at the
    // next start, also if the preferences were saved meanwhile.
    introPending: loaded.introPending === true,
    // Bookmarks file of the browser source read last (the sources' ids are
    // positions in the list, which changes with the browsers installed).
    bookmarkSource: typeof loaded.bookmarkSource === 'string' ? loaded.bookmarkSource : null,
  };
}

// A file written by a newer version of the app (e.g. after going back to an
// older one): read as far as possible, but saving would lose what this
// version does not know, so a copy of it is kept first (prefs.v<N>.json,
// not overwritten if already there).
function keepNewerPrefs(version) {
  const copy = path.join(path.dirname(prefsFile()), `prefs.v${version}.json`);
  try {
    if (!fs.existsSync(copy)) fs.copyFileSync(prefsFile(), copy);
    logError(`prefs: format ${version} newer than ${PREFS_VERSION}, copy kept in ${path.basename(copy)}`);
  } catch (err) {
    logError(`prefs: ERROR keeping the format ${version} file: ${err?.message || err}`);
  }
}

// Site lists: one per application (see index.js), plus the general list
// (match null), used when no application is detected, which always exists.
// Before lists existed there was a single list (`sites`, `activeTab`): its
// sites go to the general list, except those of the predefined lists (the
// old default sites), which are offered again for their game (kept while
// the predefined lists are disabled, PRESETS_ENABLED).
function loadLists(loaded) {
  let lists = Array.isArray(loaded.lists) ? loaded.lists : [];
  if (!Array.isArray(loaded.lists) && Array.isArray(loaded.sites)) {
    const preset = PRESETS_ENABLED ? presetUrls() : new Set();   // not offered: kept
    const sites = loaded.sites.filter((s) => !preset.has(urlKey(s?.url)));
    const activeTab = sites.some((s) => s.id === loaded.activeTab) ? loaded.activeTab : null;
    lists = [{ id: crypto.randomUUID(), name: null, match: null, sites, activeTab }];
  }
  if (!lists.some((l) => l?.match === null)) {
    lists = [{ id: crypto.randomUUID(), name: null, match: null, sites: [], activeTab: null }, ...lists];
  }
  return lists;
}

function savePrefs() {
  fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
  // Write to a temporary file + rename, so the JSON is never left half-written.
  const tmp = prefsFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2));
  fs.renameSync(tmp, prefsFile());
}

// ---------- browsing history ----------
//
// The pages visited in the site tabs and in the Browse tab, sent by the page
// (see 'history' in index.js; the popups are not recorded), kept in
// userData/history.json (history.js): a file of its own, since it changes
// at every navigation. Saved a little after the last change (and at quit),
// like the prefs through a temporary file. Visits older than
// settings.historyDays are dropped at load and at every save. The log
// never has its addresses, titles or lists: at most how many entries.

const historyPath = () => path.join(app.getPath('userData'), 'history.json');
const HISTORY_SAVE_DELAY = 2000;
let historyEntries = [];
let historyIcons = {};          // host -> favicon (data: URL), see history.js
const historyIconSrcs = new Map();   // host -> address of the favicon last fetched (this session)
let historySaveTimer = null;

const historyLimits = () => ({ now: Date.now(), days: prefs.settings.historyDays });
// The reason of a failure, for the log: never the error's message, which
// can quote the file (an address) or have its path.
const historyError = (err) => (err instanceof SyntaxError ? 'invalid JSON' : err?.code || 'unknown error');

function loadHistoryFile() {
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(historyPath(), 'utf8'));
  } catch (err) {
    if (err?.code !== 'ENOENT') logError(`history: cannot read the file, starting empty: ${historyError(err)}`);
  }
  if (Number.isInteger(data?.version) && data.version > history.HISTORY_VERSION) {
    // Written by a newer version: read as far as possible, a copy is kept.
    const copy = path.join(path.dirname(historyPath()), `history.v${data.version}.json`);
    try {
      if (!fs.existsSync(copy)) fs.copyFileSync(historyPath(), copy);
      logError(`history: format ${data.version} newer than ${history.HISTORY_VERSION}, copy kept in ${path.basename(copy)}`);
    } catch (err) {
      logError(`history: ERROR keeping the format ${data.version} file: ${historyError(err)}`);
    }
  }
  historyEntries = history.loadHistory(data, historyLimits());
  historyIcons = history.loadIcons(data, historyEntries);
  log(`history: ${historyEntries.length} entries`);
}

function saveHistory() {
  clearTimeout(historySaveTimer);
  historySaveTimer = null;
  const before = historyEntries.length;
  historyEntries = history.pruneHistory(historyEntries, historyLimits());
  if (historyEntries.length < before) log(`history: ${before - historyEntries.length} entries dropped (limits)`);
  historyIcons = history.pruneIcons(historyIcons, historyEntries);
  try {
    fs.mkdirSync(path.dirname(historyPath()), { recursive: true });
    const tmp = historyPath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(history.historyFile(historyEntries, historyIcons)));
    fs.renameSync(tmp, historyPath());
    return true;
  } catch (err) {
    logError(`history: ERROR cannot save: ${historyError(err)}`);
    return false;
  }
}

function scheduleHistorySave() {
  if (!historySaveTimer) historySaveTimer = setTimeout(saveHistory, HISTORY_SAVE_DELAY);
}

// ---------- localization ----------
//
// Each file in locales/ is a language: the file name is its code (e.g. "it")
// and the content maps message keys to text, with {name} placeholders.
// Missing keys fall back to English.

const FALLBACK_LANGUAGE = 'en';

const locales = (() => {
  const dir = path.join(__dirname, 'locales');
  const out = {};
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      out[path.basename(file, '.json')] = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      console.error(`Invalid locale file ${file}:`, err);
    }
  }
  return out;
})();

// First system language available in the app (languages.js); English if none is.
const systemLanguage = () => matchLanguage(app.getPreferredSystemLanguages(), Object.keys(locales), FALLBACK_LANGUAGE);

const isLanguageSetting = (v) => v === 'system' || Object.hasOwn(locales, v);

function currentLanguage() {
  const chosen = prefs.settings.language;
  return chosen !== 'system' && Object.hasOwn(locales, chosen) ? chosen : systemLanguage();
}

// Messages of the current language, completed with the English ones.
const currentMessages = () => ({ ...locales[FALLBACK_LANGUAGE], ...locales[currentLanguage()] });

function t(key, params = {}) {
  const text = currentMessages()[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);
}

// Everything the page needs to translate itself and build the language list.
function i18nState() {
  return {
    language: currentLanguage(),
    system: systemLanguage(),
    languages: Object.keys(locales).sort().map((code) => ({ code, name: locales[code]['language.name'] || code })),
    messages: currentMessages(),
  };
}

// ---------- window position and size ----------

const isNum = (n) => Number.isFinite(n);

// The window is fully visible if it lies entirely within the screen of at
// least one monitor. The whole screen is used rather than the work area,
// because over a game the window may legitimately cover the taskbar too.
function isFullyVisible(b) {
  return screen.getAllDisplays().some(({ bounds: w }) =>
    b.x >= w.x && b.y >= w.y &&
    b.x + b.width <= w.x + w.width &&
    b.y + b.height <= w.y + w.height);
}

// Default position: centered on the primary monitor, shrunk if the screen is small.
function defaultBounds() {
  const w = screen.getPrimaryDisplay().workArea;
  const width = Math.max(MIN_SIZE.width, Math.min(DEFAULT_SIZE.width, w.width));
  const height = Math.max(MIN_SIZE.height, Math.min(DEFAULT_SIZE.height, w.height));
  return {
    x: w.x + Math.round((w.width - width) / 2),
    y: w.y + Math.round((w.height - height) / 2),
    width, height,
  };
}

function initialBounds() {
  const b = prefs.window;
  if (b && [b.x, b.y, b.width, b.height].every(isNum) &&
      b.width >= MIN_SIZE.width && b.height >= MIN_SIZE.height &&
      isFullyVisible(b)) {
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }
  return defaultBounds();
}

function trackBounds(win) {
  let timer = null;
  const store = () => {
    clearTimeout(timer);
    timer = null;
    if (win.isDestroyed() || win.isMinimized() || win.isMaximized()) return;
    prefs.window = win.getBounds();
    savePrefs();
  };
  // While dragging, events arrive in bursts: save once the movement ends.
  const schedule = () => { clearTimeout(timer); timer = setTimeout(store, 500); };
  win.on('move', schedule);
  win.on('resize', schedule);
  win.on('close', store);
}

// ---------- window zoom ----------
//
// The zoom button of the page's bar (see 'zoom button' in index.js): a click
// maximizes the window or restores it, as the system does (also with a double
// click on the bar, its drag region); held, it opens the page's menu with the
// zoom, the positions saved (prefs.windowPositions) and saving the current
// one. See window-zoom.js.

function sendZoomed() {
  win.webContents.send('win:zoomed', win.isMaximized());
}

function zoomWindow() {
  // isMaximized() may change only later (Linux): the log says what was asked.
  const restore = win.isMaximized();
  if (restore) win.unmaximize();
  else win.maximize();
  log(`window: ${restore ? 'restore' : 'maximize'}`);
}

function applyWindowPosition(index) {
  const bounds = prefs.windowPositions[index];
  if (win.isMaximized()) win.unmaximize();
  // Off every screen (a monitor no longer there): centered on the primary one.
  win.setBounds(isFullyVisible(bounds) ? bounds : defaultBounds());
  log('window: saved position applied');
}

function saveWindowPosition() {
  if (win.isMaximized()) return;   // see zoomMenuState in window-zoom.js
  const bounds = win.getBounds();
  prefs.windowPositions = windowZoom.addPosition(prefs.windowPositions, bounds);
  savePrefs();
  log(`window: position saved (${prefs.windowPositions.length} saved)`);
}

function removeWindowPosition(index) {
  prefs.windowPositions = windowZoom.removePosition(prefs.windowPositions, index);
  savePrefs();
  log(`window: position removed (${prefs.windowPositions.length} saved)`);
}

// What the button's menu shows (see zoomMenuState in window-zoom.js).
function zoomMenuState() {
  const current = win.getBounds();
  return windowZoom.zoomMenuState({
    zoomed: win.isMaximized(),
    positions: prefs.windowPositions,
    current,
    visible: isFullyVisible,
    displayOf: (b) => screen.getDisplayMatching(b),
    displays: screen.getAllDisplays(),
    primaryId: screen.getPrimaryDisplay().id,
  });
}

// ---------- site titles ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// At most the first `max` bytes of a response's body, without downloading
// the rest (the request is cancelled); with `whole`, null if the body is
// longer than that.
async function readBody(res, max, { whole = false } = {}) {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (size > max) {
        if (whole) return null;
        break;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).subarray(0, max);
}

// Requests of the app itself, not of a page the user opened (the title of
// a site being added, the update check): from a session of their own, in
// memory, without the cookies of the site pages. A site would otherwise
// see a visit of the logged-in user, and GitHub could tie the update check
// to the user's account.
const ownFetch = (url, options) => session.fromPartition('app-requests').fetch(url, options);

// Reads the page's <title> (http(s) only: fetch would also read local
// files), from the first TITLE_MAX bytes of the page. Returns null if the
// site does not respond or has no title in the HTML (e.g. apps that set it
// via JavaScript).
const TITLE_MAX = 200_000;
async function fetchTitle(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await ownFetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const html = (await readBody(res, TITLE_MAX)).toString('utf8');
    const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = m && decodeEntities(m[1]).replace(/\s+/g, ' ').trim();
    return title || null;
  } catch {
    return null;
  }
}

// Downloads a page's favicon (http(s)) and returns it as a data: URL, or
// null. Done here, not by the overlay page: an <img> in the overlay
// (app://) is cross-site for the site, and the favicons sent with
// `Cross-Origin-Resource-Policy: same-site` (e.g. starcitizen.tools) or
// protected against hotlinking would not load. Same session as the site
// pages, with their cookies: the page is already open, so the site learns
// nothing new, and the favicons of sites behind a bot check (Cloudflare's
// cookie) or a login still load. Images only, at most ICON_MAX bytes.
const ICON_MAX = 256 * 1024;
async function fetchIcon(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) return null;
    const body = await readBody(res, ICON_MAX, { whole: true });
    if (!body?.length) return null;
    return `data:${type};base64,${body.toString('base64')}`;
  } catch {
    return null;
  }
}

// ---------- predefined lists ----------
//
// Ready-made site lists for known games, shipped with the app in lists/:
// index.json maps executables to list files (see lists/README.md).

// Disabled for now: no predefined list is loaded or offered (findPreset finds
// none), the lists stay in lists/. UI tests turn them on to test them
// (OVERLAY_TEST_PRESETS, see test/e2e/helpers.js).
const PRESETS_ENABLED = TEST_DIR ? process.env.OVERLAY_TEST_PRESETS === '1' : false;

const PRESETS_DIR = path.join(__dirname, 'lists');
const PRESET_FILE = /^[\w-]+\.json$/;

const readPresetFile = async (file) => JSON.parse(await fs.promises.readFile(path.join(PRESETS_DIR, file), 'utf8'));

// Same address written in different ways (e.g. with or without the final "/").
function urlKey(url) {
  try { return new URL(url).href; } catch { return null; }
}

// Addresses of all the predefined lists (for the migration of the old list).
function presetUrls() {
  const urls = new Set();
  try {
    const index = JSON.parse(fs.readFileSync(path.join(PRESETS_DIR, 'index.json'), 'utf8'));
    for (const { file } of index.lists ?? []) {
      if (typeof file !== 'string' || !PRESET_FILE.test(file)) continue;
      const data = JSON.parse(fs.readFileSync(path.join(PRESETS_DIR, file), 'utf8'));
      for (const s of data.sites ?? []) urls.add(urlKey(s?.url));
    }
  } catch (err) {
    logError(`presets: cannot read the predefined lists: ${err}`);
  }
  return urls;
}

// Predefined list for an executable (normalized, see index.js), or null:
// { name, sites: [{ url, title }] }.
async function findPreset(exe) {
  if (!PRESETS_ENABLED) return null;
  let file = null;
  try {
    const index = await readPresetFile('index.json');
    file = (Array.isArray(index?.lists) ? index.lists : []).find((e) =>
      typeof e?.file === 'string' && PRESET_FILE.test(e.file) &&
      Array.isArray(e.exe) && e.exe.some((x) => String(x).toLowerCase() === exe))?.file;
    if (!file) return null;
    const data = await readPresetFile(file);
    const sites = (Array.isArray(data?.sites) ? data.sites : [])
      .filter((s) => typeof s?.url === 'string' && /^https?:\/\//i.test(s.url))
      .map((s) => ({ url: s.url, title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : null }));
    if (!sites.length) return null;
    return { name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : null, sites };
  } catch (err) {
    logError(`presets: cannot read ${file ?? 'index.json'}: ${err}`);
    return null;
  }
}

// ---------- global shortcut ----------

let win;
let tray;              // global reference: if garbage-collected the icon would disappear
let shortcut = null;   // currently registered shortcut

// ---------- show / hide ----------
//
// What depends on the operating system (taking focus from the game and
// giving it back) is delegated to the platform module. Its errors are only
// logged: showing and hiding the window must work in any case.

function platformCall(name) {
  try {
    return platform[name](win);
  } catch (err) {
    logError(`platform ${platform.id}: ERROR in ${name}: ${err?.stack || err}`);
  }
}

let shownAt = 0;   // when the overlay was last shown (for the log of hideOnBlur)

// true/false if the overlay is the foreground window, '?' if the platform
// cannot tell. Only for the log.
function foregroundState() {
  try {
    const owns = platform.ownsForeground(win);
    return owns === null ? '?' : String(owns);
  } catch (err) {
    return `error (${err})`;
  }
}

// `reason`: what asked to show/hide (shortcut source, tray, blur...), for the log.
// `detectApp` false: the application the overlay is opened over is not
// looked for (the startup show of the welcome panel, over the installer or
// the desktop): the list stays the one in use.
function showWindow(reason = 'other', { detectApp = true } = {}) {
  shownAt = Date.now();
  log(`show (${reason}): start, foreground=${foregroundState()}`);
  platformCall('beforeShow');
  if (win.isMinimized()) win.restore();
  win.show();
  for (const w of hiddenPopups) if (!w.isDestroyed()) w.showInactive();
  hiddenPopups = [];
  platformCall('afterShow');
  win.webContents.send('win:visible', true);
  if (detectApp) detectForegroundApp();
  log(`show (${reason}): done in ${Date.now() - shownAt} ms, visible=${win.isVisible()} ` +
    `focused=${win.isFocused()} foreground=${foregroundState()}`);
  // A game can take the foreground back right after: checked again shortly after.
  const at = shownAt;
  setTimeout(() => {
    if (at !== shownAt || win.isDestroyed()) return;
    log(`show (${reason}): after 500 ms visible=${win.isVisible()} focused=${win.isFocused()} ` +
      `foreground=${foregroundState()}`);
  }, 500);
}

// ---------- application the overlay was opened over ----------
//
// The platform module remembers the window that had focus when showing
// (beforeShow); here it is turned into the application (e.g. the game),
// which the page shows on the Home. Read after showing, so as not to slow it down.

let foregroundApp = null;

function detectForegroundApp() {
  if (!platform.features.appDetect && !TEST_DIR) return;
  let detected = null;
  try {
    detected = TEST_DIR ? global.overlayTest.foregroundApp : platform.foregroundApp();
  } catch (err) {
    logError(`platform ${platform.id}: ERROR in foregroundApp: ${err?.stack || err}`);
  }
  // Our own windows do not count (e.g. a dialog of the overlay).
  if (detected?.pid === process.pid) detected = null;
  const key = (a) => a && `${a.path}|${a.exe}|${a.steamAppId}`;
  if (key(detected) !== key(foregroundApp)) {
    log(`foreground app: ${detected ? `${detected.exe ?? '?'}${detected.steamAppId ? ` (Steam ${detected.steamAppId})` : ''}` : 'none'}`);
  }
  foregroundApp = detected;
  win.webContents.send('app:foreground', foregroundApp);
}

// The site popups (see 'site popups') are hidden and shown with the
// overlay: a login left halfway is found again at the next show.
let hiddenPopups = [];

// giveFocusBack false: the focus is not given back to the window that had it
// before the show (the game), for a window that the overlay has just asked
// another application to open (the file manager), which the game would cover.
function hideWindow(reason = 'other', { giveFocusBack = true } = {}) {
  log(`hide (${reason}): ${Date.now() - shownAt} ms after show`);
  tabMenu?.menu.closePopup(win);   // it would stay on the screen
  if (giveFocusBack) platformCall('beforeHide');
  hiddenPopups = win.getChildWindows().filter((w) => w.isVisible());
  for (const w of hiddenPopups) w.hide();
  win.hide();
  win.webContents.send('win:visible', false);
}

function toggleWindow(reason = 'other') {
  if (win.isVisible() && !win.isMinimized()) hideWindow(reason);
  else showWindow(reason);
}

// When the overlay loses focus (click on another window, Alt+Tab...) it
// hides. In that case focus is already elsewhere, so hideWindow does not move it.
//
// A blur does not always mean that another window came to the foreground:
// on Windows, a game whose input the overlay was attached to when showing
// (see platform/win32.js) can take the keyboard focus back for an instant,
// while the overlay stays in the foreground. Such a blur is ignored and the
// keyboard focus is given back to the overlay. Where the platform cannot
// tell (ownsForeground() null), every blur hides.
//
// The overlay and its site popups (see 'site popups') count as one: moving
// the focus between them is not a blur, losing it from any of them is.
// With popups open the check waits for the focus to settle, since the
// window losing it is told before the one getting it.
let lastBlurHide = 0;
let blurTimer = null;
// When a popup closes, the window manager can take the focus from the
// overlay for an instant right after giving it back (seen on X11): for a
// moment the blurs wait for the focus to settle as with popups open.
let popupClosedAt = 0;
const POPUP_CLOSE_SETTLE = 500;
const overlayWindows = () => [win, ...win.getChildWindows()].filter((w) => !w.isDestroyed());
const overlayFocused = () => overlayWindows().some((w) => w.isFocused());

function onOverlayBlur(blurred) {
  clearTimeout(blurTimer);
  if (win.getChildWindows().length === 0 && Date.now() - popupClosedAt > POPUP_CLOSE_SETTLE) return hideOnBlur(blurred);
  blurTimer = setTimeout(() => hideOnBlur(blurred), 100);
}

// `blurred`: the window that lost the focus, the one to give it back to.
function hideOnBlur(blurred) {
  // While the welcome panel shown at startup is open the overlay hides only
  // with the shortcut or the tray: a user who does not know them yet would
  // lose it.
  if (!prefs.settings.hideOnBlur || !win.isVisible() || overlayFocused() || dialogOpen || welcome) return;
  // Checked again when the menu closes (see 'context menu of the tabs').
  if (tabMenu) { tabMenu.blurred = blurred; return; }
  let owns = null;
  try {
    owns = platform.ownsForeground(win);
  } catch (err) {
    logError(`platform ${platform.id}: ERROR in ownsForeground: ${err?.stack || err}`);
  }
  if (owns) {
    log(`focus: blur ignored, the overlay is still in the foreground (${Date.now() - shownAt} ms after show)`);
    const target = blurred.isDestroyed() || !blurred.isVisible() ? win : blurred;
    setImmediate(() => { if (win.isVisible() && !overlayFocused()) target.focus(); });
    return;
  }
  lastBlurHide = Date.now();
  log(`focus: hidden on blur (${lastBlurHide - shownAt} ms after show)`);
  hideWindow('blur');
}

// The shortcut is intercepted in two ways (see below): when both work, two
// events arrive for the same key press, and only the first must count.
let lastShortcutToggle = 0;
// `source`: 'hook' or 'globalShortcut'. The log shows which of the two
// works in the foreground app (in game, usually only the hook).
function toggleFromShortcut(source) {
  const now = Date.now();
  if (now - lastShortcutToggle < 300) {
    log(`shortcut: ${source} ignored, same key press (${now - lastShortcutToggle} ms after the first)`);
    return;
  }
  lastShortcutToggle = now;
  log(`shortcut: ${source}`);
  toggleWindow(`shortcut ${source}`);
}

// ---------- low-level keyboard hook ----------
//
// globalShortcut (RegisterHotKey on Windows, XGrabKey on X11) does not fire
// when the foreground app is a game reading the keyboard exclusively.
// A low-level hook (uiohook-napi: a hook on Windows, XRecord on X11) sees
// keys before the game. The hook only observes: the key still reaches the
// foreground application.

let hookCombo = null;        // combination the hook looks for
let hookSuspended = false;   // true while the user records a new combination
let hookKeyDown = false;     // avoids repeating the toggle while the key is held down

// Diagnostic log in userData/overlay.log. Never records the keys pressed.
// Two levels:
// - logError: errors and crashes, always;
// - log: what happens (startup, shows and hides, focus, shortcut source,
//   foreground app...), only with the verbose log (settings.verboseLog).
// Before the first line of a session the session line (version, platform)
// and the current settings are written, so that an error is never without
// its context.
//
// Only what happens in the app: never the addresses of the pages or
// anything else about the browsing (sites are named by their position in
// their list, lists by their application).
const logFile = () => path.join(app.getPath('userData'), 'overlay.log');
let sessionLogged = false;

function writeLog(msg) {
  if (!sessionLogged) {
    sessionLogged = true;
    const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
    writeLog(`session (started ${startedAt}, version ${app.getVersion()}, ${app.isPackaged ? 'packaged' : 'development'}, ` +
      `language ${prefs ? currentLanguage() : '?'}, ` +
      `system languages ${app.getPreferredSystemLanguages().join(',') || 'none'})`);
    writeLog(`platform ${platform.id}: ${Object.entries(platform.features).map(([k, v]) => `${k}=${v}`).join(' ')} ` +
      `opacity=${platform.opacity}`);
    if (prefs) writeLog(`settings: ${settingsForLog()}`);
  }
  const line = `${new Date().toISOString()} ${msg}\n`;
  try {
    if (fs.statSync(logFile()).size > 512 * 1024) fs.writeFileSync(logFile(), '');
  } catch { /* file not created yet */ }
  try { fs.appendFileSync(logFile(), line); } catch { /* ignored */ }
}
// Settings that are addresses (start page, custom search engine) are
// written only as set or empty.
// Also the download folder: its path can have the user's name.
const ADDRESS_SETTINGS = new Set(['browseStart', 'searchCustom', 'downloadDir']);
const settingForLog = (key, value) => (ADDRESS_SETTINGS.has(key) ? (value ? 'set' : 'empty') : JSON.stringify(value));
function settingsForLog() {
  const sites = prefs.lists.reduce((n, l) => n + (Array.isArray(l.sites) ? l.sites.length : 0), 0);
  return [`shortcut=${prefs.shortcut}`,
    ...Object.entries(prefs.settings).map(([k, v]) => `${k}=${settingForLog(k, v)}`),
    `lists=${prefs.lists.length}`, `sites=${sites}`, `listChosenByHand=${!!prefs.pinnedList}`].join(' ');
}
// Which page a webContents is, for the log (without its address).
function contentsKind(contents) {
  if (win && !win.isDestroyed() && contents === win.webContents) return 'overlay page';
  return contents.getType() === 'webview' ? 'site page' : 'popup';
}
// A setting change; the sliders (opacity, unload delay) change at every step:
// only the value they stop on is written.
const settingLogTimers = new Map();
function logSetting(key, value) {
  clearTimeout(settingLogTimers.get(key));
  settingLogTimers.set(key, setTimeout(() => {
    settingLogTimers.delete(key);
    log(`ui: setting ${key}=${settingForLog(key, value)}`);
  }, 1000));
}
const verboseLog = () => !!prefs?.settings?.verboseLog;
function log(msg) { if (verboseLog()) writeLog(msg); }
function logError(msg) { writeLog(msg); }

function setHookCombo(accelerator) {
  if (!uiohook) return;
  hookCombo = accelerator ? parseAccelerator(accelerator, uiohook.UiohookKey) : null;
  hookKeyDown = false;
  if (accelerator && !hookCombo) logError(`hook: ERROR combination ${accelerator} not recognized`);
  else log(`hook: combination ${accelerator || 'none'} -> ok`);
}

function startKeyboardHook() {
  if (!uiohook) {
    log('hook: not available on this platform');
    return;
  }
  const { uIOhook } = uiohook;
  uIOhook.on('keydown', (e) => {
    const c = hookCombo;
    if (!c || hookSuspended || e.keycode !== c.keycode) return;
    // Only the shortcut's key is logged, with the modifiers seen by the
    // hook, to tell why the combination was not recognized.
    if (e.ctrlKey !== c.ctrl || e.altKey !== c.alt || e.shiftKey !== c.shift || e.metaKey !== c.meta) {
      log(`hook: shortcut key with other modifiers (ctrl=${e.ctrlKey} alt=${e.altKey} ` +
        `shift=${e.shiftKey} meta=${e.metaKey}), ignored`);
      return;
    }
    if (hookKeyDown) return;
    hookKeyDown = true;
    toggleFromShortcut('hook');
  });
  uIOhook.on('keyup', (e) => {
    if (hookCombo && e.keycode === hookCombo.keycode) hookKeyDown = false;
  });
  try {
    uIOhook.start();
    log('hook: started');
  } catch (err) {
    logError(`hook: ERROR on start: ${err}`);
  }
}

// ---------- notification area icon ----------

const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
// Simplified drawing, legible at 16 px.
const ICON_16_PATH = path.join(__dirname, 'assets', 'icon-16.png');

function updateTray() {
  if (!tray) return;
  tray.setToolTip(shortcut ? `Overlay browser (${acceleratorLabel(shortcut, process.platform)})` : 'Overlay browser');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t(win.isVisible() ? 'tray.hide' : 'tray.show'), accelerator: shortcut || undefined, click: () => toggleWindow('tray menu') },
    { label: t('tray.home'), click: () => { showWindow('tray menu'); win.webContents.send('nav:home'); } },
    { label: t('tray.settings'), click: () => { showWindow('tray menu'); win.webContents.send('nav:settings'); } },
    { type: 'separator' },
    // Same option as on the Settings page, which is told of the change.
    { label: t('settings.hideOnBlur'), type: 'checkbox', checked: !!prefs.settings.hideOnBlur, click: (item) => {
      setSetting('hideOnBlur', item.checked);
      win.webContents.send('settings:changed', 'hideOnBlur', item.checked);
    } },
    { type: 'separator' },
    { label: t('tray.quit'), click: () => app.quit() },
  ]));
}

function createTray() {
  tray = new Tray(platform.trayImage(nativeImage.createFromPath(ICON_16_PATH), nativeImage.createFromPath(ICON_PATH)));
  tray.on('click', () => {
    // Clicking the icon while the overlay is open, the window first loses
    // focus and hides (see 'blur'): the click must not reopen it right after.
    if (!win.isVisible() && Date.now() - lastBlurHide < 500) return;
    toggleWindow('tray icon');
  });
  // Menu items depend on the window state and on the shortcut.
  win.on('show', updateTray);
  win.on('hide', updateTray);
  updateTray();
}

// register() throws if the accelerator is invalid and returns false if the
// combination is already used by another application.
function tryRegister(accelerator) {
  try {
    return globalShortcut.register(accelerator, () => toggleFromShortcut('globalShortcut'));
  } catch {
    return false;
  }
}

function setShortcut(accelerator) {
  const previous = shortcut;
  // Setting a combination ends its capture (see 'shortcut:suspend'): the
  // hook must work again, otherwise it would stay off until restart while
  // globalShortcut, registered again here, hides the problem outside games.
  if (hookSuspended) log('hook: resumed after recording the combination');
  hookSuspended = false;
  globalShortcut.unregisterAll();
  if (tryRegister(accelerator)) {
    shortcut = accelerator;
    setHookCombo(accelerator);
    prefs.shortcut = accelerator;
    savePrefs();
    updateTray();
    log(`ui: shortcut changed to ${accelerator}`);
    return { ok: true, shortcut };
  }
  if (previous) tryRegister(previous);
  log(`ui: shortcut ${accelerator} cannot be registered (used by another application?), kept ${previous || 'none'}`);
  return { ok: false, shortcut: previous, error: t('shortcut.error', { accelerator: acceleratorLabel(accelerator, process.platform) }) };
}

// ---------- site popups ----------
//
// What a browser opens in a tab (links with target=_blank, window.open
// without window features, Ctrl/middle click: disposition 'foreground-tab'
// or 'background-tab') opens in a tab of the overlay: the page receives the
// address ('site:open') and shows it in the tab of that site, or offers to
// add the site to the list. The windows the site explicitly asks for
// (window.open with window features, e.g. "Continue with Google": the popup
// reports the result to the page that opened it) are allowed, as child
// windows of the overlay, on top of it, without menu bar, also when a popup
// opens them. Their title is the origin of their page (popupTitle, urls.js),
// never the page's title: with no address bar it is how the user tells a
// login page from an imitation. At most MAX_POPUPS open at a time: a page
// cannot cover the screen with windows on top.
const TAB_DISPOSITIONS = new Set(['foreground-tab', 'background-tab']);
const MAX_POPUPS = 5;
let popupCount = 0; // allowed, from the handler until 'closed'

function handleWindowOpen(contents) {
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (TAB_DISPOSITIONS.has(disposition)) {
      if (/^https?:/i.test(url)) win.webContents.send('site:open', url, contents.id);
      return { action: 'deny' };
    }
    if (popupCount >= MAX_POPUPS) {
      log('popup denied: too many open');
      return { action: 'deny' };
    }
    popupCount++;
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { parent: win, icon: ICON_PATH, autoHideMenuBar: true },
    };
  });
  contents.on('did-create-window', (popup, details) => {
    popup.removeMenu();
    // The popups ignore `devTools: false` (set by overrideBrowserWindowOptions,
    // Electron 45): closed as soon as they open.
    if (!DEV_TOOLS) popup.webContents.on('devtools-opened', () => popup.webContents.closeDevTools());
    popup.setAlwaysOnTop(true, ...platform.topLevel);
    const showOrigin = (url) => {
      if (!popup.isDestroyed()) popup.setTitle(popupTitle(url, t('popup.notSecure')));
    };
    popup.on('page-title-updated', (event) => event.preventDefault());
    popup.webContents.on('did-navigate', (_e, url) => showOrigin(url));
    popup.webContents.on('did-navigate-in-page', (_e, url) => showOrigin(url));
    showOrigin(details.url);
    // A popup that closes (e.g. at the end of a login) loses the focus: that
    // is not a blur of the overlay, which gets the focus back ('closed').
    // Counted as one, it could hide the overlay when the blur arrives before
    // the focus is back, or after the popup is no longer a child window.
    let closing = false;
    popup.on('close', () => { closing = true; });
    popup.on('blur', () => { if (!closing) onOverlayBlur(popup); });
    // When the popup closes (e.g. at the end of a login) the overlay takes
    // the focus back, otherwise it would not notice the next blur.
    popup.on('closed', () => {
      popupCount--;
      popupClosedAt = Date.now();
      if (!win.isDestroyed() && win.isVisible() && !overlayFocused()) win.focus();
    });
    popup.on('closed', () => log('popup closed'));
    log('popup opened by a site page');
    handleWindowOpen(popup.webContents);
  });
}

// The download history page: Ctrl+J, Cmd+Shift+J on macOS, as in the
// browsers (the overlay page has the same keys, see index.js).
function isDownloadsShortcut(input) {
  if (input.alt || input.key?.toLowerCase() !== 'j') return false;
  return process.platform === 'darwin'
    ? input.meta && input.shift && !input.control
    : input.control && !input.meta && !input.shift;
}

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview') return;
  // Guest pages receive their keyboard events separately from the overlay.
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && isDownloadsShortcut(input)) {
      event.preventDefault();
      contents.hostWebContents?.send('downloads:page');
      return;
    }
    const modifier = (input.control && !input.meta) ||
      (process.platform === 'darwin' && input.meta && !input.control);
    if (input.type !== 'keyDown' || input.alt || !modifier) return;
    let direction;
    if (input.key === '+' || input.key === '=') direction = 1;
    else if (input.key === '-') direction = -1;
    else if (input.key === '0') direction = 0;
    else return;
    event.preventDefault();
    contents.hostWebContents?.send('site:zoom', direction, contents.id);
  });
  handleWindowOpen(contents);
});

// ---------- site pages: webviews and navigation ----------
//
// Only the overlay's page adds <webview>s, and each one gets the options of
// a plain web page whatever its attributes say: no preload, no Node, its
// context isolated and sandboxed, and an http(s) address (the page only
// opens those, see getWebview in index.js). The site pages and their
// popups never navigate to local files nor to the browser's internal pages
// (isLocalUrl, urls.js), e.g. a file dropped on a page; links to other
// applications go on to their confirmation (see 'permissions').
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (event, webPreferences, params) => {
    if (contents !== win?.webContents || !/^https?:\/\//i.test(params.src ?? '')) {
      event.preventDefault();
      logError(`site page: webview refused (${contents === win?.webContents ? 'not an http(s) address' : 'not added by the overlay page'})`);
      return;
    }
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.devTools = DEV_TOOLS;
  });
  // Also on the overlay's own page, created before `win` is set: harmless,
  // it never navigates anyway (see 'overlay window').
  contents.on('will-navigate', (event, url) => {
    if (!isLocalUrl(url)) return;
    event.preventDefault();
    logError(`${contentsKind(contents)}: navigation to a local address blocked`);
  });
});

// ---------- context menu of text ----------
//
// Electron shows no context menu: the right click opens the editing menu.
// In the text fields (overlay page, site pages and their popups): Undo,
// Redo, Cut, Copy, Paste, Select All. On text that cannot be edited only
// Copy and Select All: anywhere in the site pages and their popups; in the
// overlay page only on a read-only text field (the address of a site's
// tab) or on a selection, not on its buttons and labels. On a link of the
// site pages and their popups, first Open link in new tab (the page asks
// whether to add it as a new tab of the current list: 'site:openNew'), Open
// link in default browser (openInSystemBrowser, without confirmation: the
// user chose it; the overlay is not hidden, the browser takes the focus) and
// Copy link; on an image, Copy image (after the link items when the image
// is a link).
// The items act on the page that was clicked (not on the focused window,
// which for a <webview> is the overlay), enabled as Chromium says
// (editFlags: nothing to undo, no selection, empty clipboard...).
// The accelerators are only shown: the keys are handled by the page.
// Which items: context-menu.js.
app.on('web-contents-created', (_e, contents) => {
  contents.on('context-menu', (_event, params) => {
    const items = contextMenuItems(params, { overlayPage: contents === win?.webContents, platform: process.platform });
    if (!items) return;
    const host = contents.hostWebContents || contents;
    const window = BrowserWindow.fromWebContents(host);
    if (!window) return;
    const template = items.map((i) => {
      if (i.type) return i;
      const label = t(`edit.${i.key}`);
      if (i.action) return { label, enabled: i.enabled, accelerator: i.accelerator, registerAccelerator: false, click: () => contents[i.action]() };
      if (i.key === 'copyImage') return { label, click: () => contents.copyImageAt(params.x, params.y) };
      if (i.key === 'openLink') return { label, click: () => win.webContents.send('site:openNew', i.url, contents.id) };
      if (i.key === 'openExternal') {
        return { label, click: () => { log('context menu: link opened in the system browser'); openInSystemBrowser(i.url); } };
      }
      return { label, click: () => clipboard.writeText(i.url) };   // copyLink
    });
    Menu.buildFromTemplate(template).popup({ window, frame: params.frame, sourceType: params.menuSourceType });
  });
});

// ---------- system browser ----------
//
// Opens a page chosen by the user in the system's default browser; http(s)
// addresses only, since the system would open any other with whatever
// application handles it. Not opened by the UI tests, which find the
// address in overlayTest.openedInBrowser. The error's message is not
// logged: it could contain the address.
function openInSystemBrowser(url) {
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    logError('system browser: address refused, not http(s)');
    return;
  }
  if (TEST_DIR) { global.overlayTest.openedInBrowser.push(url); return; }
  shell.openExternal(url).catch(() => logError('system browser: ERROR opening a page'));
}

// ---------- context menu of the tabs ----------
//
// Menu of a site's tab or of the Browse tab, opened by the page (right
// click, Shift+F10, Menu key), which gets back the command chosen, or null,
// and runs it; only the link is copied and the page opened in the system
// browser here. Which items: tabMenuItems in context-menu.js.
// Where the menu takes the focus, the overlay must not hide while it is
// open. Once it is closed, a moment later so that the focus settles, the
// overlay takes the focus back if a command was chosen, otherwise it hides
// if the focus went elsewhere (a click on another window). Not after opening
// the page in the system browser: the focus is the browser's.
const MENU_CLOSE_SETTLE = 100;
let tabMenu = null;   // { menu, blurred: the window that lost the focus meanwhile }

// `loaded`, `shown`, `browse`, `otherLists`: see tabMenuItems; `url`: the address to copy
// (the site's, for Browse the page's); `pageUrl`: the one of the page
// (tabPageUrl in urls.js), null if Browse has none; `at`: { x, y } in
// the page when opened with the keyboard, otherwise null (the menu opens at
// the pointer).
function showTabMenu({ loaded, shown, browse, otherLists, url, pageUrl, at }) {
  return new Promise((resolve) => {
    let chosen = null;
    const choose = (key) => {
      chosen = key;
      if (key === 'openExternal') openInSystemBrowser(pageUrl);
      if (key === 'copyLink' && /^https?:/i.test(url)) clipboard.writeText(url);
      resolve(key);
    };
    const menu = Menu.buildFromTemplate(tabMenuItems({ loaded, shown, browse, otherLists, hasAddress: !!pageUrl }).map((i) => (
      i.type ? i : { label: t(`tab.${i.key}`), enabled: i.enabled, click: () => choose(i.key) })));
    const open = { menu, blurred: null };
    tabMenu = open;
    menu.popup({
      window: win,
      ...(at && { x: Math.round(at.x), y: Math.round(at.y), sourceType: 'keyboard' }),
      // It can come before the click on the item: the wait is for it too.
      callback: () => setTimeout(() => {
        resolve(null);
        if (tabMenu === open) tabMenu = null;
        if (!open.blurred || win.isDestroyed() || !win.isVisible() || overlayFocused()) return;
        if (chosen && chosen !== 'openExternal') win.focus();
        else hideOnBlur(open.blurred);
      }, MENU_CLOSE_SETTLE),
    });
  });
}

// ---------- Chrome client hints (Google sign-in) ----------
//
// Google refuses the sign-in in "embedded browsers" ("This browser or app
// may not be secure"). Removing Electron from the user agent (see
// userAgentFallback) is not enough: Electron sends no Sec-CH-UA headers,
// which Chrome sends with every https request, and in the pages
// navigator.userAgentData lists Chromium without "Google Chrome" and
// window.chrome is empty. The site pages and their popups therefore get
// the Client Hints of Chrome: the headers here, the page side in
// chrome-hints.js (session preload, run only in http(s) pages).
const CHROME_MAJOR = process.versions.chrome.split('.')[0];
const CH_PLATFORM = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform] ?? 'Linux';
// Same brands and order as Chrome, with the GREASE brand of Chromium.
const CH_UA = `"Google Chrome";v="${CHROME_MAJOR}", "Chromium";v="${CHROME_MAJOR}", "Not:A-Brand";v="8"`;

function setupClientHints() {
  const ses = session.defaultSession;
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'chrome-hints.js') });
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://*/*'] }, (details, callback) => {
    const headers = details.requestHeaders;
    if (!Object.keys(headers).some((name) => /^sec-ch-ua$/i.test(name))) {
      headers['sec-ch-ua'] = CH_UA;
      headers['sec-ch-ua-mobile'] = '?0';
      headers['sec-ch-ua-platform'] = `"${CH_PLATFORM}"`;
    }
    callback({ requestHeaders: headers });
  });
}

// ---------- permissions ----------
//
// Without a handler Electron grants every permission asked by a page. The
// site pages and their popups (the shared default session) get only
// fullscreen and writing to the clipboard; a link to another application
// (steam:, mailto:...) opens after the user confirms it, every time, and
// never for files and network shares; everything else is denied, devices
// (HID, USB, serial) included. Which permissions: permissions.js.

// One confirmation at a time: a page that keeps opening links gets the
// others denied instead of a series of dialogs.
let externalConfirmOpen = false;

async function confirmExternalLink(contents, details) {
  // Not while the overlay is hidden: the user would not know which page asks.
  if (externalConfirmOpen || !win.isVisible()) {
    log('external link: denied (overlay hidden or confirmation already open)');
    return false;
  }
  externalConfirmOpen = true;
  try {
    const host = contents?.hostWebContents || contents;
    const parent = (host && BrowserWindow.fromWebContents(host)) || win;
    const site = requestingHost(details.requestingUrl);
    const scheme = linkScheme(details.externalURL);
    const { response } = await withDialog(() => dialog.showMessageBox(parent, {
      type: 'question',
      buttons: [t('external.open'), t('external.cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      message: site ? t('external.message', { site, scheme }) : t('external.messageNoSite', { scheme }),
      detail: t('external.detail'),
    }));
    log(`external link: ${response === 0 ? 'opened' : 'cancelled'}`);
    return response === 0;
  } catch (err) {
    logError(`external link: ERROR in the confirmation: ${err?.stack || err}`);
    return false;
  } finally {
    externalConfirmOpen = false;
  }
}

// ---------- downloads ----------
//
// What a site page downloads is saved where the user says, depending on
// settings.downloadConfirm (asksWhereToSave, downloads.js): every file, or
// only the programs and scripts (isRunnableFile), go through the system's
// save dialog, its title naming the site; the others are saved in the
// download folder (downloadDir) without asking, with a name of their own if
// one is taken ("map (1).zip"). The dialog is opened with withDialog: the
// overlay does not hide on blur while it is open. Electron wants the file's
// path at once: the download starts paused into downloadParts(), goes on
// once the path is known, and the file moves there when complete. None
// while the overlay is hidden (the user cannot have asked for it), and one
// save dialog at a time: the others are denied.
const downloadParts = () => path.join(app.getPath('userData'), 'download-parts');
let downloadConfirmOpen = false;
const pendingTargets = new Set();   // paths of the downloads saved without asking, until complete

// A free path for `name` in the download folder: neither an existing file
// nor one of a download still in progress.
function freeDownloadPath(name) {
  const dir = downloadDir();
  for (let n = 0; ; n++) {
    const target = path.join(dir, downloadsLib.numberedName(name, n));
    if (!pendingTargets.has(target) && !fs.existsSync(target)) return target;
  }
}

// Where the download goes, null if it does not happen.
async function downloadTarget(item, contents) {
  if (!win.isVisible()) {
    log('download: denied (overlay hidden)');
    return null;
  }
  if (!downloadsLib.asksWhereToSave(prefs.settings.downloadConfirm, item.getFilename())) {
    try {
      fs.mkdirSync(downloadDir(), { recursive: true });
      const target = freeDownloadPath(downloadsLib.savedFileName(item.getFilename()));
      pendingTargets.add(target);
      log('download: saved without asking');
      return target;
    } catch (err) {
      logError(`download: ERROR with the download folder (${err?.code || 'unknown'})`);
      return null;
    }
  }
  if (downloadConfirmOpen) {
    log('download: denied (save dialog already open)');
    return null;
  }
  downloadConfirmOpen = true;
  try {
    const host = contents?.hostWebContents || contents;
    const parent = (host && !host.isDestroyed() && BrowserWindow.fromWebContents(host)) || win;
    const site = requestingHost(contents && !contents.isDestroyed() ? contents.getURL() : item.getURL());
    const title = site ? t('download.saveTitle', { site }) : t('download.saveTitleNoSite');
    const { canceled, filePath } = await withDialog(() => dialog.showSaveDialog(parent, {
      title,
      message: title,   // macOS shows this one, not the title
      defaultPath: path.join(downloadDir(), shownFileName(item.getFilename())),
    }));
    if (canceled || !filePath) {
      log('download: cancelled in the save dialog');
      return null;
    }
    return filePath;
  } catch (err) {
    logError(`download: ERROR in the save dialog: ${err?.stack || err}`);
    return null;
  } finally {
    downloadConfirmOpen = false;
  }
}

// The download folder, where the save dialog opens and the files saved
// without asking go: the one chosen in the Settings
// (settings.downloadDir) if it still exists, otherwise the system's
// Downloads folder.
function downloadDir() {
  const dir = prefs.settings.downloadDir;
  if (dir) {
    try { if (fs.statSync(dir).isDirectory()) return dir; } catch { /* no longer there */ }
  }
  return app.getPath('downloads');
}

async function moveFile(from, to) {
  try {
    await fs.promises.rename(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.promises.copyFile(from, to);
    await fs.promises.unlink(from);
  }
}

// The downloads the user confirmed, shown by the page: the button in the tab
// bar with their progress, its panel (those of the session) and the
// download history page (all those kept). Kept in userData/downloads.json
// (downloads.js), a file of its own like the browsing history, unless
// settings.keepDownloads is off: then only in memory, for the session.
// Saved at every change but the progress (and at quit), through a
// temporary file. The page gets them without their path ('downloads:changed'),
// and acts on them by id. The log never has their names, sites or lists.
const downloadsPath = () => path.join(app.getPath('userData'), 'downloads.json');
let downloadEntries = [];        // all those known, the most recent first
const panelIds = new Set();      // those of the panel: started in this session, until "Clear list"
const downloadItems = new Map(); // id -> DownloadItem, while in progress
let downloadsSendTimer = null;
const DOWNLOADS_SEND_DELAY = 250;   // progress sent at most this often

const downloadLimits = () => ({ now: Date.now() });

function loadDownloadsFile() {
  if (!prefs.settings.keepDownloads) return;
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(downloadsPath(), 'utf8'));
  } catch (err) {
    if (err?.code !== 'ENOENT') logError(`downloads: cannot read the file, starting empty: ${historyError(err)}`);
  }
  downloadEntries = downloadsLib.loadDownloads(data, downloadLimits());
}

function saveDownloads() {
  downloadEntries = downloadsLib.pruneDownloads(downloadEntries, downloadLimits());
  if (!prefs.settings.keepDownloads) return true;
  try {
    fs.mkdirSync(path.dirname(downloadsPath()), { recursive: true });
    const tmp = downloadsPath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(downloadsLib.downloadsFile(downloadEntries)));
    fs.renameSync(tmp, downloadsPath());
    return true;
  } catch (err) {
    logError(`downloads: ERROR cannot save: ${historyError(err)}`);
    return false;
  }
}

// What the page gets: everything but the path.
const downloadView = ({ path: file, ...e }) => ({ ...e, runnable: isRunnableFile(file) });
const downloadsState = () => ({
  entries: downloadEntries.map(downloadView),
  panel: downloadsLib.panelEntries(downloadEntries, panelIds).map((e) => e.id),
});

function sendDownloads() {
  clearTimeout(downloadsSendTimer);
  downloadsSendTimer = null;
  if (win && !win.isDestroyed()) win.webContents.send('downloads:changed', downloadsState());
}
function scheduleDownloadsSend() {
  if (!downloadsSendTimer) downloadsSendTimer = setTimeout(sendDownloads, DOWNLOADS_SEND_DELAY);
}
function downloadsChanged() {
  saveDownloads();
  sendDownloads();
}

const findDownload = (id) => downloadEntries.find((e) => e.id === id);

// A download whose path is known (chosen in the save dialog or not): shown at once, in progress. The page is
// asked which list it comes from ('downloads:whichList', answered with
// 'downloads:list'): the list of the site's tab, the list in use for the
// Browse tab and the popups.
function addDownload(item, target, site, contents) {
  const entry = {
    id: crypto.randomUUID(),
    name: shownFileName(path.basename(target)),
    path: target,
    size: item.getTotalBytes(),
    received: item.getReceivedBytes(),
    time: Date.now(),
    state: 'progressing',
    site,
  };
  downloadEntries.unshift(entry);
  panelIds.add(entry.id);
  downloadItems.set(entry.id, item);
  item.on('updated', () => {
    entry.received = item.getReceivedBytes();
    entry.size = item.getTotalBytes();
    scheduleDownloadsSend();
  });
  win.webContents.send('downloads:whichList', entry.id, contents && !contents.isDestroyed() ? contents.id : null);
  sendDownloads();
  return entry;
}

// The download has ended: `state` 'completed' (the file is in its place),
// 'cancelled' or 'failed'.
function endDownload(entry, state, size) {
  downloadItems.delete(entry.id);
  entry.state = state;
  delete entry.received;
  if (state === 'completed') entry.size = size;
  downloadsChanged();
}

function setupDownloads() {
  fs.rmSync(downloadParts(), { recursive: true, force: true }); // left by a previous run
  session.defaultSession.on('will-download', (_event, item, contents) => {
    const part = path.join(downloadParts(), crypto.randomUUID());
    fs.mkdirSync(downloadParts(), { recursive: true });
    item.setSavePath(part);
    item.pause();
    const site = requestingHost(contents && !contents.isDestroyed() ? contents.getURL() : item.getURL());
    let decided = false;
    let entry = null;
    let state = null;
    const settle = () => {
      if (!decided || state === null) return;
      const reserved = entry && pendingTargets.delete(entry.path);
      if (entry && state === 'completed') {
        const size = item.getReceivedBytes();
        // Saved without asking: a file that took its name meanwhile is not replaced.
        if (reserved && fs.existsSync(entry.path)) {
          entry.path = freeDownloadPath(path.basename(entry.path));
          entry.name = shownFileName(path.basename(entry.path));
        }
        moveFile(part, entry.path).then(
          () => { log('download: saved'); endDownload(entry, 'completed', size); },
          (err) => {
            logError(`download: ERROR saving the file (${err?.code || 'unknown'})`);
            fs.rm(part, { force: true }, () => {});
            endDownload(entry, 'failed');
          });
        return;
      }
      fs.rm(part, { force: true }, () => {});
      if (entry) {
        log(`download: failed (${state})`);
        endDownload(entry, state === 'cancelled' ? 'cancelled' : 'failed');
      }
    };
    item.once('done', (_e, s) => { state = s; settle(); });
    downloadTarget(item, contents).then((chosen) => {
      decided = true;
      if (chosen && state === null) entry = addDownload(item, chosen, site, contents);
      else if (chosen) pendingTargets.delete(chosen);
      if (!chosen) item.cancel();
      else if (item.isPaused()) item.resume();
      settle();
    });
  });
}

// The file manager on a download, or the file opened by its application,
// then the overlay hides: it is always on top and would cover them. Returns
// false if the file is no longer there (then it is marked missing). Not in
// test mode: the file is recorded in overlayTest.shownInFolder or
// overlayTest.openedFiles.
async function downloadFileAction(id, open) {
  const entry = findDownload(id);
  if (!entry || entry.state !== 'completed') return false;
  if (open && isRunnableFile(entry.path)) return false;   // only "Show in folder" for those
  const exists = await fs.promises.access(entry.path).then(() => true, () => false);
  if (!exists) {
    entry.missing = true;
    sendDownloads();
    return false;
  }
  if (TEST_DIR) {
    global.overlayTest[open ? 'openedFiles' : 'shownInFolder'].push(entry.path);
  } else if (open) {
    const error = await shell.openPath(entry.path);
    if (error) { logError('downloads: ERROR opening a file'); return false; }
  } else {
    shell.showItemInFolder(entry.path);
  }
  if (win.isVisible()) hideWindow(open ? 'download opened' : 'download shown in folder', { giveFocusBack: false });
  return true;
}

function setupPermissions() {
  // The overlay page's session too: there as well the default is to grant all.
  for (const ses of [session.defaultSession, pageSession()]) {
    ses.setPermissionRequestHandler((contents, permission, callback, details) => {
      const decision = permissionDecision(permission, details);
      if (decision === 'ask') {
        confirmExternalLink(contents, details).then(callback);
        return;
      }
      if (decision === 'deny') log(`permission: ${permission} denied`);
      callback(decision === 'allow');
    });
    ses.setPermissionCheckHandler((_contents, permission) => permissionGranted(permission));
    ses.setDevicePermissionHandler(() => false);
  }
}

// ---------- IPC ----------
//
// Only the overlay's own page may use the channels: the main frame of the
// window's webContents, on index.html. The bridge (preload.js) exists only
// there, but if the window ever showed another page, or a page got the
// bridge some other way, that page must not reach the preferences, the
// bookmarks or the cookies. A refused message is an error: it must never
// happen. The window never navigates either (see 'overlay window').

function fromOverlay(event) {
  const frame = event.senderFrame;
  return !!win && !win.isDestroyed() && event.sender === win.webContents &&
    !!frame && frame === event.sender.mainFrame && frame.url.split('#')[0] === PAGE_URL;
}

function refused(channel) {
  logError(`ipc: ${channel} refused, not from the overlay page`);
}

// ipcMain.handle / ipcMain.on for the overlay page only.
function handle(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromOverlay(event)) {
      refused(channel);
      throw new Error(`${channel}: refused`);
    }
    return listener(event, ...args);
  });
}
function on(channel, listener) {
  ipcMain.on(channel, (event, ...args) => {
    if (!fromOverlay(event)) return refused(channel);
    listener(event, ...args);
  });
}


handle('state:load', async () => ({
  lists: prefs.lists,
  pinnedList: prefs.pinnedList,
  presetsApplied: prefs.presetsApplied,
  shortcut,
  defaultShortcut: DEFAULT_SHORTCUT,
  settings: prefs.settings,
  foregroundApp,
  i18n: i18nState(),
  // What the page must do itself depending on the platform.
  platform: {
    id: platform.id,
    os: process.platform,   // names of the keys shown (Win, Cmd, Super)
    features: platform.features,
    opacity: platform.opacity,   // 'css': the page applies settings.opacity itself
    opacityRange: OPACITY_RANGE,
    browserBookmarks: bookmarkStores().length > 0,   // else bookmarks are imported from a file only
  },
  unloadRange: UNLOAD_RANGE,
  historyDays: HISTORY_DAYS,   // choices of settings.historyDays
  downloads: downloadsState(),
  downloadsDefaultDir: app.getPath('downloads'),   // shown while settings.downloadDir is ''
  version: app.getVersion(),   // shown at the top of the Home and in the About dialog
  about: aboutInfo(),          // versions and system, shown in the About dialog
  updates: UPDATES_ENABLED,    // false: no check for new versions, the option is hidden
  update: updateState(),       // newer version to tell about, or null
  welcome,                     // content of the welcome panel to show, or null
  welcomeIntro: introSteps(),  // steps of the introduction opened from About
  loginItem: await loginItemState(), // start at login, null where not offered
}));
handle('tab:menu', (_e, tab) => showTabMenu(tab));
const validIndex = (i) => Number.isInteger(i) && i >= 0 && i < prefs.windowPositions.length;
handle('win:zoomMenu', () => zoomMenuState());
handle('win:zoom', () => zoomWindow());
handle('win:applyPosition', (_e, i) => { if (validIndex(i)) applyWindowPosition(i); });
handle('win:savePosition', () => { saveWindowPosition(); return zoomMenuState(); });
handle('win:removePosition', (_e, i) => { if (validIndex(i)) removeWindowPosition(i); return zoomMenuState(); });
// The download folder only back to the default: another one is chosen in
// the system's dialog ('downloads:chooseDir').
handle('settings:set', (_e, key, value) => {
  if (key === 'downloadDir' && value !== '') return;
  setSetting(key, value);
});
// From the page (settings:set) or the tray menu (hideOnBlur).
function setSetting(key, value) {
  if (!isValidSetting(key, value, isLanguageSetting)) return;
  if (key === 'verboseLog' && !value) log('verbose log off');
  if (prefs.settings[key] !== value) logSetting(key, value);
  prefs.settings[key] = value;
  if (key === 'verboseLog' && value) {
    // Turned on while running: the current state, otherwise known only from startup.
    log('verbose log on');
    log(`globalShortcut: ${shortcut ? `registered ${shortcut}` : 'none'}; hook: ` +
      `${!uiohook ? 'not available' : hookCombo ? 'combination ok' : 'no combination'}${hookSuspended ? ', suspended' : ''}`);
  }
  savePrefs();
  if (key === 'opacity') applyOpacity();
  if (key === 'checkUpdates') { if (value) checkForUpdate(); else setAvailableUpdate(null); }
  if (key === 'hideOnBlur') updateTray();
  if (key === 'historyDays') saveHistory();   // the older visits are dropped at once
  if (key === 'keepDownloads') keepDownloadsChanged(value);
}
// Download history turned off: the file is deleted, and only the downloads
// of the panel are kept, for the session; on: what there is gets saved.
function keepDownloadsChanged(keep) {
  if (keep) { saveDownloads(); return; }
  downloadEntries = downloadEntries.filter((e) => e.state === 'progressing' || panelIds.has(e.id));
  try {
    fs.rmSync(downloadsPath(), { force: true });
  } catch (err) {
    logError(`downloads: ERROR cannot delete the file: ${historyError(err)}`);
  }
  sendDownloads();
}
// ---------- welcome panel ----------
//
// After an install the app starts hidden, with only the tray icon: the
// overlay shows at startup with a panel of the page (index.js) that tells
// what the app is and how to show it; after an update, what the versions
// in between bring, if anything (welcome.js). prefs.lastVersion is set to
// the running version only when the panel is closed with its button: hidden
// with the panel still open, the overlay shows it again at the next show,
// and at the next start. When there is nothing to show it is set at once.
// In test mode only when the test asks for it (OVERLAY_TEST_WELCOME, see
// test/e2e/helpers.js).
const WELCOME_ENABLED = TEST_DIR ? process.env.OVERLAY_TEST_WELCOME === '1' : true;
let welcome = null;   // content of the panel shown at startup, until it is closed

function initWelcome(install) {
  if (!WELCOME_ENABLED) return;
  welcome = welcomeContent({
    install: install || prefs.introPending, lastVersion: prefs.lastVersion, current: app.getVersion(),
    skip: loginItem ? [] : ['startAtLogin'],
  });
  if (welcome?.kind === 'install' && !prefs.introPending) {
    prefs.introPending = true;
    savePrefs();
  } else if (!welcome && isNewerVersion(app.getVersion(), prefs.lastVersion)) {
    prefs.lastVersion = app.getVersion();
    savePrefs();
  }
}

// The page has drawn the panel: the overlay shows, without looking for the
// application it is opened over (the installer, the desktop).
handle('welcome:ready', () => {
  if (!welcome || win.isVisible()) return;
  log(`welcome: shown (${welcome.kind})`);
  showWindow('welcome', { detectApp: false });
});
handle('welcome:close', () => {
  if (!welcome) return;
  welcome = null;
  log('welcome: closed');
  prefs.introPending = false;
  if (isNewerVersion(app.getVersion(), prefs.lastVersion)) prefs.lastVersion = app.getVersion();
  savePrefs();
});

// ---------- start at login ----------
//
// Offered in the welcome panel (after an install, or an update from 1.0)
// and in the Settings, where the system allows it (platform.loginItem, see
// platform/index.js). The state is always read from the system, never kept
// in prefs.json: the user can change it from the system's settings too.
// The app started at login needs nothing special: the window is created
// hidden, only the tray icon appears.
let loginItem = null;   // platform.loginItem(), or the test's (testLoginItem)
// Errors by their code only: their message may have a path, with the user's name.
const loginItemError = (err) => err?.code || err?.name || 'unknown';

function initLoginItem() {
  try {
    loginItem = TEST_DIR ? testLoginItem(process.env.OVERLAY_TEST_LOGIN_ITEM) : platform.loginItem();
    loginItem?.update();
  } catch (err) {
    logError(`login item: ERROR ${loginItemError(err)}`);
  }
  loginItemState().then((state) => log(`login item: ${loginItemLog(state)}`));
}
// Run from the sources (npm start) it is never offered: the Settings show
// the option disabled, saying why (in test mode as the test asks).
const LOGIN_ITEM_DEVELOPMENT = TEST_DIR ? process.env.OVERLAY_TEST_LOGIN_ITEM === 'development' : !app.isPackaged;
// For the page: { enabled, approval }, { manual: true }, { development:
// true } (run from the sources) or null (not offered). get and set may be
// asynchronous (Microsoft Store version). A state that cannot be read
// leaves only the system's settings, where they can be opened.
async function loginItemState() {
  if (!loginItem) return LOGIN_ITEM_DEVELOPMENT ? { development: true } : null;
  try {
    const state = await loginItem.get();
    return state.manual ? { manual: true } : { enabled: !!state.enabled, approval: !!state.approval };
  } catch (err) {
    logError(`login item: ERROR reading the state: ${loginItemError(err)}`);
    return loginItem.openSettings ? { manual: true } : null;
  }
}
const loginItemLog = (state) => (!state ? 'unsupported' : state.development ? 'unsupported (development)' : state.manual ? 'system settings only'
  : `${state.enabled ? 'enabled' : 'disabled'}${state.approval ? ', requires approval' : ''}`);

// Read again when the page shows the option: it may have changed outside.
handle('loginItem:get', () => loginItemState());
// Applied at once, from the panel or the Settings; returns the new state.
handle('loginItem:set', async (_e, enabled) => {
  if (typeof enabled !== 'boolean' || !loginItem?.set) return loginItemState();
  try {
    await loginItem.set(enabled);
  } catch (err) {
    logError(`login item: ERROR ${enabled ? 'enabling' : 'disabling'}: ${loginItemError(err)}`);
  }
  const state = await loginItemState();
  log(`login item: ${loginItemLog(state)}`);
  return state;
});
// Then hides the overlay, which is always on top and would cover the
// system's settings; the focus stays with them, not given back to the game.
handle('loginItem:openSettings', () => {
  if (!loginItem?.openSettings) return;
  log('login item: system settings opened');
  if (TEST_DIR) loginItem.settingsOpened = (loginItem.settingsOpened ?? 0) + 1;
  else loginItem.openSettings();
  if (win.isVisible()) hideWindow('system settings', { giveFocusBack: false });
});

// Test mode: a login item kept in memory, as OVERLAY_TEST_LOGIN_ITEM says
// (see test/e2e/helpers.js): '' not offered; 'development' not offered,
// as when run from the sources; 'off' or 'on' its state;
// 'approval' turned on only after the user allows it (macOS); 'manual'
// only the system's settings (Microsoft Store version without the WinRT
// API); 'store' the startup task of the Microsoft Store version,
// asynchronous, off (turned off in the system's settings it is
// DisabledByUser); 'unreadable' a state that cannot be read.
function testLoginItem(mode) {
  if (!mode || mode === 'development') return null;
  if (mode === 'manual') return { get: () => ({ manual: true }), update() {}, openSettings() {} };
  if (mode === 'unreadable') {
    return { get: async () => { throw Object.assign(new Error('test'), { code: 'HRESULT 0x80070490' }); }, update() {}, openSettings() {} };
  }
  if (mode === 'store') {
    const item = {
      enabled: false,
      byUser: false,
      state: () => (item.enabled ? STARTUP_TASK_STATE.enabled : item.byUser ? STARTUP_TASK_STATE.disabledByUser : STARTUP_TASK_STATE.disabled),
      get: async () => startupTaskLoginItem(item.state()),
      // As RequestEnableAsync and Disable: no change once the user turned it off.
      async set(enabled) { if (!item.byUser) item.enabled = enabled; },
      fromSystem(enabled) { item.enabled = enabled; item.byUser = !enabled; },
      update() {},
      openSettings() {},
    };
    return item;
  }
  const item = {
    enabled: mode === 'on',
    get: () => ({ enabled: item.enabled, approval: mode === 'approval' && item.enabled }),
    set(enabled) { item.enabled = enabled; },
    update() {},
    openSettings() {},
  };
  return item;
}

// Memory used by the app, process by process (measured by the platform
// module, see memoryUsage in platform/index.js). For each process: its type
// (Electron's: 'Browser', 'GPU', 'Tab', 'Utility'...), the bytes, the ids of
// the webContents it hosts (the page matches them with its webviews) and
// whether it hosts the overlay's own page.
// ---------- About dialog ----------
//
// Opened from the button at the top of the Home: version, system, links to
// the project, and "Copy information" (the text below, in English, to paste
// into a bug report: versions and system only, nothing about the user).

const REPO_URL = 'https://github.com/siculo/overlay-browser';
const OS_NAMES = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
const aboutInfo = () => ({
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  os: OS_NAMES[process.platform] || process.platform,
  osVersion: process.getSystemVersion(),
  arch: process.arch,
  store: !!process.windowsStore,
});
function aboutText() {
  const i = aboutInfo();
  return [
    `Overlay Browser ${app.getVersion()}${i.store ? ' (Microsoft Store)' : ''}`,
    `Electron ${i.electron} (Chromium ${i.chrome}, Node ${i.node})`,
    `${i.os} ${i.osVersion} ${i.arch}`,
  ].join('\n');
}
// The links of the dialog, by name: the page never passes an address.
const ABOUT_LINKS = {
  repo: () => REPO_URL,
  issues: () => `${REPO_URL}/issues/new`,
  release: () => `${REPO_URL}/releases/tag/v${app.getVersion()}`,
  license: () => `${REPO_URL}/blob/main/LICENSE`,
};
handle('about:open', (_e, link) => {
  if (!Object.hasOwn(ABOUT_LINKS, link)) return;
  log(`ui: about: ${link} link opened`);
  if (!TEST_DIR) shell.openExternal(ABOUT_LINKS[link]());
});
handle('about:copy', () => {
  clipboard.writeText(aboutText());
  log('ui: about: information copied');
});

// ---------- new versions ----------
//
// The GitHub releases are checked shortly after startup and then every few
// hours (settings.checkUpdates); a newer version is shown by the page on the
// Settings page, next to the app version, and as a strip below the
// navigation bar until the user closes it (then not again for that version,
// prefs.updateDismissed). Prereleases count
// only for who uses a prerelease: a beta is told about newer betas and the
// stable version, a stable version only about stable ones. Not in the
// Microsoft Store version, which the Store updates. The request carries
// nothing about the user.

const RELEASES_API = 'https://api.github.com/repos/siculo/overlay-browser/releases?per_page=30';
const RELEASE_PAGE = `${REPO_URL}/releases/`;
const UPDATES_ENABLED = !process.windowsStore && !TEST_DIR;
const UPDATE_INTERVAL = 6 * 3600000;
let availableUpdate = null;   // { version, url } of the newest release newer than this one
let lastUpdateCheck = 0;

// The newer version for the page, or null; `dismissed`: the user closed its
// strip (it is then shown on the Settings page only).
const updateState = () => (availableUpdate && { ...availableUpdate, dismissed: availableUpdate.version === prefs?.updateDismissed });

function setAvailableUpdate(update) {
  availableUpdate = update;
  if (win && !win.isDestroyed()) win.webContents.send('update:available', updateState());
}

async function checkForUpdate() {
  if (!UPDATES_ENABLED || !prefs.settings.checkUpdates) return;
  lastUpdateCheck = Date.now();
  try {
    const res = await ownFetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) { log(`update: check failed (HTTP ${res.status})`); return; }
    const best = newestRelease(await res.json(), app.getVersion(), RELEASE_PAGE);
    if (!prefs.settings.checkUpdates) return;   // turned off while checking
    log(`update: checked, ${best ? `newer version ${best.version}${best.version === prefs.updateDismissed ? ' (notice closed)' : ''}` : 'no newer version'}`);
    setAvailableUpdate(best);
  } catch (err) {
    log(`update: check failed (${err?.name === 'TimeoutError' ? 'timeout' : err?.message || err})`);
  }
}

// First check a little after startup, then every UPDATE_INTERVAL; looked at
// every 10 minutes, so that a computer that slept checks soon after waking.
function startUpdateChecks() {
  if (!UPDATES_ENABLED) return;
  setTimeout(checkForUpdate, 10000);
  setInterval(() => { if (Date.now() - lastUpdateCheck >= UPDATE_INTERVAL) checkForUpdate(); }, 600000);
}

handle('update:open', () => {
  if (!availableUpdate) return;
  log(`ui: update ${availableUpdate.version} opened`);
  shell.openExternal(availableUpdate.url);
});
handle('update:dismiss', () => {
  if (!availableUpdate) return;
  log(`ui: update ${availableUpdate.version} notice closed`);
  prefs.updateDismissed = availableUpdate.version;
  savePrefs();
  setAvailableUpdate(availableUpdate);
});
// Shows overlay.log in the file manager (created empty if missing), e.g. to send it.
// User actions in the page (tabs, sites, lists...), see logAction in
// index.js. Only with the verbose log.
on('log:action', (_e, msg) => {
  if (typeof msg === 'string' && msg) log(`ui: ${msg.slice(0, 300)}`);
});
// Empties overlay.log. The next line writes the session line and the
// settings again (see writeLog), so the log never starts without them.
handle('log:clear', () => {
  try {
    fs.writeFileSync(logFile(), '');
  } catch (err) {
    logError(`log: cannot empty the file: ${err}`);
    return false;
  }
  sessionLogged = false;
  log('ui: log emptied');
  return true;
});
// Opens the file manager on overlay.log (not in test mode: the file is
// recorded in overlayTest.shownInFolder), then hides the overlay, which is
// always on top and would cover the file manager.
handle('log:show', () => {
  try { fs.appendFileSync(logFile(), ''); } catch { /* shown anyway */ }
  if (TEST_DIR) global.overlayTest.shownInFolder.push(logFile());
  else shell.showItemInFolder(logFile());
  if (win.isVisible()) hideWindow('log', { giveFocusBack: false });
});
// Removes the cookies of a domain (the host of the active page without
// "www.", see cookieDomain in index.js) from the session shared by all the
// site pages and their popups: those of the domain, of its subdomains and
// of its parent domains (sent to the page as well, e.g. ".example.com" for
// "wiki.example.com"). Returns how many were removed.
const DOMAIN_RE = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)*$|^\[[0-9a-f:.]+\]$/i;
handle('cookies:clear', async (_e, domain) => {
  if (typeof domain !== 'string' || !DOMAIN_RE.test(domain)) return 0;
  domain = domain.toLowerCase();
  const related = (d) => d === domain || d.endsWith(`.${domain}`) || domain.endsWith(`.${d}`);
  const cookies = session.defaultSession.cookies;
  let removed = 0;
  try {
    for (const c of await cookies.get({})) {
      const d = (c.domain ?? '').replace(/^\./, '').toLowerCase();
      if (!d || !related(d)) continue;
      await cookies.remove(`${c.secure ? 'https' : 'http'}://${d}${c.path ?? '/'}`, c.name);
      removed++;
    }
    await cookies.flushStore();
  } catch (err) {
    logError(`cookies: cannot remove: ${err}`);
  }
  return removed;
});
handle('memory:get', () => {
  const metrics = app.getAppMetrics();
  const { kind, bytes } = platform.memoryUsage(metrics);
  const contents = new Map();   // pid -> webContents ids
  for (const wc of webContents.getAllWebContents()) {
    const pid = wc.getOSProcessId();
    if (!contents.has(pid)) contents.set(pid, []);
    contents.get(pid).push(wc.id);
  }
  const uiId = win && !win.isDestroyed() ? win.webContents.id : null;
  return {
    kind,
    processes: metrics.map((m) => ({
      type: m.type,
      bytes: bytes.get(m.pid) ?? 0,
      contents: contents.get(m.pid) ?? [],
      ui: (contents.get(m.pid) ?? []).includes(uiId),
    })),
  };
});
// Memory of the app for the log: total (measured as on the Settings page,
// see memoryUsage in platform/index.js), processes and open site pages.
function memoryForLog() {
  try {
    const metrics = app.getAppMetrics();
    const { kind, bytes } = platform.memoryUsage(metrics);
    const total = metrics.reduce((n, m) => n + (bytes.get(m.pid) ?? 0), 0);
    const pages = webContents.getAllWebContents().filter((wc) => wc.getType() === 'webview').length;
    return `${Math.round(total / 1048576)} MB (${kind}), ${metrics.length} processes, ${pages} site pages open`;
  } catch (err) {
    return `not measurable (${err})`;
  }
}
// Pages loaded and closed (see logMemory in index.js), with the memory
// after the change. Only with the verbose log: measuring has a cost.
on('log:memory', (_e, msg) => {
  if (verboseLog() && typeof msg === 'string' && msg) log(`memory: ${msg.slice(0, 300)}; ${memoryForLog()}`);
});
// Changes the language and returns the new messages for the page.
handle('language:set', (_e, language) => {
  if (!isLanguageSetting(language)) return i18nState();
  log(`ui: setting language=${JSON.stringify(language)}`);
  prefs.settings.language = language;
  savePrefs();
  updateTray();
  return i18nState();
});
handle('lists:save', (_e, lists) => {
  if (!Array.isArray(lists)) return;
  prefs.lists = lists;
  savePrefs();
});
handle('lists:pin', (_e, id) => {
  prefs.pinnedList = typeof id === 'string' ? id : null;
  savePrefs();
});
handle('presets:find', (_e, exe) => (typeof exe === 'string' && exe ? findPreset(exe.toLowerCase()) : null));
handle('presets:applied', (_e, exe) => {
  if (typeof exe !== 'string' || !exe || prefs.presetsApplied.includes(exe)) return;
  prefs.presetsApplied.push(exe);
  savePrefs();
});
// A page visited in a site tab or in the Browse tab: { url, list, title,
// count } (see recordVisit in history.js), and the title a page reports.
on('history:visit', (_e, visit) => {
  if (!visit || typeof visit !== 'object') return;
  const { url, list, title, count } = visit;
  const entry = history.recordVisit(historyEntries, {
    url, list, time: Date.now(), title: typeof title === 'string' ? title : '', count: count !== false,
  });
  if (entry) scheduleHistorySave();
});
on('history:title', (_e, url, title) => {
  if (history.updateTitle(historyEntries, url, title)) scheduleHistorySave();
});
// The meta description read from a page (untrusted: cleaned by
// updateDescription).
on('history:description', (_e, url, text) => {
  if (history.updateDescription(historyEntries, url, text)) scheduleHistorySave();
});
// The favicon of a page (its address, or a data: URL): kept for its host,
// downloaded as the tabs' icons are (fetchIcon), once per address and session.
on('history:icon', async (_e, url, src) => {
  const host = history.historyHost(url);
  if (!host || typeof src !== 'string' || !history.ofHost(historyEntries, host).length) return;
  if (/^data:/i.test(src)) {
    if (history.setIcon(historyIcons, historyEntries, url, src)) scheduleHistorySave();
    return;
  }
  if (historyIconSrcs.get(host) === src && historyIcons[host]) return;
  historyIconSrcs.set(host, src);
  const icon = await fetchIcon(src);
  if (icon && history.setIcon(historyIcons, historyEntries, url, icon)) scheduleHistorySave();
});
// The History page: all the entries and the favicons, grouped and searched
// there (history.js).
handle('history:get', () => ({ entries: historyEntries, icons: historyIcons }));
// "Delete" on a page and on a site of the History page.
handle('history:remove', (_e, url) => {
  if (!history.removeEntry(historyEntries, url)) return false;
  log('history: 1 entry deleted');
  scheduleHistorySave();
  return true;
});
handle('history:removeHost', (_e, host) => {
  const count = typeof host === 'string' ? history.removeHost(historyEntries, host) : 0;
  if (!count) return 0;
  log(`history: ${count} entries of a site deleted`);
  scheduleHistorySave();
  return count;
});
// Suggestions of the address fields (see 'address suggestions' in
// index.js): the entries matching the text typed, the best first
// (suggest.js), as { url, title }. Searched here so that the page does not
// get the whole history at every key.
handle('history:suggest', (_e, text) => (typeof text === 'string' && text.length <= 2048
  ? searchHistory(historyEntries, text) : []));
// "Clear history" in the Settings: emptied in memory and on disk.
handle('history:clear', () => {
  const count = historyEntries.length;
  historyEntries = [];
  historyIcons = {};
  const saved = saveHistory();
  log(`history: cleared (${count} entries)`);
  return saved;
});
// ---------- downloads: the page's requests (see 'downloads') ----------
handle('downloads:get', () => downloadsState());
// "Change" of the download folder in the Settings: the system's folder
// dialog; returns the folder chosen, null if cancelled. The page cannot set
// another folder itself (see 'settings:set').
handle('downloads:chooseDir', async () => {
  const result = await withDialog(() => dialog.showOpenDialog(win, {
    defaultPath: downloadDir(),
    properties: ['openDirectory', 'createDirectory'],
  }));
  if (result.canceled || !result.filePaths?.[0]) return null;
  setSetting('downloadDir', result.filePaths[0]);
  return prefs.settings.downloadDir === result.filePaths[0] ? result.filePaths[0] : null;
});
// The list a download comes from, asked with 'downloads:whichList'.
on('downloads:list', (_e, id, list) => {
  const entry = findDownload(id);
  const match = downloadsLib.listMatch(list);
  if (!entry || entry.list !== undefined || match === undefined) return;
  entry.list = match;
  downloadsChanged();
});
// Which finished downloads no longer have their file (panel or history
// page opened): marked `missing`, in memory only.
handle('downloads:check', async () => {
  await Promise.all(downloadEntries.filter((e) => e.state === 'completed').map(async (e) => {
    e.missing = !(await fs.promises.access(e.path).then(() => true, () => false));
  }));
  sendDownloads();
});
handle('downloads:cancel', (_e, id) => { downloadItems.get(id)?.cancel(); });
handle('downloads:show', (_e, id) => downloadFileAction(id, false));
handle('downloads:open', (_e, id) => downloadFileAction(id, true));
// Remove from the history: never the file.
handle('downloads:remove', (_e, id) => {
  const entry = findDownload(id);
  if (!entry || entry.state === 'progressing') return;
  downloadEntries = downloadEntries.filter((e) => e !== entry);
  panelIds.delete(id);
  downloadsChanged();
});
// "Clear list" in the panel: empties the panel, the history stays (without
// history, what the panel had is forgotten). Those in progress stay.
handle('downloads:clearList', () => {
  for (const id of [...panelIds]) if (findDownload(id)?.state !== 'progressing') panelIds.delete(id);
  if (!prefs.settings.keepDownloads) {
    downloadEntries = downloadEntries.filter((e) => e.state === 'progressing' || panelIds.has(e.id));
  }
  downloadsChanged();
});
// "Clear history": all the finished downloads, in the panel too; the files stay.
handle('downloads:clearHistory', () => {
  downloadEntries = downloadEntries.filter((e) => e.state === 'progressing');
  for (const id of [...panelIds]) if (!findDownload(id)) panelIds.delete(id);
  const saved = saveDownloads();
  sendDownloads();
  log('downloads: history cleared');
  return saved;
});
handle('site:title', (_e, url) => fetchTitle(url));
handle('site:icon', (_e, url) => fetchIcon(url));

// ---------- bookmark import ----------
//
// The page lists the browsers' bookmark sources (see bookmarks.js) and
// reads one of them, or an HTML file chosen with the system's file dialog.
// The page only gets the ids of the sources: it cannot make the main
// process read other files.

let bookmarkSources = [];

// Number of bookmarks in a tree (see bookmarks.js), for the log.
const countBookmarks = (nodes) => (nodes ?? []).reduce((n, b) => n + (b.children ? countBookmarks(b.children) : 1), 0);
const sourceName = (s) => (s.profile ? `${s.browser} (${s.profile})` : s.browser);

// { sources: [{ id, browser, profile }], denied: [browser] }: denied are the
// browsers whose data the system does not let the app read.
// The browsers' data folders; in tests, those of bookmark-stores.json in the
// test's data folder, if there is one ([{ browser, engine, dir }]).
function bookmarkStores() {
  if (TEST_DIR) {
    try { return JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'bookmark-stores.json'), 'utf8')); } catch { /* none */ }
  }
  return platform.bookmarkStores();
}
// The browsers whose data folder is moved by a policy, checked once, for
// the log only (none in tests).
let browserPolicies = null;
function policiesForLog() {
  if (browserPolicies === null) {
    try { browserPolicies = TEST_DIR ? [] : platform.browserPolicies(); } catch { browserPolicies = []; }
  }
  return browserPolicies;
}
handle('bookmarks:sources', () => {
  let denied = [], empty = [], problems = [], notes = [], missing = [];
  try {
    ({ sources: bookmarkSources, denied, empty, problems, notes, missing } = bookmarks.listSources(bookmarkStores()));
  } catch (err) {
    logError(`bookmarks: cannot list the sources: ${err?.stack || err}`);
    bookmarkSources = [];
  }
  log(`bookmarks: ${bookmarkSources.length} sources found` +
    `${bookmarkSources.length ? `: ${bookmarkSources.map(sourceName).join(', ')}` : ''}`);
  if (denied.length) log(`bookmarks: no access to the data of ${denied.join(', ')}`);
  // Data folders without bookmarks to read, and what could not be read:
  // browser and reason only, no paths nor profile names.
  const browserName = (e) => `${e.browser}${e.install ? ` (${e.install})` : ''}`;
  for (const e of empty) log(`bookmarks: ${browserName(e)} data folder found, ${e.reason}`);
  for (const e of problems) log(`bookmarks: ${browserName(e)}: ${e.problem}`);
  // What the data folders have (profiles numbered, files by kind), and
  // the browsers whose data folder is not where it is looked for.
  for (const e of notes) log(`bookmarks: ${browserName(e)}: ${e.note}`);
  if (missing.length) {
    log(`bookmarks: no data folder for ${missing.map((m) => (m.program ? `${m.browser} (program found)` : m.browser)).join(', ')}`);
  }
  if (verboseLog()) {
    for (const b of policiesForLog()) log(`bookmarks: ${b} data folder moved by the UserDataDir policy`);
  }
  return {
    sources: bookmarkSources.map(({ id, browser, profile }) => ({ id, browser, profile })),
    denied,
    last: bookmarkSources.find((s) => s.file === prefs.bookmarkSource)?.id ?? null,
  };
});
handle('bookmarks:read', (_e, id) => {
  const source = bookmarkSources.find((s) => s.id === id);
  if (!source) return { error: true };
  if (prefs.bookmarkSource !== source.file) {
    prefs.bookmarkSource = source.file;
    savePrefs();
  }
  try {
    const tree = bookmarks.readSource(source);
    log(`bookmarks: read ${sourceName(source)}, ${countBookmarks(tree)} bookmarks`);
    return { tree };
  } catch (err) {
    // Neither the path nor the message of the error, which may have it.
    logError(`bookmarks: cannot read ${source.browser}: ${bookmarks.errorReason(err)}`);
    return { error: true, denied: bookmarks.isDenied(err) };
  }
});

// While a dialog of the system is open (file dialogs, confirmation of a
// link to another application) the overlay has no focus, but must not hide
// (see hideOnBlur); when it closes the overlay takes the focus back.
let dialogOpen = false;

async function withDialog(show) {
  dialogOpen = true;
  try {
    return await show();
  } finally {
    dialogOpen = false;
    if (win.isVisible()) win.focus();
  }
}

handle('bookmarks:file', async () => {
  const result = await withDialog(() => dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [
      { name: t('bookmarks.fileFilter'), extensions: ['html', 'htm'] },
      { name: t('bookmarks.allFiles'), extensions: ['*'] },
    ],
  }));
  if (result.canceled || !result.filePaths[0]) {
    log('bookmarks: file choice cancelled');
    return null;
  }
  const file = result.filePaths[0];
  try {
    const tree = bookmarks.readHtmlFile(file);
    log(`bookmarks: read file ${path.basename(file)}, ${countBookmarks(tree)} bookmarks`);
    return { name: path.basename(file), tree };
  } catch (err) {
    logError(`bookmarks: cannot read ${file}: ${err?.stack || err}`);
    return { name: path.basename(file), error: true };
  }
});

// Export: the folders chosen by the page ([{ title, sites: [{ title, url }] }])
// saved as an HTML bookmark file where the user chooses. Returns null if
// the save dialog is cancelled.
handle('bookmarks:export', async (_e, folders) => {
  const html = bookmarks.toHtml(folders);
  if (!html) return { error: true };
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const result = await withDialog(() => dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), `overlay-browser-bookmarks-${date}.html`),
    filters: [{ name: t('bookmarks.fileFilter'), extensions: ['html'] }],
  }));
  if (result.canceled || !result.filePath) return null;
  try {
    fs.writeFileSync(result.filePath, html);
    const count = folders.reduce((n, f) => n + (Array.isArray(f?.sites) ? f.sites.length : 0), 0);
    log(`ui: bookmarks exported (${folders.length} lists, ${count} bookmarks) to ${result.filePath}`);
    return { ok: true };
  } catch (err) {
    logError(`bookmarks: cannot write ${result.filePath}: ${err?.stack || err}`);
    return { error: true };
  }
});
handle('shortcut:set', (_e, accelerator) => setShortcut(String(accelerator)));
// While the user records a new combination, the current one must be
// suspended, otherwise pressing it would hide the window instead of capturing it.
handle('shortcut:suspend', (_e, suspended) => {
  log(`ui: shortcut recording ${suspended ? 'started' : 'cancelled'}`);
  hookSuspended = !!suspended;
  globalShortcut.unregisterAll();
  if (!suspended && shortcut) tryRegister(shortcut);
});

// ---------- overlay page ----------
//
// The page and its files come from a protocol of the app (overlay-page.js),
// in place of file://. It exists only in the page's own session, in memory
// (the page stores nothing): the site pages, in the default session with
// their cookies, cannot load it nor show it in a frame. A <webview> does
// not inherit this session: without a partition it uses the default one.
// The files are read with fs, which knows app.asar whatever the fuses.
const pageSession = () => session.fromPartition('overlay-page');

// Before the app is ready: 'standard' gives the page an origin (the 'self'
// of its Content-Security-Policy) and relative addresses.
protocol.registerSchemesAsPrivileged([{ scheme: PAGE_SCHEME, privileges: { standard: true, secure: true } }]);

function setupOverlayPage() {
  // Off: a session in memory would download the dictionaries again at every
  // start, for fields that hold only names and addresses.
  pageSession().setSpellCheckerEnabled(false);
  // The page has nothing to download (e.g. Alt+click on one of its links).
  pageSession().on('will-download', (event) => {
    event.preventDefault();
    logError('overlay page: download blocked');
  });
  pageSession().protocol.handle(PAGE_SCHEME, async (request) => {
    const asked = pageFile(request.url);
    if (!asked) {
      logError('overlay page: file refused, not one of the page');
      return Response.error();
    }
    try {
      const body = await fs.promises.readFile(path.join(__dirname, asked.file));
      return new Response(body, { headers: { 'content-type': asked.type } });
    } catch (err) {
      logError(`overlay page: cannot read ${asked.file} (${err?.code || 'unknown'})`);
      return Response.error();
    }
  });
}

// ---------- overlay window ----------
//
// The overlay's page has the bridge (preload.js) to the main process: the
// window must never show anything else. It never navigates (a link or a
// file dropped on it, a form, a script changing location: index.html is
// loaded by loadURL, which is not a navigation of the page, and its "#"
// links stay in the page) and opens no windows. The site pages are
// <webview>s, with their own webContents, not affected.
function protectOverlayWindow() {
  // A page that does not load leaves an empty overlay: logged as an error,
  // with the reason only.
  win.webContents.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
    if (isMainFrame) logError(`overlay page: failed to load (${description || code})`);
  });
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
    logError('overlay page: navigation blocked');
  });
  win.webContents.setWindowOpenHandler(() => {
    logError('overlay page: new window blocked');
    return { action: 'deny' };
  });
}

// ---------- startup ----------

// Single instance: two copies would compete for the shortcut (the second
// could not register it). If the app is already open, show that one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) showWindow('second instance'); });
  app.whenReady().then(start);
}

function start() {
  const install = !fs.existsSync(prefsFile());
  prefs = loadPrefs();
  initLoginItem();
  initWelcome(install);
  setupClientHints();
  setupPermissions();
  setupDownloads();
  setupOverlayPage();
  log('verbose log on');   // with the verbose log, the session line is written at startup
  loadHistoryFile();
  loadDownloadsFile();

  win = new BrowserWindow({
    ...initialBounds(),
    minWidth: MIN_SIZE.width, minHeight: MIN_SIZE.height,
    frame: false, show: false,
    ...opacityOptions(),
    ...platform.windowOptions,
    alwaysOnTop: true,
    skipTaskbar: true,   // no taskbar icon: the notification area icon is used instead
    icon: ICON_PATH,
    webPreferences: {
      webviewTag: true,
      session: pageSession(),
      preload: path.join(__dirname, 'preload.js'),
      devTools: DEV_TOOLS,
    },
  });
  win.setAlwaysOnTop(true, ...platform.topLevel);
  protectOverlayWindow();
  win.loadURL(PAGE_URL).catch(() => { /* logged by did-fail-load */ });
  win.on('blur', () => onOverlayBlur(win));
  trackBounds(win);
  win.on('maximize', sendZoomed);
  // Moved or resized: the page closes its menus and panels.
  const sendMoved = () => win.webContents.send('win:moved');
  win.on('move', sendMoved);
  win.on('resize', sendMoved);
  win.on('unmaximize', sendZoomed);
  platform.init(win);

  if (tryRegister(prefs.shortcut)) shortcut = prefs.shortcut;
  else if (tryRegister(DEFAULT_SHORTCUT)) shortcut = DEFAULT_SHORTCUT;
  if (shortcut) log(`globalShortcut: registered ${shortcut}`);
  else logError(`globalShortcut: ERROR cannot register ${prefs.shortcut} nor ${DEFAULT_SHORTCUT}`);
  // The hook uses the chosen combination anyway, even if globalShortcut
  // could not register it (e.g. already used by another application).
  setHookCombo(shortcut || prefs.shortcut);
  if (!TEST_DIR) startKeyboardHook();
  createTray();
  startUpdateChecks();
}
// Errors and crashes, so that an overlay that disappears leaves a trace.
process.on('uncaughtException', (err) => logError(`ERROR uncaught: ${err?.stack || err}`));
process.on('unhandledRejection', (err) => logError(`ERROR unhandled rejection: ${err?.stack || err}`));
// A process that ends normally ('clean-exit') is not an error.
const goneLog = (details) => (details.reason === 'clean-exit' ? log : logError);
app.on('render-process-gone', (_e, contents, details) => {
  goneLog(details)(`${contentsKind(contents)} process gone (${details.reason}, exit code ${details.exitCode})`);
});
app.on('child-process-gone', (_e, details) => {
  goneLog(details)(`${details.type} process gone (${details.reason}, exit code ${details.exitCode})`);
});
app.on('web-contents-created', (_e, contents) => {
  contents.on('unresponsive', () => logError(`${contentsKind(contents)} not responding`));
  contents.on('responsive', () => logError(`${contentsKind(contents)} responding again`));
});
app.on('before-quit', () => log('quit'));

app.on('will-quit', () => {
  if (historySaveTimer) saveHistory();
  if (downloadItems.size) saveDownloads();   // those in progress are kept as failed
  globalShortcut.unregisterAll();
  try { uiohook?.uIOhook.stop(); } catch { /* already stopped */ }
});
app.on('window-all-closed', () => app.quit());

// What the UI tests reach through the main process (electronApp.evaluate):
// showing and hiding as the shortcut does, and the application to report
// as the one the overlay is opened over ({ exe, name, title }, null = none).
if (TEST_DIR) {
  global.overlayTest = {
    foregroundApp: null,
    show: () => showWindow('test'),
    hide: () => hideWindow('test'),
    openedInBrowser: [],   // addresses, see openInSystemBrowser
    shownInFolder: [],     // files, see 'log:show' and downloadFileAction
    openedFiles: [],       // files, see downloadFileAction
    platform,              // to replace what depends on the real focus
    prefs: () => prefs,
    welcome: () => welcome,   // the welcome panel shown at startup until closed
    // The test's login item (testLoginItem): its state, whether the
    // system's settings were opened.
    loginItem: () => loginItem && { enabled: loginItem.enabled ?? null, settingsOpened: loginItem.settingsOpened ?? 0 },
    // Changes it as the user would from the system's settings.
    setLoginItem: (enabled) => {
      if (loginItem.fromSystem) loginItem.fromSystem(enabled);
      else loginItem.enabled = enabled;
    },
    history: () => historyEntries,
    historyIcons: () => historyIcons,
    // Writes history.json now instead of after the delay.
    saveHistory: () => saveHistory(),
    // The downloads as kept by main.js (with their path).
    downloads: () => downloadEntries,
    // The keyboard hook's state (the hook itself is not started in tests).
    hook: () => ({ available: !!uiohook, suspended: hookSuspended, combo: hookCombo }),
    // A message to the page, as main.js sends it.
    send: (channel, ...args) => win.webContents.send(channel, ...args),
  };
}

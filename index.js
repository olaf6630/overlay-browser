const { normalizeUrl, droppedUrl, samePage, sameHost, cookieDomain, tabPageUrl } = OverlayUrls;
const $ = (id) => document.getElementById(id);
const homeBtn = $('home-btn'), tabsEl = $('tabs'), leftBtn = $('left'), rightBtn = $('right');
const home = $('home'), listsEl = $('lists'), views = $('views');
const settingsBtn = $('settings-btn'), settingsPage = $('settings'), browseBtn = $('browse-btn');
const downloadsBtn = $('downloads-btn'), downloadsPanel = $('downloads-panel'), downloadsPage = $('downloads-page');
const historyBtn = $('history-btn'), historyPage = $('history-page');

// ---------- site lists ----------
//
// Each list is { id, name, match, sites, activeTab }. `match` tells which
// application it belongs to: { exe } (executable, lowercase and without
// ".exe"), { title } (window title, when the executable is not known) or
// null (no application detected: the general list, which always exists
// and cannot be removed). `name` is the application's name, or the window
// title when the list was created (null for the general list). `activeTab`
// is the tab the list was left on: a site's id, HOME, SETTINGS, BROWSE or HISTORY.
//
// The current list, whose sites are the tabs, is the one chosen by hand
// (pinnedId) if any, otherwise the one of the application the overlay was
// opened over. A list is created only when its first site is added: until
// then the application's list is a "new" one (id null) with no sites.

let lists = [];
let pinnedId = null;                           // list chosen by hand, kept until restored
let context = { match: null, name: null };     // application the overlay was opened over
const webviews = new Map();   // site id -> webview (one "tab" per site, created on first access, kept across lists)
const SETTINGS = ':settings'; // value of `active` for the Settings page
const HOME = ':home';         // a list's `activeTab` when it was left on the Home (`active` null)
const BROWSE = ':browse';     // value of `active` for the free browsing tab (one for all lists)
const DOWNLOADS = ':downloads'; // value of `active` for the download history page (not a tab, never a list's `activeTab`)
const HISTORY = ':history';   // value of `active` for the History page
let active = null;            // id of the active site, null = Home, SETTINGS = Settings, BROWSE = free browsing, HISTORY = History
// Whether a tab shows a page (webview): the sites and the free browsing tab.
const isSite = (id) => id !== null && id !== SETTINGS && id !== DOWNLOADS && id !== HISTORY;
let editing = null;           // id of the site being edited on the Home page
const expanded = new Set();   // ids of the other lists opened on the Home page
const collapsed = new Set();  // keys (listKey) of the lists closed on the Home page while current
let listError = null;         // { key, msg }: error shown under a list (invalid address)
const drafts = new Map();     // input key -> text being typed, kept when the Home is rendered again
let focusKey = null;          // input to focus after the next render

function contextOf(app) {
  const exe = app?.exe?.toLowerCase().replace(/\.exe$/, '');
  if (exe) return { match: { exe }, name: app.name || app.title || app.exe };
  if (app?.title) return { match: { title: app.title }, name: app.title };
  return { match: null, name: null };
}
const sameMatch = (a, b) => (a?.exe ?? null) === (b?.exe ?? null) && (a?.title ?? null) === (b?.title ?? null);

const listKey = (l) => l.id ?? 'new';
const listName = (l) => l.name || l.match?.exe || l.match?.title || t('lists.general');
const contextList = () => lists.find((l) => sameMatch(l.match, context.match)) ??
  { id: null, name: context.name, match: context.match, sites: [], activeTab: null };
const pinnedList = () => (pinnedId && lists.find((l) => l.id === pinnedId)) || null;
const currentList = () => pinnedList() || contextList();
const listOfSite = (id) => lists.find((l) => l.sites.some((s) => s.id === id));
const findSite = (id) => listOfSite(id)?.sites.find((s) => s.id === id);

// ---------- log of the user's actions ----------
//
// Written by main.js in overlay.log with the verbose log only. Nothing
// about the browsing: never addresses or page titles; a list is named by
// its application, a site by its position in its list.
const logAction = (msg) => window.overlay.logAction(msg);
// The same, followed by the memory used by the app after the event.
const logMemory = (msg) => window.overlay.logMemory(msg);
const listRef = (l) => (!l ? 'no list' : !l.match ? 'general list'
  : l.match.exe ? `list of ${l.match.exe}` : 'list of a window');
function siteRef(id) {
  const l = listOfSite(id);
  if (!l) return 'site';
  return `site ${l.sites.findIndex((s) => s.id === id) + 1}/${l.sites.length} of ${listRef(l)}`;
}
const tabRef = (id) => (id === null ? 'Home' : id === SETTINGS ? 'Settings' : id === BROWSE ? 'Browse'
  : id === DOWNLOADS ? 'Downloads' : id === HISTORY ? 'History' : siteRef(id));
const save = () => window.overlay.saveLists(lists);

// Lists created before the application's name was detected are named
// after the window title they were created from (e.g. IntelliJ's project):
// they take the application's name, once known. The names of the
// predefined lists are kept.
function renameContextList(app) {
  const l = contextList();
  if (!l.id || !app?.name || l.name === app.name || presetsApplied.has(l.match?.exe)) return;
  l.name = app.name;
  save();
}

// Turns a new list into a real one (when its first site is added).
function materialize(l) {
  if (!l.id) {
    l.id = crypto.randomUUID();
    lists.push(l);
  }
  return l;
}

function setPinned(id) {
  logAction(id ? `list chosen by hand: ${listRef(lists.find((l) => l.id === id))}` : 'list chosen by hand restored');
  pinnedId = id;
  window.overlay.pinList(id);
}

// ---------- utilities ----------

const siteName = (site) => site.title || new URL(site.url).hostname;

function showError(msg, l) { listError = msg ? { key: listKey(l), msg } : null; }

// Fetches the title from the page; if that fails the host name is kept.
async function resolveTitle(site) {
  const url = site.url;
  const title = await window.overlay.fetchTitle(url);
  if (title && site.url === url && findSite(site.id)) {
    site.title = title;
    save();
    render();
  }
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(text, onclick, type = 'button') {
  const b = el('button', null, text);
  b.type = type;
  if (onclick) b.onclick = (e) => { e.stopPropagation(); onclick(e); };
  return b;
}

// ---------- menus and panels ----------
//
// The "..." menu, the downloads panel and the zoom button's menu, each
// opened by its button: one open at a time. Closed by the code that opened
// it, a click elsewhere, Esc (the focus back to the button), the window
// losing the focus, moved or resized (see 'win:moved'), a tab change and
// when the overlay hides. While one is open the bars are not drag regions,
// where the page gets no click: a click on them closes it too.
let openPopup = null;

// `panel`: the menu or panel; `opener`: its button; `below`: placed under
// the button, aligned to its right (otherwise placed by the style sheet).
function makePopup(panel, opener, { below = false } = {}) {
  const p = {
    get isOpen() { return !panel.hidden; },
    contains: (target) => panel.contains(target) || opener.contains(target),
    opener,
    open() {
      if (openPopup && openPopup !== p) openPopup.close();
      if (below) {
        const { bottom, right } = opener.getBoundingClientRect();
        panel.style.top = `${bottom + 4}px`;
        panel.style.right = `${Math.max(6, window.innerWidth - right)}px`;
      }
      panel.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      document.body.classList.add('popup-open');
      openPopup = p;
    },
    close() {
      if (panel.hidden) return;
      panel.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      if (openPopup !== p) return;
      openPopup = null;
      document.body.classList.remove('popup-open');
    },
  };
  return p;
}

const closePopup = () => openPopup?.close();
document.addEventListener('mousedown', (e) => {
  if (openPopup && !openPopup.contains(e.target)) closePopup();
});
window.addEventListener('blur', closePopup);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !openPopup || closeDialog) return;
  e.preventDefault();
  const { opener } = openPopup;
  closePopup();
  opener.focus();
});

// Input whose text survives the Home being rendered again (see renderHome).
function draftInput(key, initial) {
  const input = el('input');
  input.dataset.key = key;
  input.value = drafts.has(key) ? drafts.get(key) : initial;
  input.oninput = () => drafts.set(key, input.value);
  return input;
}

// ---------- tab / webview ----------

// `id`: a site's id or BROWSE. `url`: the page to load if the webview is
// created (default: the last page visited if its page was closed for
// being unused, see unloadPage, otherwise the site's address, or the start
// page for the free browsing tab). Returns null if there is nothing to load
// (free browsing tab without a start page).
function getWebview(id, url = lastUrls.get(id) ?? (id === BROWSE ? browseStart : findSite(id)?.url)) {
  let wv = webviews.get(id);
  if (!wv) {
    if (!url) return null;
    lastUrls.delete(id);
    wv = document.createElement('webview');
    // Windows opened by the site (logins, target=_blank): see 'site popups' in main.js.
    wv.setAttribute('allowpopups', '');
    wv.src = url;
    wv.style.display = 'none';
    // The site's name follows the title of its page, as a browser tab
    // does (e.g. a document renamed in its editor), while the page is the
    // site's own address (samePage); the pages reached from it do not
    // rename it. Also for the sites that set the title via JavaScript,
    // whose title could not be read from the address: the first one the
    // page reports.
    // The id is looked up at every event: a page of the free browsing tab
    // or of a site becomes another site's when it is pinned (see pinPage).
    const idOf = () => { for (const [k, v] of webviews) if (v === wv) return k; return null; };
    // First load of the page: its process now exists and is counted.
    const createdAt = Date.now();
    wv.addEventListener('did-finish-load', () => {
      if (webviews.get(idOf()) === wv) logMemory(`page loaded in ${Date.now() - createdAt} ms: ${tabRef(idOf())}`);
    }, { once: true });
    wv.addEventListener('page-title-updated', (e) => {
      const s = findSite(idOf());
      if (!s || !e.title || s.title === e.title) return;
      let url = '';
      try { url = wv.getURL(); } catch { /* not ready yet */ }
      if (s.title && !samePage(url, s.url)) return;
      s.title = e.title;
      save();
      render();
    });
    // The tab's icon: the page's favicon, with the same rule as the title
    // (the site's own address; the first one reported if it has none
    // yet). Downloaded by main.js and kept in the prefs as a data: URL
    // (`icon`; `iconSrc`: its address), so the tab has it before its page
    // loads and whatever the site's cross-origin headers (see fetchIcon in
    // main.js). The last one seen is kept on the webview for pinPage.
    wv.addEventListener('page-favicon-updated', (e) => {
      const src = e.favicons?.find((f) => /^(https?|data):/i.test(f)) ?? null;
      wv.dataset.favicon = src ?? '';
      let page = '';
      try { page = wv.getURL(); } catch { /* not ready yet */ }
      if (src && /^https?:/i.test(page)) window.overlay.historyIcon(page, src);
      const s = findSite(idOf());
      if (!s || !src || s.iconSrc === src) return;
      let url = '';
      try { url = wv.getURL(); } catch { /* not ready yet */ }
      if (s.icon && !samePage(url, s.url)) return;
      setSiteIcon(s, src);
    });
    // Browsing history (main.js, history.js): each page visited, with the
    // list of the tab (the current list for the Browse tab). A navigation
    // within the page is a visit unless it stays on the same page (only
    // the fragment changes).
    let visited = null;   // key of the last page recorded
    const recordVisit = (url, inPage) => {
      const id = idOf();
      const l = id === BROWSE ? currentList() : listOfSite(id);
      if (!l || !/^https?:/i.test(url ?? '')) return;
      const key = OverlayUrls.pageKey(url);
      let title = '';
      if (inPage) try { title = wv.getTitle(); } catch { /* not ready yet */ }
      window.overlay.historyVisit({ url, list: l.match, title, count: !(inPage && key === visited) });
      visited = key;
    };
    wv.addEventListener('did-navigate', (e) => recordVisit(e.url, false));
    wv.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) recordVisit(e.url, true); });
    wv.addEventListener('page-title-updated', (e) => {
      let url = '';
      try { url = wv.getURL(); } catch { return; }
      if (e.title) window.overlay.historyTitle(url, e.title);
    });
    // The page's description, for the search of the History page: read in
    // the page once it has loaded, and after an in-page navigation. The
    // result is the site's to choose (main.js keeps only a short string);
    // dropped if the page changed meanwhile.
    const readDescription = async () => {
      let url = '';
      try { url = wv.getURL(); } catch { return; }
      if (!/^https?:/i.test(url)) return;
      let text;
      try { text = await wv.executeJavaScript(DESCRIPTION_SCRIPT); } catch { return; }
      let now = '';
      try { now = wv.getURL(); } catch { return; }
      if (now === url && typeof text === 'string') window.overlay.historyDescription(url, text);
    };
    wv.addEventListener('did-stop-loading', readDescription);
    wv.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) readDescription(); });
    // History changes on every navigation: update Back/Forward (and the address).
    for (const ev of ['dom-ready', 'did-navigate', 'did-navigate-in-page', 'did-stop-loading']) {
      wv.addEventListener(ev, () => { if (active === idOf()) updateNav(ev !== 'did-stop-loading'); });
    }
    views.append(wv);
    webviews.set(id, wv);
  }
  return wv;
}

// Reads the page's <meta name="description">, or og:description when it has
// none (see readDescription in getWebview).
const DESCRIPTION_SCRIPT = `(() => {
  const content = (selector) => { const m = document.querySelector(selector); return m ? String(m.content || '') : ''; };
  return content('meta[name="description" i]') || content('meta[property="og:description" i]') || content('meta[name="og:description" i]');
})()`;

// Gives the site the favicon at `src` (see page-favicon-updated in
// getWebview); kept as it was if it cannot be downloaded.
async function setSiteIcon(site, src) {
  const icon = /^data:image\//i.test(src) ? src : await window.overlay.fetchIcon(src);
  if (!icon || !findSite(site.id)) return;
  site.icon = icon;
  site.iconSrc = src;
  save();
  renderTabs();
}

function closeWebview(id) {
  webviews.get(id)?.remove();
  webviews.delete(id);
  idleSince.delete(id);
  lastUrls.delete(id);
}

function activate(id) {
  if (id !== SETTINGS) cancelCapture();
  if (id !== active) logAction(`tab ${tabRef(id)}`);
  closePopup();
  closeSuggest();
  // The list's last tab: a site, the Home or the Settings page (not the
  // download history page, opened on demand).
  const cur = currentList();
  const tab = id ?? HOME;
  if (cur.id && cur.activeTab !== tab && id !== DOWNLOADS) { cur.activeTab = tab; save(); }
  active = id;
  watchMemory(id === SETTINGS);
  if (isSite(id)) getWebview(id);
  home.hidden = id !== null;
  settingsPage.hidden = id !== SETTINGS;
  downloadsPage.hidden = id !== DOWNLOADS;
  historyPage.hidden = id !== HISTORY;
  if (id === HISTORY) loadHistoryPage();
  if (id === DOWNLOADS) { renderDownloadsPage(); window.overlay.checkDownloads(); }
  if (id === SETTINGS) refreshLoginItem();
  views.hidden = !isSite(id);
  for (const [wid, wv] of webviews) wv.style.display = wid === id ? 'flex' : 'none';
  browseEmpty.hidden = !(id === BROWSE && !webviews.has(BROWSE));
  if (!browseEmpty.hidden) renderBrowseSuggest();
  markIdle();
  renderTabs();
  updateNav(true);
  // A bar button clicked earlier (Home, Browse, Settings) would keep the
  // focus, and its focus ring would show on a tab no longer active when
  // the tab changes by itself (overlay shown over another application).
  if (document.activeElement?.closest('#bar')) document.activeElement.blur();
  // Free browsing tab with no page: the address is typed right away.
  if (id === BROWSE && !webviews.has(BROWSE)) navUrl.focus();
}

// At startup and after the current list has changed (another application,
// a list chosen or restored): shows the current list on its last tab, the
// Home, the Settings page or a site, whose page is opened again if it was
// closed (see below). If the list has no last tab (or its site was
// removed), on its first tab; the Home if the list has no sites.
// `home`: stays on the Home instead (list chosen or restored from the
// Home, where the click was made).
function showCurrentList({ home = false } = {}) {
  const cur = currentList();
  const last = cur.activeTab;
  let id;
  if (home || last === HOME) id = null;
  else if (last === SETTINGS || last === BROWSE || last === HISTORY) id = last;
  else if (cur.sites.some((s) => s.id === last)) id = last;
  else id = cur.sites[0]?.id ?? null;
  logAction(`current list: ${listRef(cur)}${pinnedId ? ' (chosen by hand)' : ''}, ${cur.sites.length} sites`);
  activate(id);
  render();
  sweepPages();
}

// ---------- closing the pages not in use ----------
//
// A page (webview) is in use while it is the active tab of the visible
// overlay. Each of the others (other tabs, pages of the other lists, all
// of them while the overlay is hidden) is closed after some minutes
// without use (`unloadAfter`, Settings), whatever its list. Going back to
// it before then finds it as it was; after, its tab loads again the last
// page visited (without the history). With `keepPages` (Settings) none is
// closed but by hand.

const idleSince = new Map();   // site id -> since when its page is not in use
const lastUrls = new Map();    // site id -> last page visited, for the pages closed by unloadPage
let unloadAfter = 30;          // minutes
let keepPages = false;         // never close the pages not in use
let overlayVisible = false;    // the window starts hidden (see main.js)

const inUse = (id) => overlayVisible && id === active;
const unloadDelay = () => unloadAfter * 60000;

// Starts the time of the pages that have just stopped being in use, and
// stops the one of the page in use.
function markIdle() {
  const now = Date.now();
  for (const id of webviews.keys()) {
    if (inUse(id)) idleSince.delete(id);
    else if (!idleSince.has(id)) idleSince.set(id, now);
  }
}

// Closes the page of a site, remembering where it was. `byHand`: by the
// user (see closePages) instead of after the delay.
function unloadPage(id, byHand = false) {
  let url = null;
  try { url = webviews.get(id)?.getURL(); } catch { /* not ready yet */ }
  logAction(byHand ? `page closed by hand: ${tabRef(id)}` : `page closed after ${unloadAfter} min without use: ${tabRef(id)}`);
  closeWebview(id);
  if (url && /^https?:/i.test(url)) lastUrls.set(id, url);
}

// Closes pages by hand (Settings page, memory section, and context menu of
// the tabs): like after the delay, their tab loads again the last page
// visited. The page in use is not closed (on the Settings page none is).
function closePages(ids) {
  ids = ids.filter((id) => webviews.has(id) && !inUse(id));
  if (!ids.length) return;
  for (const id of ids) unloadPage(id, true);
  renderMemory();
  setTimeout(() => logMemory(`${ids.length} pages closed by hand`), 2000);
  // The processes take a moment to end: measured again a little later.
  setTimeout(updateMemory, 800);
}

function sweepPages() {
  markIdle();
  if (keepPages) return;
  const now = Date.now();
  let closed = 0;
  for (const [id, since] of [...idleSince]) {
    if (now - since >= unloadDelay()) { unloadPage(id); closed++; }
  }
  // Measured a little later: the pages' processes take a moment to end.
  if (closed) setTimeout(() => logMemory(`${closed} pages closed after ${unloadAfter} min without use`), 2000);
}
// The time also runs while the overlay is hidden (timers of a hidden
// window may be slowed down to once a minute: the delay is approximate).
setInterval(sweepPages, 30000);

window.overlay.onVisible((visible) => {
  overlayVisible = visible;
  if (!visible) { closePopup(); closeSuggest(); }
  // Files of the downloads deleted or moved while the overlay was hidden.
  if (visible && (active === DOWNLOADS || !downloadsPanel.hidden)) window.overlay.checkDownloads();
  // Pages visited meanwhile (by a site on its own), times to update.
  if (visible && active === HISTORY) loadHistoryPage();
  // Start at login changed from the system's settings meanwhile.
  if (visible && (active === SETTINGS || (!welcomePanel.hidden && welcomeSteps[welcomeStep]?.id === 'startAtLogin'))) refreshLoginItem();
  sweepPages();
  // The page of the active tab was closed while the overlay was hidden:
  // it is opened again.
  if (visible && isSite(active) && !webviews.has(active)) activate(active);
});

// Minutes left before the page of a site is closed, null if it is in use
// or the pages are kept.
function minutesToUnload(id) {
  if (keepPages) return null;
  const since = idleSince.get(id);
  if (since === undefined) return null;
  return Math.max(1, Math.ceil((since + unloadDelay() - Date.now()) / 60000));
}

// Settings: the "never" checkbox and the delay's slider.
const keepPagesInput = $('opt-keep-pages');
const unloadInput = $('opt-unload'), unloadValue = $('opt-unload-value');

function setKeepPages(keep) {
  // Turned off: the time of the pages not in use starts again now, so
  // those unused for longer than the delay are not all closed at once.
  if (keepPages && !keep) {
    const now = Date.now();
    for (const id of idleSince.keys()) idleSince.set(id, now);
  }
  keepPages = keep;
  keepPagesInput.checked = keep;
  unloadInput.disabled = keep;
}

function showUnloadAfter() {
  unloadValue.textContent = t('settings.minutes', { count: unloadAfter });
}

function initUnload(range, settings) {
  unloadAfter = settings.unloadAfter;
  setKeepPages(settings.keepPages);
  keepPagesInput.onchange = () => {
    setKeepPages(keepPagesInput.checked);
    window.overlay.setSetting('keepPages', keepPages);
    renderMemory();
  };
  unloadInput.min = range.min;
  unloadInput.max = range.max;
  unloadInput.value = unloadAfter;
  unloadInput.oninput = () => {
    unloadAfter = Number(unloadInput.value);
    showUnloadAfter();
    window.overlay.setSetting('unloadAfter', unloadAfter);
    renderMemory();
  };
  showUnloadAfter();
}

// ---------- navigation ----------

const navEl = $('nav'), navBack = $('nav-back'), navForward = $('nav-forward');
const navSite = $('nav-site'), navReload = $('nav-reload'), navUrl = $('nav-url'), navPin = $('nav-pin');
const navMore = $('nav-more'), navMenu = $('nav-menu'), navCookies = $('nav-cookies');
const navZoom = $('nav-zoom'), navZoomOut = $('nav-zoom-out'), navZoomReset = $('nav-zoom-reset'), navZoomIn = $('nav-zoom-in');
const ZOOM_STEPS = [50, 67, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
const browseEmpty = $('browse-empty');
let browseStart = '';   // start page of the free browsing tab (settings.browseStart), '' = none

// The address field shows the page's address in every tab with a page,
// and can be edited in all of them (see navUrl.onkeydown). `showUrl`: update it
// even while it has the focus (otherwise left alone, so as not to replace
// what the user is typing), after a navigation or a tab change.
function updateNav(showUrl = false) {
  navEl.hidden = !isSite(active);
  const wv = isSite(active) ? webviews.get(active) : null;
  // canGoBack/canGoForward/getURL throw until the webview is ready.
  let back = false, forward = false, url = '';
  try { back = wv.canGoBack(); forward = wv.canGoForward(); } catch { /* not ready yet */ }
  try { url = wv.getURL(); } catch { url = wv?.src ?? ''; }
  navBack.disabled = !back;
  navForward.disabled = !forward;
  const browse = active === BROWSE;
  navUrl.hidden = !isSite(active);
  navUrl.placeholder = searchName() ? t('nav.addressWith', { engine: searchName() }) : t('nav.address');
  navPin.hidden = !isSite(active);
  navMore.hidden = !isSite(active);
  navCookies.disabled = !cookieDomain(url);
  navCookies.textContent = cookieDomain(url) ? t('nav.cookiesOf', { domain: cookieDomain(url) }) : t('nav.cookies');
  if (!navMenu.hidden) updateZoomControls();
  // In the free browsing tab, the "site home" button goes to the start
  // page, or without one back to the empty page (disabled while on it).
  navSite.disabled = browse && !browseStart && !wv;
  navReload.disabled = !wv;
  // A page that is already a tab of the list (the tab itself, on its
  // address, or another one) cannot be pinned: another tab is highlighted.
  // Also after the in-page navigations (history.pushState), with which
  // many sites change page without loading it.
  const match = isSite(active) ? pageMatch(url) : null;
  navPin.disabled = !/^https?:/i.test(url) || !!match;
  navPin.title = match ? t('nav.pinned', { name: siteName(match) }) : t('nav.pinTitle');
  markMatch(match && match.id !== active ? match.id : null);
  if (showUrl || document.activeElement !== navUrl) {
    const shown = /^https?:/i.test(url) ? url : '';
    // What was typed is replaced: its suggestions go with it.
    if (suggestField?.input === navUrl && navUrl.value !== shown) closeSuggest();
    navUrl.value = shown;
    navUrl.classList.remove('invalid');
  }
}

// Search engines of the free browsing tab (settings.searchEngine: the
// names are validated in main.js, SEARCH_ENGINES): `%s` is replaced by the
// encoded text. 'custom' uses the address in settings.searchCustom; while
// it has none, Google is used.
const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=%s' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
};
let searchEngine = 'google', searchCustom = '';

const searchTemplate = () => searchEngine === 'custom'
  ? searchCustom || SEARCH_ENGINES.google.url
  : (SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.google).url;
// Name shown in the field, null for a custom engine.
const searchName = () => searchEngine === 'custom' ? (searchCustom ? null : SEARCH_ENGINES.google.name)
  : (SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.google).name;

// What is typed in the field of the free browsing tab: an address (with a
// scheme, or without spaces and with a host such as "example.com",
// "localhost:8080" or an IP address), otherwise a search. Returns the page
// to open, null if there is nothing to open (empty, or an invalid address
// with a scheme). See urls.js.
function addressOrSearch(raw) { return OverlayUrls.addressOrSearch(raw, searchTemplate()); }

// The current list's site whose address is the page's (the active tab's
// own site first), or null. Ignored: http/https, "www.", the final "/" of
// the path and the fragment (#...).
function pageMatch(url) {
  const key = OverlayUrls.pageKey;
  const page = key(url);
  if (!page) return null;
  const own = findSite(active);
  if (own && key(own.url) === page) return own;
  return currentList().sites.find((s) => key(s.url) === page) || null;
}


// Highlights the tab of the site `id` (null: none), scrolling to it.
let matchId = null;
function markMatch(id) {
  if (id !== matchId) {
    matchId = id;
    if (id) tabOf(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  for (const tab of tabsEl.children) tab.classList.toggle('match', !!id && tab.dataset.id === id);
}

// Opens an address in the free browsing tab.
function browseTo(url) {
  const wv = webviews.get(BROWSE);
  // loadURL throws until the page is ready (e.g. the start page still loading).
  if (wv) { try { wv.loadURL(url); } catch { wv.src = url; } } else getWebview(BROWSE, url);
  activate(BROWSE);
}

// Empty page of the free browsing tab: the name of the current list's
// application as an example ("Try for example: <name>"), searched with the chosen engine when
// clicked. None for the general list.
const browseSuggest = $('browse-suggest');
function renderBrowseSuggest() {
  const cur = currentList();
  const name = cur.match ? listName(cur) : null;
  $('browse-example').hidden = !name;
  browseSuggest.textContent = name ?? '';
  browseSuggest.title = name ? t('browse.suggestTitle', { name }) : '';
}
browseSuggest.onclick = (e) => {
  e.preventDefault();
  const text = browseSuggest.textContent;
  if (!text) return;
  logAction('Browse: search suggestion');
  browseTo(searchTemplate().replaceAll('%s', encodeURIComponent(text)));
  webviews.get(BROWSE)?.focus();
};

// ---------- links dropped on the overlay's pages ----------
//
// A link dragged onto the empty page of the Browse tab opens there; onto
// the Bookmarks page it is offered as a new bookmark of the current list.
// Only http(s) addresses (droppedUrl, urls.js). Files, drops on the
// Settings and on the bars keep the default, a navigation of the window
// that main.js blocks; the fields keep theirs (the text is inserted). The
// site pages are <webview>s: they get their own drops.
function dropZone(e) {
  const target = e.target;
  if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable]')) return null;
  const zone = target.closest('#home, #browse-empty');
  if (!zone || zone.hidden || (zone === home && active !== null)) return null;
  // Not refused when it also has files: Firefox drags a link with a file
  // too (an internet shortcut, for a drop on the desktop). A dragged file
  // alone has no address (Windows) or a file: one, refused at the drop.
  const types = e.dataTransfer?.types ?? [];
  if (!(types.includes('text/uri-list') || types.includes('text/plain'))) return null;
  return zone;
}
let dropOver = null;   // zone highlighted while a link is dragged over it
function highlightDrop(zone) {
  if (zone === dropOver) return;
  dropOver?.classList.remove('drop-over');
  zone?.classList.add('drop-over');
  dropOver = zone;
}
document.addEventListener('dragover', (e) => {
  const zone = dropZone(e);
  highlightDrop(zone);
  if (zone) e.preventDefault();
});
// Out of the window (no element entered): the highlight goes.
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) highlightDrop(null); });
document.addEventListener('drop', (e) => {
  highlightDrop(null);
  const zone = dropZone(e);
  if (!zone) return;
  e.preventDefault();
  const url = droppedUrl(e.dataTransfer.getData('text/uri-list'), e.dataTransfer.getData('text/plain'));
  if (!url) { logAction('link dropped: not an http(s) address, ignored'); return; }
  if (zone === home) { dropOnHome(url); return; }
  logAction('link dropped: opened in Browse');
  browseTo(url);
  webviews.get(BROWSE)?.focus();
});

// On the Bookmarks page: an address that is already a bookmark of the
// current list opens its tab; otherwise, after a confirmation, it is added
// to the list and the page stays (as with its "Add" field).
async function dropOnHome(url) {
  const existing = pageMatch(url);
  if (existing) { logAction(`link dropped: Home, already ${siteRef(existing.id)}`); activate(existing.id); return; }
  const l = currentList();
  const ok = await openDialog({
    message: t('openDialog.newTab', { url, list: listName(l) }),
    okLabel: t('addDialog.ok'),
  });
  // A list not created yet is a new object at every call: it is the same
  // list if it is still for the same application.
  const cur = currentList();
  if (!ok || (cur !== l && (cur.id || l.id || !sameMatch(cur.match, l.match)))) {
    logAction('link dropped: Home, cancelled');
    return;
  }
  addSite(l, url);
}

navBack.onclick = () => webviews.get(active)?.goBack();
navForward.onclick = () => webviews.get(active)?.goForward();
navReload.onclick = () => webviews.get(active)?.reload();
navSite.onclick = () => {
  if (active === BROWSE) {
    if (browseStart) { browseTo(browseStart); return; }
    // No start page: the page is closed (with its history) and the empty
    // page shows again, with the address field ready.
    closeWebview(BROWSE);
    logAction('Browse: back to the empty page');
    activate(BROWSE);
    return;
  }
  const site = findSite(active);
  if (site) webviews.get(active)?.loadURL(site.url);
};
navUrl.onkeydown = (e) => {
  if (e.key === 'Escape') { updateNav(true); webviews.get(active)?.focus(); return; }
  if (e.key === 'Enter') openTyped(navUrl.value);
};

// What is typed in the address field (or chosen among its suggestions),
// opened in the active tab: see addressOrSearch and openInSiteTab.
function openTyped(text) {
  const url = addressOrSearch(text);
  if (!url) { navUrl.classList.add('invalid'); return; }
  if (active === BROWSE) { browseTo(url); webviews.get(BROWSE)?.focus(); return; }
  openInSiteTab(active, url);
}

// An address typed in a site's tab: on the host of its page it opens
// there; on another host (or a search) the tab would leave its site, so
// after a confirmation it opens in the free browsing tab instead, and the
// site's tab keeps its page.
async function openInSiteTab(id, url) {
  const wv = webviews.get(id);
  if (!wv) return;
  let current = '';
  try { current = wv?.getURL() ?? ''; } catch { /* not ready yet */ }
  if (sameHost(url, current || findSite(id)?.url)) {
    logAction(`address typed: ${tabRef(id)}, same site`);
    // loadURL throws until the page is ready; its promise is rejected when
    // another navigation replaces it.
    try { wv.loadURL(url).catch(() => {}); } catch { wv.src = url; }
    wv.focus();
    return;
  }
  const ok = await openDialog({
    message: t('nav.otherSiteConfirm', { host: new URL(url).host }),
    okLabel: t('nav.otherSiteOpen'),
  });
  if (!ok) { logAction(`address typed: ${tabRef(id)}, other site, cancelled`); navUrl.focus(); return; }
  logAction(`address typed: ${tabRef(id)}, other site, opened in Browse`);
  if (active === id) updateNav(true);   // the tab's field shows its page again
  browseTo(url);
  webviews.get(BROWSE)?.focus();
}
navUrl.oninput = () => navUrl.classList.remove('invalid');
navUrl.onfocus = () => navUrl.select();
navPin.onclick = pinPage;

// ---------- address suggestions ----------
//
// The address fields suggest, as the address bar of the browsers, the
// bookmarks of the lists (the current list first, then the others) and the
// pages of the history (searched by main.js: 'history:suggest') that match
// what is typed (suggest.js): the address bar, the address of the add
// dialog and the start page of the Browse tab in the Settings. One dropdown
// (#suggest) for all, under the field being typed in, with the ARIA
// combobox pattern: arrows to move, Enter or a click to choose, Esc to
// close it (then Esc does what it does in the field). Closed when the
// field loses the focus, at a tab change and when the overlay hides.
// Inline completion: when the text typed starts the host of a suggestion,
// the rest of the host follows it, selected (not while deleting).

const suggestEl = $('suggest');
let suggestField = null;   // field whose suggestions are open (see attachSuggest)
let suggestItems = [];     // the suggestions shown: { url, title, icon, site, list, source, switchTo }
let suggestIndex = -1;     // the one highlighted, -1 none
let suggestTyped = '';     // the text typed, without the inline completion
let suggestRequest = 0;    // ignores the answers of the history no longer current

// The bookmarks of the lists as candidates: the current list's first, those
// of `exclude` (a list) left out.
function siteCandidates(exclude = null) {
  const cur = currentList();
  return [cur, ...lists.filter((l) => l !== cur)]
    .filter((l) => !exclude || (l !== exclude && !(l.id && l.id === exclude.id)))
    .flatMap((l) => l.sites.map((s) => ({ url: s.url, title: siteName(s), icon: s.icon, site: s, list: l, current: l === cur })));
}

// Makes `input` an address field with suggestions. `sites()`: the bookmarks
// to suggest (siteCandidates); `hide()`: addresses not to suggest;
// `onPick(item)`: a suggestion chosen, its address already in the field;
// `switchTab`: the current list's bookmarks are offered as their tab (the
// address bar).
function attachSuggest(input, { sites, hide = () => [], onPick, switchTab = false }) {
  const field = { input, sites, hide, onPick, switchTab };
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'both');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', 'suggest');
  input.autocomplete = 'off';
  input.addEventListener('input', (e) => {
    updateSuggest(field, !e.isComposing && !(e.inputType ?? '').startsWith('delete'));
  });
  // Before the field's own handlers (capture runs first on the target):
  // the keys that act on the dropdown stop there.
  input.addEventListener('keydown', (e) => suggestKey(field, e), true);
  input.addEventListener('blur', () => { if (suggestField === field) closeSuggest(); });
}

// Suggestions for the text in the field; `complete`: with the inline
// completion. The bookmarks are shown at once, the history once main.js
// answers.
function updateSuggest(field, complete) {
  const { input } = field;
  const typed = input.value;
  suggestTyped = typed;
  const request = ++suggestRequest;
  const sites = field.sites();
  const hide = field.hide();
  const show = (history) => {
    const res = OverlaySuggest.suggest(typed, { sites, history, hide });
    renderSuggest(field, typed, res, sites);
    if (complete) completeInline(input, typed, [...res.sites, ...res.history].map((i) => i.url));
  };
  show([]);
  if (!OverlaySuggest.queryWords(typed).length) return;
  window.overlay.suggestHistory(typed).then((history) => {
    if (request === suggestRequest && document.activeElement === input) show(history);
  });
}

// The rest of the host after the text typed, selected so that the next key
// replaces it; only while the field holds just the text typed, the cursor
// at its end.
function completeInline(input, typed, urls) {
  if (input.value !== typed || input.selectionStart !== typed.length || input.selectionEnd !== typed.length) return;
  const rest = OverlaySuggest.inlineCompletion(typed, urls);
  if (!rest) return;
  input.value = typed + rest;
  input.setSelectionRange(typed.length, input.value.length, 'backward');
}

// The inline completion, if still there, taken away.
function removeCompletion(input) {
  if (input.value !== suggestTyped && input.value.startsWith(suggestTyped) &&
      input.selectionStart === suggestTyped.length && input.selectionEnd === input.value.length) {
    input.value = suggestTyped;
  }
}

// `text` with the parts matching the words in <mark>.
function markedText(text, words) {
  const frag = document.createDocumentFragment();
  let at = 0;
  for (const [start, end] of OverlaySuggest.highlights(text, words)) {
    if (start > at) frag.append(text.slice(at, start));
    frag.append(el('mark', null, text.slice(start, end)));
    at = end;
  }
  if (at < text.length) frag.append(text.slice(at));
  return frag;
}

// The favicon of a suggestion: its bookmark's, otherwise that of a bookmark
// on the same host, if any.
function suggestIcon(item, sites) {
  if (item.icon) return item.icon;
  return sites.find((s) => s.icon && sameHost(s.url, item.url))?.icon ?? null;
}

function renderSuggest(field, typed, res, sites) {
  const { input } = field;
  const words = OverlaySuggest.queryWords(typed);
  const highlighted = suggestItems[suggestIndex]?.url;
  const cur = currentList();
  const groups = [
    { label: t('suggest.list', { list: listName(cur) }), items: res.sites.filter((s) => s.current), source: 'bookmark' },
    { label: t('suggest.otherLists'), items: res.sites.filter((s) => !s.current), source: 'bookmark' },
    { label: t('suggest.history'), items: res.history, source: 'history' },
  ];
  suggestItems = [];
  suggestEl.replaceChildren();
  for (const [g, { label, items, source }] of groups.entries()) {
    if (!items.length) continue;
    const box = el('div', 'suggest-group');
    box.setAttribute('role', 'group');
    const head = el('div', 'suggest-head', label);
    head.setAttribute('aria-hidden', 'true');   // the group's name, through aria-labelledby
    head.id = `suggest-group-${g}`;
    box.setAttribute('aria-labelledby', head.id);
    box.append(head);
    for (const candidate of items) {
      const item = { ...candidate, source, switchTo: field.switchTab && !!candidate.current && candidate.site.id !== active };
      const index = suggestItems.push(item) - 1;
      const row = el('div', 'suggest-item');
      row.id = `suggest-${index}`;
      row.setAttribute('role', 'option');
      row.dataset.index = index;
      const icon = suggestIcon(item, sites);
      const img = el(icon ? 'img' : 'span', 'suggest-icon');
      if (icon) { img.src = icon; img.alt = ''; }
      const text = el('div', 'suggest-text');
      const address = OverlaySuggest.displayUrl(item.url);
      const name = el('span', 'suggest-name');
      name.append(markedText(item.title || address, words));
      const url = el('span', 'suggest-url');
      url.append(markedText(address, words));
      text.append(name, url);
      row.append(img, text);
      if (item.switchTo) row.append(el('span', 'suggest-tag', t('suggest.switchTab')));
      else if (item.list && !item.current) row.append(el('span', 'suggest-list', listName(item.list)));
      box.append(row);
    }
    suggestEl.append(box);
  }
  suggestIndex = suggestItems.findIndex((i) => i.url === highlighted);
  // None (yet: the history may still answer).
  if (!suggestItems.length) { hideSuggest(); return; }
  suggestField = field;
  suggestEl.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  placeSuggest(input);
  highlightSuggest();
}

// Under the field, as wide as it (at least 320 px), within the window.
function placeSuggest(input) {
  const r = input.getBoundingClientRect();
  const width = Math.min(Math.max(r.width, 320), window.innerWidth - 16);
  suggestEl.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`;
  suggestEl.style.top = `${r.bottom + 2}px`;
  suggestEl.style.width = `${width}px`;
  suggestEl.style.maxHeight = `${Math.max(120, window.innerHeight - r.bottom - 10)}px`;
}

function highlightSuggest() {
  for (const row of suggestEl.querySelectorAll('.suggest-item')) {
    const on = Number(row.dataset.index) === suggestIndex;
    row.setAttribute('aria-selected', on);
    if (on) row.scrollIntoView({ block: 'nearest' });
  }
  if (suggestIndex >= 0) suggestField?.input.setAttribute('aria-activedescendant', `suggest-${suggestIndex}`);
  else suggestField?.input.removeAttribute('aria-activedescendant');
}

// Closes the dropdown; the answer of the history still awaited is ignored.
function closeSuggest() {
  suggestRequest++;
  hideSuggest();
}

function hideSuggest() {
  if (suggestField) {
    suggestField.input.setAttribute('aria-expanded', 'false');
    suggestField.input.removeAttribute('aria-activedescendant');
  }
  suggestField = null;
  suggestItems = [];
  suggestIndex = -1;
  suggestEl.hidden = true;
  suggestEl.replaceChildren();
}

function suggestKey(field, e) {
  if (e.isComposing) return;
  const open = suggestField === field;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!open) {
      // Down arrow on a field with text: its suggestions.
      if (e.key === 'ArrowDown' && field.input.value.trim()) { e.preventDefault(); updateSuggest(field, false); }
      return;
    }
    e.preventDefault();
    const n = suggestItems.length;
    if (e.key === 'ArrowDown') suggestIndex = suggestIndex + 1 >= n ? -1 : suggestIndex + 1;
    else suggestIndex = suggestIndex < 0 ? n - 1 : suggestIndex - 1;
    highlightSuggest();
    return;
  }
  if (!open) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    removeCompletion(field.input);
    closeSuggest();
  } else if (e.key === 'Enter') {
    if (suggestIndex < 0) { closeSuggest(); return; }   // the field's own Enter, on the text
    e.preventDefault();
    e.stopImmediatePropagation();
    pickSuggest(suggestItems[suggestIndex]);
  } else if (e.key === 'Tab') {
    closeSuggest();
  }
}

function pickSuggest(item) {
  const field = suggestField;
  closeSuggest();
  if (!field || !item) return;
  field.input.value = item.url;
  field.onPick(item);
}

// The mouse: the field keeps the focus (no blur closing the dropdown).
suggestEl.addEventListener('mousedown', (e) => e.preventDefault());
suggestEl.addEventListener('click', (e) => {
  const row = e.target.closest('.suggest-item');
  if (row) pickSuggest(suggestItems[Number(row.dataset.index)]);
});
suggestEl.addEventListener('mousemove', (e) => {
  const row = e.target.closest('.suggest-item');
  if (row && Number(row.dataset.index) !== suggestIndex) { suggestIndex = Number(row.dataset.index); highlightSuggest(); }
});
window.addEventListener('blur', closeSuggest);
window.addEventListener('resize', closeSuggest);
// A page scrolled (the Settings) would leave it away from its field.
// Not the dropdown's own scrolling, nor the field's (a long text).
document.addEventListener('scroll', (e) => {
  if (suggestField && e.target !== suggestEl && e.target !== suggestField.input) closeSuggest();
}, true);

attachSuggest(navUrl, {
  sites: () => siteCandidates(),
  switchTab: true,
  onPick: (item) => {
    if (item.switchTo) {
      logAction(`address suggestion: switched to ${siteRef(item.site.id)}`);
      activate(item.site.id);
      webviews.get(item.site.id)?.focus();
      return;
    }
    logAction(`address suggestion: ${item.source} opened in ${tabRef(active)}`);
    openTyped(item.url);
  },
});

// "..." menu right of the address: further operations on the active page.
// Closed by a second click and as the other menus (see 'menus and panels';
// a click in the page: the window loses the focus to the webview).
const navPopup = makePopup(navMenu, navMore);
navMore.onclick = () => {
  if (navPopup.isOpen) { navPopup.close(); return; }
  navPopup.open();
  updateNav();
};
document.addEventListener('keydown', (e) => {
  const modifier = (e.ctrlKey && !e.metaKey) || (window.overlay.isMac && e.metaKey && !e.ctrlKey);
  if (e.defaultPrevented || e.altKey || !modifier || !webviews.has(active) || closeDialog) return;
  let direction;
  if (e.key === '+' || e.key === '=') direction = 1;
  else if (e.key === '-') direction = -1;
  else if (e.key === '0') direction = 0;
  else return;
  e.preventDefault();
  zoomPage(direction);
});

function updateZoomControls() {
  let percent;
  try { percent = Math.round(webviews.get(active).getZoomFactor() * 100); }
  catch { /* no page or not attached yet */ }
  navZoom.hidden = percent === undefined;
  if (navZoom.hidden) return;
  navZoomReset.textContent = `${percent}%`;
  navZoomReset.setAttribute('aria-label', t('nav.zoomResetAt', { percent }));
}

function zoomPage(direction, contentsId = null) {
  const wv = webviews.get(active);
  if (!wv || closeDialog) return;
  try {
    if (contentsId !== null && wv.getWebContentsId() !== contentsId) return;
    const percent = Math.round(wv.getZoomFactor() * 100);
    const next = direction > 0 ? ZOOM_STEPS.find((step) => step > percent)
      : direction < 0 ? ZOOM_STEPS.findLast((step) => step < percent)
      : 100;
    if (next !== undefined && next !== percent) wv.setZoomFactor(next / 100);
  } catch { /* the page is not attached yet */ }
  if (!navMenu.hidden) updateZoomControls();
}
navZoomOut.onclick = () => zoomPage(-1);
navZoomReset.onclick = () => zoomPage(0);
navZoomIn.onclick = () => zoomPage(1);
window.overlay.onPageZoom(zoomPage);

navCookies.onclick = async () => {
  navPopup.close();
  const id = active;
  let url = '';
  try { url = webviews.get(id)?.getURL() ?? ''; } catch { /* not ready yet */ }
  const domain = cookieDomain(url);
  if (!domain) return;
  const ok = await openDialog({
    message: t('nav.cookiesConfirm', { domain }),
    okLabel: t('nav.cookiesRemove'),
    danger: true,
  });
  if (!ok) { logAction(`cookie removal cancelled: ${tabRef(id)}`); return; }
  const count = await window.overlay.clearCookies(domain);
  logAction(`cookies removed: ${tabRef(id)}, ${count} cookies`);
  // The page reloads, so it no longer uses what it had from them (e.g. the login).
  webviews.get(id)?.reload();
};

// Pins the page of the active tab: it becomes a new tab (site) of the
// current list, keeping its page and history. From the free browsing tab
// the new tab goes at the end and the free browsing tab starts again from
// its start page (or empty); from a site's tab it goes right after it, and
// that tab starts again from its site's address when it is opened.
// After a confirmation (the page may change meanwhile: it is read again).
async function pinPage() {
  const from = active;
  const wv = webviews.get(from);
  const page = () => {
    try { return { url: normalizeUrl(wv.getURL()), title: wv.getTitle() || null }; } catch { return { url: null, title: null }; }
  };
  let { url, title } = page();
  if (!url || pageMatch(url)) return;
  const ok = await openDialog({
    message: t('nav.pinConfirm', { name: title || url, list: listName(currentList()) }),
    okLabel: t('nav.pin'),
  });
  if (!ok || active !== from || webviews.get(from) !== wv) return;
  ({ url, title } = page());
  if (!url || pageMatch(url)) return;
  const site = { id: crypto.randomUUID(), url, title };
  const l = materialize(currentList());
  const at = l.sites.findIndex((s) => s.id === from);
  if (at >= 0) l.sites.splice(at + 1, 0, site); else l.sites.push(site);
  webviews.delete(from);
  idleSince.delete(from);
  lastUrls.delete(from);
  webviews.set(site.id, wv);
  save();
  logAction(`page pinned as ${siteRef(site.id)} (from ${from === BROWSE ? 'Browse' : 'a site tab'})`);
  activate(site.id);
  render();
  if (!title) resolveTitle(site);
  if (wv.dataset.favicon) setSiteIcon(site, wv.dataset.favicon);
}

// ---------- drag to reorder ----------
//
// The tabs (horizontally) and the site rows of the Home (vertically) are
// reordered by dragging them. The dragged element follows the pointer, the
// others make room (animated) when it passes their middle; `scroller`
// scrolls by itself when the pointer is near its edges. On release onDrop
// gets the new order (data-id of the elements matching `selector`). A press
// that moves less than a few pixels stays a click; after a drag the click
// is swallowed. Renders wait for the end of the drag, which renders again:
// they would replace the elements being dragged.

let dragging = false;

function makeSortable(item, selector, axis, scroller, onDrop) {
  const X = axis === 'x';
  const off = (e) => (X ? e.offsetLeft : e.offsetTop);     // layout position, without transforms
  const size = (e) => (X ? e.offsetWidth : e.offsetHeight);
  const coord = (e) => (X ? e.clientX : e.clientY);
  const scroll = () => (X ? scroller.scrollLeft : scroller.scrollTop);
  const shift = (d) => (d ? (X ? `translateX(${d}px)` : `translateY(${d}px)`) : '');

  item.addEventListener('pointerdown', (down) => {
    // On macOS Ctrl+click is the right click (context menu of the tabs).
    if (down.button !== 0 || (window.overlay.isMac && down.ctrlKey) || dragging || down.target.closest('button, input, .close')) return;
    const container = item.parentElement;
    const items = () => [...container.children].filter((c) => c.matches(selector));
    const start = coord(down), startOff = off(item), startScroll = scroll();
    let pointer = start, started = false, frame = 0;

    // A sibling moved by the reordering slides from where it was.
    const slide = (sib, from) => {
      sib.style.transition = 'none';
      sib.style.transform = shift(from - off(sib));
      void sib.offsetWidth;
      sib.style.transition = 'transform 150ms ease';
      sib.style.transform = '';
    };

    const update = () => {
      // Scrolls when the pointer is near the edges.
      const r = scroller.getBoundingClientRect();
      const edge = 30, speed = 8;
      const dir = pointer < (X ? r.left : r.top) + edge ? -1 : pointer > (X ? r.right : r.bottom) - edge ? 1 : 0;
      if (dir) scroller.scrollBy({ [X ? 'left' : 'top']: dir * speed, behavior: 'instant' });
      // Where the element should be, kept between the first and the last one.
      let all = items();
      const min = Math.min(...all.map(off));
      const max = Math.max(...all.map((c) => off(c) + size(c))) - size(item);
      const pos = Math.max(min, Math.min(max, startOff + pointer - start + scroll() - startScroll));
      // The siblings are moved, not the element: taking it out of the page,
      // even for a moment, would end the pointer capture.
      for (;;) {
        const i = all.indexOf(item), prev = all[i - 1], next = all[i + 1];
        if (next && pos + size(item) > off(next) + size(next) / 2) {
          const from = off(next);
          item.before(next);
          slide(next, from);
        } else if (prev && pos < off(prev) + size(prev) / 2) {
          const from = off(prev);
          item.after(prev);
          slide(prev, from);
        } else break;
        all = items();
      }
      item.style.transform = shift(pos - off(item));
      frame = requestAnimationFrame(update);
    };

    const move = (e) => {
      pointer = coord(e);
      if (started || Math.abs(pointer - start) < 5) return;
      started = dragging = true;
      try { item.setPointerCapture(down.pointerId); } catch { /* pointer already released */ }
      getSelection().removeAllRanges();
      document.body.classList.add('dragging');
      item.classList.add('dragging');
      frame = requestAnimationFrame(update);
    };

    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      if (!started) return;
      cancelAnimationFrame(frame);
      dragging = false;
      document.body.classList.remove('dragging');
      item.classList.remove('dragging');
      item.style.transform = '';
      const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true));
      onDrop(items().map((c) => c.dataset.id));
      render();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
  });
}

// New order of a list's sites (their ids); saved if it changed.
function reorderSites(l, ids) {
  const byId = new Map(l.sites.map((s) => [s.id, s]));
  const sorted = ids.map((id) => byId.get(id));
  // Sites added or removed meanwhile: the old order is kept.
  if (sorted.length !== l.sites.length || sorted.some((s) => !s)) return;
  if (sorted.every((s, i) => s === l.sites[i])) return;
  l.sites.splice(0, l.sites.length, ...sorted);
  logAction(`sites reordered in ${listRef(l)}`);
  save();
}

// ---------- render ----------

const CLOSE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';

function renderTabs() {
  if (dragging) return;   // done at the end of the drag (see makeSortable)
  homeBtn.classList.toggle('active', active === null);
  settingsBtn.classList.toggle('active', active === SETTINGS);
  downloadsBtn.classList.toggle('active', active === DOWNLOADS);
  browseBtn.classList.toggle('active', active === BROWSE);
  historyBtn.classList.toggle('active', active === HISTORY);
  const { sites } = currentList();
  // The focus given with the keyboard survives the render.
  const focused = tabsEl.querySelector('.tab:focus-visible')?.dataset.id;
  // One tab only is reached with the Tab key, the arrows move from there.
  const reachable = [focused, active].find((id) => sites.some((s) => s.id === id)) ?? sites[0]?.id;
  tabsEl.replaceChildren(...sites.map((site) => {
    const tab = el('div', 'tab');
    tab.dataset.id = site.id;
    tab.classList.toggle('active', site.id === active);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', site.id === active);
    tab.tabIndex = site.id === reachable ? 0 : -1;
    makeSortable(tab, '.tab', 'x', tabsEl, (ids) => reorderSites(currentList(), ids));
    tab.title = siteName(site);
    tab.onclick = () => activate(site.id);
    // Middle click on the tab: close it, as in browsers.
    tab.onauxclick = (e) => { if (e.button === 1) confirmRemove(site.id); };
    // Right click, and Shift+F10 or the Menu key on the focused tab (no
    // button); on macOS also Ctrl+click.
    tab.oncontextmenu = (e) => {
      e.preventDefault();
      openTabMenu(site.id, e.button !== 2 && !e.ctrlKey);
    };
    const close = el('span', 'close');
    close.innerHTML = CLOSE_ICON;
    close.title = t('site.remove');
    close.onclick = (e) => { e.stopPropagation(); confirmRemove(site.id); };
    if (site.icon) {
      const icon = el('img', 'favicon');
      icon.src = site.icon;
      icon.alt = '';
      icon.draggable = false;
      icon.onerror = () => icon.remove();
      tab.append(icon);
    }
    tab.append(el('span', 'label', siteName(site)), close);
    return tab;
  }));
  tabsEl.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (focused) focusTab(focused);
  // The sites may have changed: the tab to highlight and the Pin button too.
  updateNav();
  updateArrows();
}

const tabOf = (id) => tabsEl.querySelector(`.tab[data-id="${CSS.escape(id)}"]`);

function focusTab(id) {
  const tab = tabOf(id);
  if (!tab) return;
  for (const other of tabsEl.children) other.tabIndex = other === tab ? 0 : -1;
  tab.focus();
}

// Keyboard on the focused tab: the arrows, Home and End move the focus
// without opening the tabs (it would load their pages), Enter and Space
// open the focused one.
tabsEl.addEventListener('keydown', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab || e.ctrlKey || e.altKey || e.metaKey) return;
  const { id } = tab.dataset;
  // Elsewhere Chromium turns it into a contextmenu event.
  if (e.shiftKey && e.key === 'F10' && window.overlay.isMac) { e.preventDefault(); openTabMenu(id, true); return; }
  if (e.shiftKey) return;
  const all = [...tabsEl.children];
  const at = all.indexOf(tab);
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key];
  if (to !== undefined) {
    if (all[to]) focusTab(all[to].dataset.id);
  } else if (e.key === 'Enter' || e.key === ' ') {
    activate(id);
    focusTab(id);   // activate takes the focus away from the bar
  } else return;
  e.preventDefault();
});

// Context menu of a site's tab or of the Browse tab: a native menu shown by
// main.js, which answers with the command chosen (null: none). `keyboard`:
// opened with the keyboard, below the tab instead of at the pointer.
async function openTabMenu(id, keyboard) {
  const browse = id === BROWSE;
  const tab = browse ? browseBtn : tabOf(id);
  if (!tab || dragging || closeDialog) return;
  const { left, bottom } = tab.getBoundingClientRect();
  const site = browse ? null : findSite(id).url;
  const wv = webviews.get(id);
  let current;
  try { current = wv?.getURL(); } catch { current = wv.src; /* not ready yet */ }
  const pageUrl = tabPageUrl({ current, last: lastUrls.get(id), site });
  const command = await window.overlay.tabMenu({
    loaded: webviews.has(id),
    shown: id === active,
    browse,
    otherLists: !browse && copyTargets(id).length > 0,
    url: browse ? pageUrl : site,
    pageUrl,
    at: keyboard ? { x: left, y: bottom } : null,
  });
  // Meanwhile the site may have been removed or its page closed.
  if (!command || !(browse || findSite(id))) return;
  logAction(`tab menu: ${command}, ${tabRef(id)}`);
  if (command === 'reload') {
    try { webviews.get(id)?.reload(); } catch { /* not ready yet: it is loading */ }
  } else if (command === 'copyTo') {
    await copyToList(id);
    if (keyboard) focusTab(id);
  } else if (command === 'closePage') {
    closePages([id]);
  } else if (command === 'remove') {
    await confirmRemove(id);
    if (keyboard) focusTab(id);   // not removed
  }
}

function siteRow(l, site, isCurrent) {
  const row = el('div', 'site');
  row.dataset.id = site.id;
  if (editing === site.id) {
    const key = 'edit:' + site.id;
    const input = draftInput(key, site.url);
    const ok = button(t('site.save'), () => updateSite(site.id, input.value));
    ok.classList.add('primary');
    const cancel = button(t('site.cancel'), () => { editing = null; drafts.delete(key); showError(); renderHome(); });
    input.onkeydown = (e) => {
      if (e.key === 'Enter') ok.click();
      if (e.key === 'Escape') cancel.click();
    };
    row.append(input, ok, cancel);
  } else {
    const info = el('div', 'info');
    const title = el('div', 'title', siteName(site));
    title.title = siteName(site);
    info.append(title, el('div', 'url', site.url));
    // Only the current list's sites are tabs that can be opened.
    if (isCurrent) info.onclick = () => activate(site.id);
    else info.classList.add('static');
    const edit = button(t('site.edit'), () => {
      editing = site.id;
      drafts.delete('edit:' + site.id);
      focusKey = 'edit:' + site.id;
      showError();
      renderHome();
    });
    // The buttons on a line of their own below the name and address, on
    // the right: the name has the whole width.
    const actions = el('div', 'actions');
    row.classList.add('with-actions');
    row.append(info, actions);
    // The other lists' bookmarks can be added to the one in use.
    if (!isCurrent) {
      const cur = currentList();
      const copy = button(t('site.copyToCurrent'), () => confirmCopyToCurrent(site));
      copy.disabled = hasUrl(cur, site.url);
      copy.title = copy.disabled ? t('site.inCurrent') : t('site.copyToCurrentTitle', { name: listName(cur) });
      actions.append(copy);
    }
    // In the bookmark's own row "Remove" is enough (site.removeInRow).
    actions.append(edit, button(t('site.removeInRow'), () => confirmRemove(site.id)));
    makeSortable(row, '.site', 'y', home, (ids) => reorderSites(l, ids));
  }
  return row;
}

// A list on the Home page: header, then (if open) its sites and the add form.
// The current list starts open, the others closed; each one opens and
// closes by clicking its header.
function listSection(l, isCurrent) {
  const section = el('section', 'list');
  section.classList.toggle('current', isCurrent);
  const open = isCurrent ? !collapsed.has(listKey(l)) : expanded.has(l.id);

  const head = el('div', 'list-head toggle');
  head.append(el('span', 'twisty', open ? '▾' : '▸'));
  head.onclick = () => {
    if (isCurrent) { if (!collapsed.delete(listKey(l))) collapsed.add(listKey(l)); }
    else if (!expanded.delete(l.id)) expanded.add(l.id);
    renderHome();
  };
  const name = el('span', 'name', listName(l));
  name.title = listName(l);
  head.append(name);
  if (isCurrent) head.append(el('span', 'badge', t('lists.current')));
  if (!l.id) head.append(el('span', 'badge new', t('lists.new')));
  const app = l.match ? (l.match.exe ?? `"${l.match.title}"`) : t('lists.noApp');
  const count = t(l.sites.length === 1 ? 'lists.sites.one' : 'lists.sites.other', { count: l.sites.length });
  head.append(el('span', 'detail', `${app} · ${count}`));
  if (l.id && !isCurrent) {
    const use = button(t('lists.use'), () => { setPinned(l.id); showCurrentList({ home: true }); });
    use.title = t('lists.useTitle');
    head.append(use);
  }
  if (l.id && l.match) head.append(button(t('lists.remove'), () => confirmRemoveList(l)));
  section.append(head);
  if (!open) return section;

  const body = el('div', 'list-body');
  body.append(...l.sites.map((site) => siteRow(l, site, isCurrent)));
  if (!l.sites.length) body.append(el('div', 'empty', t(l.id ? 'home.empty' : 'lists.emptyNew')));

  const key = 'add:' + listKey(l);
  const form = el('form', 'add');
  const input = draftInput(key, '');
  input.placeholder = t('home.addPlaceholder');
  const add = button(t('home.add'), null, 'submit');
  add.classList.add('primary');
  form.append(input, add);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!normalizeUrl(input.value)) {
      showError(t('site.invalidUrl'), l);
      focusKey = key;
      return renderHome();
    }
    drafts.delete(key);
    showError();
    // A new list gets its id now, so the focus can stay on its add field.
    materialize(l);
    focusKey = 'add:' + l.id;
    addSite(l, input.value);
  };
  body.append(form, el('div', 'error', listError?.key === listKey(l) ? listError.msg : ''));
  section.append(body);
  return section;
}

// List chosen by hand: shown with the button to go back to the application's one.
function renderPinned() {
  const pinned = pinnedList();
  $('pinned').hidden = !pinned;
  if (!pinned) return;
  $('pinned-label').textContent = t('lists.pinned');
  $('pinned-name').textContent = $('pinned-name').title = listName(pinned);
  const detail = $('pinned').querySelector('.detail');
  detail.textContent = detail.title = t('lists.pinnedDetail');
  $('pinned-restore').textContent = $('pinned-restore').title = t('lists.restore', { name: listName(contextList()) });
}

function renderPreset() {
  const show = !!preset && !pinnedList() && !contextList().id && preset.exe === context.match?.exe;
  $('preset').hidden = !show;
  if (!show) return;
  const count = t(preset.sites.length === 1 ? 'lists.sites.one' : 'lists.sites.other', { count: preset.sites.length });
  $('preset-msg').textContent = t('preset.found', { name: preset.name || context.name, count });
  $('preset-use').textContent = t('preset.use');
  $('preset-dismiss').textContent = t('preset.dismiss');
}

// The Home page: current list first, then the others. Rendering replaces
// the inputs: the text being typed (drafts) and the focus are restored.
function renderHome() {
  if (dragging) return;   // done at the end of the drag (see makeSortable)
  const focused = document.activeElement?.dataset?.key;
  const selection = focused && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
  renderPinned();
  renderPreset();
  $('export-btn').disabled = !hasSites();
  const cur = currentList();
  const others = lists.filter((l) => l !== cur);
  listsEl.replaceChildren(listSection(cur, true));
  if (others.length) listsEl.append(el('h2', 'lists-title', t('lists.others')), ...others.map((l) => listSection(l, false)));
  const key = focusKey ?? focused;
  const input = key && listsEl.querySelector(`input[data-key="${CSS.escape(key)}"]`);
  if (input) {
    input.focus();
    if (!focusKey && selection) input.setSelectionRange(...selection);
  }
  focusKey = null;
}

function render() { renderTabs(); renderHome(); if (active === HISTORY) renderHistoryPage(); }

// ---------- scroll arrows ----------

function updateArrows() {
  const overflow = tabsEl.scrollWidth > tabsEl.clientWidth + 1;
  leftBtn.hidden = rightBtn.hidden = !overflow;
  leftBtn.disabled = tabsEl.scrollLeft <= 0;
  rightBtn.disabled = tabsEl.scrollLeft + tabsEl.clientWidth >= tabsEl.scrollWidth - 1;
}
leftBtn.onclick = () => tabsEl.scrollBy({ left: -tabsEl.clientWidth * 0.8 });
rightBtn.onclick = () => tabsEl.scrollBy({ left: tabsEl.clientWidth * 0.8 });
tabsEl.addEventListener('scroll', updateArrows);
tabsEl.addEventListener('wheel', (e) => { tabsEl.scrollLeft += e.deltaY || e.deltaX; e.preventDefault(); }, { passive: false });
new ResizeObserver(updateArrows).observe(tabsEl);

// ---------- list changes ----------

// Returns the added site, or null if the address is invalid.
function addSite(l, raw) {
  const url = normalizeUrl(raw);
  if (!url) return null;
  const site = { id: crypto.randomUUID(), url, title: null };
  materialize(l).sites.push(site);
  logAction(`site added: ${siteRef(site.id)}`);
  save();
  render();
  resolveTitle(site);
  return site;
}

// Adds several sites ({ url, title }) at the end of a list, skipping the
// addresses it already has. Returns the added sites.
function addSites(l, entries) {
  const have = new Set(l.sites.map((s) => s.url));
  const added = [];
  for (const e of entries) {
    const url = normalizeUrl(e.url);
    if (!url || have.has(url)) continue;
    have.add(url);
    added.push({ id: crypto.randomUUID(), url, title: e.title || null });
  }
  logAction(`sites added to ${listRef(l)}: ${added.length}` +
    `${entries.length > added.length ? ` (${entries.length - added.length} already there or invalid)` : ''}`);
  if (!added.length) return added;
  materialize(l).sites.push(...added);
  save();
  render();
  for (const site of added) if (!site.title) resolveTitle(site);
  return added;
}

// Whether a list has a bookmark with this (normalized) address.
function hasUrl(l, url) { return l.sites.some((s) => s.url === url); }

// Adds a copy of a bookmark at the end of another list (a new one is
// created): its address, name and icon, so that they show at once; not
// its page nor its history, its tab opens on the bookmark's address.
// Returns the copy, or null if the list already has the address.
function copySite(site, l) {
  if (!findSite(site.id) || hasUrl(l, site.url)) return null;
  const copy = { id: crypto.randomUUID(), url: site.url, title: site.title ?? null };
  if (site.icon) Object.assign(copy, { icon: site.icon, iconSrc: site.iconSrc });
  const from = siteRef(site.id);
  materialize(l).sites.push(copy);
  logAction(`site copied: ${from} to ${listRef(l)}`);
  save();
  render();
  if (!copy.title) resolveTitle(copy);
  return copy;
}

// "Add" in a row of another list on the Home: the copy goes to the list
// in use, after a confirmation.
async function confirmCopyToCurrent(site) {
  const cur = currentList();
  const ok = await openDialog({
    message: t('site.confirmCopy', { name: siteName(site), list: listName(cur) }),
    okLabel: t('copyDialog.ok'),
  });
  // Meanwhile the list in use may have changed.
  if (!ok || listKey(currentList()) !== listKey(cur)) { logAction(`copy of ${siteRef(site.id)} cancelled`); return; }
  copySite(site, currentList());
}

function updateSite(id, raw) {
  const site = findSite(id);
  const url = normalizeUrl(raw);
  if (!url) {
    showError(t('site.invalidUrl'), listOfSite(id));
    focusKey = 'edit:' + id;
    return renderHome();
  }
  editing = null;
  drafts.delete('edit:' + id);
  showError();
  if (url !== site.url) {
    logAction(`site address changed: ${siteRef(id)}`);
    site.url = url;
    site.title = null;
    delete site.icon;
    delete site.iconSrc;
    lastUrls.delete(id);
    const wv = webviews.get(id);
    if (wv) wv.src = url;
    save();
    resolveTitle(site);
  }
  render();
}

// If the tab removed was the active one, the next tab is opened, else the
// previous one, else the free browsing tab.
function removeSite(id) {
  const l = listOfSite(id);
  const at = l.sites.findIndex((s) => s.id === id);
  const neighbour = l.sites[at + 1] ?? l.sites[at - 1] ?? null;
  logAction(`site removed: ${siteRef(id)}`);
  l.sites = l.sites.filter((s) => s.id !== id);
  if (l.activeTab === id) l.activeTab = null;
  closeWebview(id);
  if (editing === id) editing = null;
  save();
  if (active === id) activate(neighbour?.id ?? BROWSE);
  render();
}

async function confirmRemove(id) {
  const site = findSite(id);
  if (!site) return;
  const ok = await openDialog({
    message: t('site.confirmRemove', { name: siteName(site) }),
    okLabel: t('site.remove'),
    danger: true,
  });
  if (ok) removeSite(id);
}

async function confirmRemoveList(l) {
  const ok = await openDialog({
    message: t('lists.confirmRemove', { name: listName(l) }),
    okLabel: t('lists.remove'),
    danger: true,
  });
  if (!ok || !lists.includes(l)) return;
  const wasCurrent = currentList() === l;
  logAction(`list removed: ${listRef(l)} (${l.sites.length} sites)`);
  lists = lists.filter((x) => x !== l);
  for (const site of l.sites) closeWebview(site.id);
  expanded.delete(l.id);
  if (editing && l.sites.some((s) => s.id === editing)) editing = null;
  if (pinnedId === l.id) setPinned(null);
  save();
  if (wasCurrent) showCurrentList(); else render();
  lookupPreset();
}

// Adding from the "+" in the bar: asks for an address or bookmarks (see
// openAddDialog) and opens the (first) new tab right away.
async function promptAddTab() {
  const res = await openAddDialog('url');
  if (!res) return;
  if (res.url) {
    const site = addSite(currentList(), res.url);
    if (site) activate(site.id);
  } else {
    const added = addSites(currentList(), res.bookmarks);
    if (added.length) activate(added[0].id);
  }
}

// "Import bookmarks..." on the Home: only the bookmarks, added to the list
// chosen in the dialog (the current one at first); the Home stays open.
async function importBookmarks() {
  const res = await openAddDialog('bm', { home: true });
  if (res?.bookmarks) addSites(res.list, res.bookmarks);
}

// A page asked to open an address in a new tab (see 'site popups' in
// main.js). It opens in the tab of the same site (same host, "www."
// ignored) of the current list: the tab of the page that asked, if it is
// that site, otherwise the first one. If the list has no such tab, the
// user is asked whether to add the address to the list as a new site.
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; } };

async function openSiteUrl(url, contentsId) {
  const host = hostOf(url);
  if (!host) return;
  // Asked by the free browsing tab: it opens there.
  let fromBrowse = false;
  try { fromBrowse = webviews.get(BROWSE)?.getWebContentsId() === contentsId; } catch { /* not attached yet */ }
  if (fromBrowse) { browseTo(url); return; }
  const sites = currentList().sites.filter((s) => hostOf(s.url) === host);
  const opener = sites.find((s) => {
    try { return webviews.get(s.id)?.getWebContentsId() === contentsId; } catch { return false; }
  });
  const site = opener ?? sites[0];
  if (site) {
    const wv = webviews.get(site.id);
    if (wv) wv.src = url; else getWebview(site.id, url);
    activate(site.id);
    return;
  }
  const ok = await openDialog({ message: t('openDialog.message', { url }), okLabel: t('addDialog.ok') });
  if (!ok) return;
  const added = addSite(currentList(), url);
  if (added) activate(added.id);
}
window.overlay.onOpenSite(openSiteUrl);

// "Open link in new tab" from the context menu of a link (see main.js):
// asks whether to add the link as a new tab of the current list, right
// after the tab of the page it comes from (at the end from Browse or a
// popup); if a tab of the list already has that address, it is shown.
async function openLinkInNewTab(url, contentsId) {
  url = normalizeUrl(url);
  if (!url) return;
  const existing = pageMatch(url);
  if (existing) { activate(existing.id); return; }
  const l = currentList();
  const ok = await openDialog({
    message: t('openDialog.newTab', { url, list: listName(l) }),
    okLabel: t('addDialog.ok'),
  });
  // A list not created yet is a new object at every call: it is the same
  // list if it is still for the same application.
  const cur = currentList();
  if (!ok || (cur !== l && (cur.id || l.id || !sameMatch(cur.match, l.match)))) return;
  const from = l.sites.find((s) => {
    try { return webviews.get(s.id)?.getWebContentsId() === contentsId; } catch { return false; }
  });
  const site = { id: crypto.randomUUID(), url, title: null };
  materialize(l);
  const at = from ? l.sites.indexOf(from) : -1;
  if (at >= 0) l.sites.splice(at + 1, 0, site); else l.sites.push(site);
  save();
  logAction(`link opened as ${siteRef(site.id)} (from ${from ? 'a site tab' : 'Browse or a popup'})`);
  activate(site.id);
  render();
  resolveTitle(site);
}
window.overlay.onOpenSiteNew(openLinkInNewTab);

// ---------- application the overlay was opened over ----------
//
// At every show the main process sends the detected application: its list
// becomes the current one (unless a list was chosen by hand).

window.overlay.onForegroundApp((app) => {
  const before = currentList();
  context = contextOf(app);
  renameContextList(app);
  const after = currentList();
  if (before.id !== after.id || !sameMatch(before.match, after.match)) showCurrentList();
  else renderHome();
  lookupPreset();
});

$('pinned-restore').onclick = () => { setPinned(null); showCurrentList({ home: true }); };

// ---------- predefined lists ----------
//
// When the application has no list yet, a predefined one (lists/ in the
// app, see main.js) is looked for by executable. The first time it is
// loaded automatically; if that list is removed later, it is only
// offered on the Home.

let preset = null;                     // { exe, name, sites }: list offered for the current application
const dismissedPresets = new Set();    // executables whose predefined list was declined (this session)
let presetsApplied = new Set();        // executables whose predefined list was already loaded automatically
let presetLookup = 0;                  // ignores answers to lookups that are no longer current

async function lookupPreset() {
  const exe = context.match?.exe;
  const lookup = ++presetLookup;
  preset = null;
  renderPreset();
  if (!exe || contextList().id || dismissedPresets.has(exe)) return;
  const found = await window.overlay.findPreset(exe);
  if (lookup !== presetLookup || !found || contextList().id) return;
  if (!presetsApplied.has(exe)) { applyPreset({ exe, ...found }); return; }
  preset = { exe, ...found };
  renderPreset();
}

// Creates the current application's list from a predefined one.
function applyPreset(p) {
  const l = materialize(contextList());
  if (p.name) l.name = p.name;
  for (const s of p.sites) {
    const url = normalizeUrl(s.url);
    if (url) l.sites.push({ id: crypto.randomUUID(), url, title: s.title });
  }
  presetsApplied.add(p.exe);
  window.overlay.presetApplied(p.exe);
  logAction(`predefined list applied: ${listRef(l)} (${l.sites.length} sites)`);
  preset = null;
  save();
  showCurrentList();
  for (const site of l.sites) if (!site.title) resolveTitle(site);
}

$('preset-use').onclick = () => { if (preset) applyPreset(preset); };
$('preset-dismiss').onclick = () => {
  if (preset) { dismissedPresets.add(preset.exe); logAction(`predefined list dismissed: ${preset.exe}`); }
  preset = null;
  renderPreset();
};

// ---------- dialog ----------
//
// openDialog({ message, input?, placeholder?, okLabel?, danger?, validate? })
// Without `input` it is a confirmation and returns true/false; with `input`
// (initial value) it returns the entered text, or null if cancelled.

const dialog = $('dialog'), dialogForm = $('dialog-form'), dialogInput = $('dialog-input');
const dialogOk = $('dialog-ok'), dialogError = $('dialog-error');
let closeDialog = null;

function openDialog({ message, input, placeholder = '', okLabel = t('dialog.ok'), danger = false, validate }) {
  closeDialog?.(null);   // one dialog at a time
  const withInput = input !== undefined;
  $('dialog-msg').textContent = message;
  dialogInput.hidden = !withInput;
  dialogInput.value = withInput ? input : '';
  dialogInput.placeholder = placeholder;
  dialogError.textContent = '';
  dialogOk.textContent = okLabel;
  dialogOk.classList.toggle('danger', danger);
  dialog.hidden = false;
  setTimeout(() => (withInput ? dialogInput : dialogOk).focus());

  return new Promise((resolve) => {
    closeDialog = (confirmed) => {
      closeDialog = null;
      dialog.hidden = true;
      dialogForm.onsubmit = null;
      resolve(withInput ? (confirmed ? dialogInput.value : null) : !!confirmed);
    };
    dialogForm.onsubmit = (e) => {
      e.preventDefault();
      const err = withInput && validate ? validate(dialogInput.value) : null;
      if (err) { dialogError.textContent = err; dialogInput.focus(); return; }
      closeDialog(true);
    };
  });
}
$('dialog-cancel').onclick = () => closeDialog?.(false);
// Click on the dark backdrop or Esc: cancel.
dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) closeDialog?.(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && closeDialog) { e.preventDefault(); closeDialog(false); }
});

// ---------- bookmark tree with checkboxes ----------
//
// Used by the import (bookmarks of a browser or of a file) and by the
// export (the site lists). The tree is made of folders { title, children }
// and bookmarks { title, url }. A bookmark is selected by its `idOf`
// (the import selects by address, so the same address in several folders
// counts once); `selectable` tells whether it can be chosen, `tagOf` a
// note for its row. A folder's checkbox selects all the selectable
// bookmarks it contains, the optional `allBox` all of them: those shown,
// while searching. Folders open and close by clicking them; while
// searching the folders with results are all open. `status` replaces the
// tree with a message (loading, error...).

const bookmarksIn = (n) => (n.children ? n.children.flatMap(bookmarksIn) : [n]);

function treePicker({ container, search, allBox, idOf, selectable = () => true, tagOf = () => null, empty, onChange }) {
  const p = { tree: null, status: null, error: false, selected: new Set(), open: new Set() };
  const folderTitle = (n) => n.title || '…';
  const bookmarkTitle = (n) => n.title || hostOf(n.url) || n.url;
  const idsIn = (nodes) => [...new Set(nodes.flatMap(bookmarksIn).filter(selectable).map(idOf))];

  // Bookmarks whose title or address contains the text, folders with such
  // bookmarks (all of a folder's bookmarks if its name contains the text).
  function filter(nodes, q) {
    if (!q) return nodes;
    const out = [];
    for (const n of nodes) {
      if (n.children) {
        if (folderTitle(n).toLowerCase().includes(q)) out.push(n);
        else {
          const children = filter(n.children, q);
          if (children.length) out.push({ ...n, children });
        }
      } else if (n.title.toLowerCase().includes(q) || n.url.toLowerCase().includes(q)) out.push(n);
    }
    return out;
  }

  // Checkbox for a group of bookmarks: checked if all are selected,
  // indeterminate if some; clicking selects them all, or none if all were.
  function groupBox(box, ids) {
    const chosen = ids.filter((id) => p.selected.has(id)).length;
    box.disabled = !ids.length;
    box.checked = ids.length > 0 && chosen === ids.length;
    box.indeterminate = chosen > 0 && chosen < ids.length;
    box.onclick = (e) => {
      e.stopPropagation();
      const all = chosen === ids.length;
      for (const id of ids) { if (all) p.selected.delete(id); else p.selected.add(id); }
      render();
    };
  }

  function checkbox() {
    const box = el('input');
    box.type = 'checkbox';
    box.tabIndex = -1;
    return box;
  }

  function folderRow(n, depth, q) {
    const row = el('div', 'bm-row folder');
    row.style.setProperty('--depth', depth);
    const open = !!q || p.open.has(n.key);
    const box = checkbox();
    groupBox(box, idsIn([n]));
    row.append(el('span', 'twisty', open ? '▾' : '▸'), box, el('span', 'title', folderTitle(n)),
      el('span', 'count', String(bookmarksIn(n).length)));
    row.onclick = () => {
      if (q) return;
      if (!p.open.delete(n.key)) p.open.add(n.key);
      render();
    };
    return { row, open };
  }

  function bookmarkRow(n, depth) {
    const row = el('div', 'bm-row');
    row.style.setProperty('--depth', depth);
    const ok = selectable(n);
    const box = checkbox();
    box.disabled = !ok;
    box.checked = ok && p.selected.has(idOf(n));
    row.classList.toggle('disabled', !ok);
    row.title = n.url;
    row.append(el('span', 'twisty'), box, el('span', 'title', bookmarkTitle(n)), el('span', 'url', n.url));
    const tag = tagOf(n);
    if (tag) row.append(el('span', 'tag', tag));
    const toggle = (e) => {
      e.stopPropagation();
      if (!ok) return;
      if (!p.selected.delete(idOf(n))) p.selected.add(idOf(n));
      render();
    };
    row.onclick = toggle;
    box.onclick = toggle;
    return row;
  }

  function render() {
    const scroll = container.scrollTop;
    const message = (text, err) => container.replaceChildren(el('div', 'bm-status' + (err ? ' err' : ''), text));
    const q = search.value.trim().toLowerCase();
    const nodes = p.tree && !p.status ? filter(p.tree, q) : [];
    if (allBox) groupBox(allBox, idsIn(nodes));
    if (p.status !== null) message(p.status, p.error);
    else if (!p.tree) message('');
    else if (!p.tree.length) message(empty());
    else {
      const rows = [];
      const walk = (list, depth) => {
        for (const n of list) {
          if (!n.children) { rows.push(bookmarkRow(n, depth)); continue; }
          const { row, open } = folderRow(n, depth, q);
          rows.push(row);
          if (open) walk(n.children, depth + 1);
        }
      };
      walk(nodes, 0);
      if (rows.length) container.replaceChildren(...rows);
      else message(t('bookmarks.noMatch'));
    }
    container.scrollTop = scroll;
    onChange?.();
  }

  // A new tree: `open` 'top' (top folders open) or 'all'; `selectAll`
  // selects all its bookmarks.
  p.setTree = (tree, { open = 'top', selectAll = false } = {}) => {
    let next = 0;
    const walk = (nodes, depth) => {
      for (const n of nodes) {
        if (!n.children) continue;
        n.key = String(next++);
        if (open === 'all' || depth === 0) p.open.add(n.key);
        walk(n.children, depth + 1);
      }
    };
    p.open.clear();
    p.selected.clear();
    p.tree = tree;
    p.status = null;
    if (tree) {
      walk(tree, 0);
      if (selectAll) for (const id of idsIn(tree)) p.selected.add(id);
    }
    container.scrollTop = 0;
    render();
  };
  p.setStatus = (text, error = false) => {
    p.tree = null;
    p.selected.clear();
    p.status = text;
    p.error = error;
    render();
  };
  p.render = render;

  search.addEventListener('input', () => { container.scrollTop = 0; render(); });
  // Enter in the search field does not confirm the dialog.
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  return p;
}

// ---------- adding sites: address or bookmarks ----------
//
// The "+" in the bar opens it with two tabs, Address and Bookmarks, adding
// to the current list. "Import bookmarks..." on the Home (`home`) opens
// only the bookmarks, with the choice of the list to add them to (the
// current one at first). Bookmarks come from a browser found on the
// system (one source per browser profile) or from an HTML file exported by
// a browser; they are read by the main process (see bookmarks.js) and
// chosen in a tree (treePicker), by address: those already in the target
// list cannot be chosen. Returns { url } or { bookmarks: [{ url, title }],
// list }, null if cancelled. One dialog at a time: it shares closeDialog
// with openDialog.

const addDialog = $('add-dialog'), addForm = $('add-form'), addInput = $('add-input');
const addOk = $('add-ok'), addError = $('add-error');
const bmSourceSelect = $('bm-source');
const FILE_SOURCE = ':file';
let addTab = 'url';
let addHome = false;     // opened from the Home: bookmarks only, list chosen in the dialog
let browserBookmarks = true;   // false: the platform cannot read the browsers (macOS), bookmarks come from a file only
const bm = {
  sources: null,        // [{ id, browser, profile }], null until listed
  denied: [],           // browsers whose data the system does not let the app read
  file: null,           // { name, tree, error } of the HTML file chosen
  source: null,         // id of the source shown, or FILE_SOURCE
  loading: false,
  titles: new Map(),    // address -> title of its first bookmark
  target: null,         // list the bookmarks are added to
  targets: [],          // lists that can be chosen (from the Home)
  existing: new Set(),  // addresses already in the target list
  request: 0,           // ignores readings that are no longer current
};

const importPicker = treePicker({
  container: $('bm-tree'),
  search: $('bm-search'),
  allBox: $('bm-all'),
  idOf: (n) => n.norm,
  selectable: (n) => !!n.norm && !bm.existing.has(n.norm),
  tagOf: (n) => (n.norm && bm.existing.has(n.norm) ? t('bookmarks.inList') : null),
  empty: () => t('bookmarks.empty'),
  onChange: () => updateAddOk(),
});

// Names the browsers' own top folders and gives each bookmark its
// normalized address, the one the lists keep.
function prepareImport(tree) {
  bm.titles.clear();
  const walk = (nodes) => {
    for (const n of nodes) {
      if (n.root) n.title = t('bookmarks.root.' + n.root);
      if (n.children) walk(n.children);
      else {
        n.norm = normalizeUrl(n.url);
        if (n.norm && !bm.titles.has(n.norm)) bm.titles.set(n.norm, n.title);
      }
    }
  };
  walk(tree);
  return tree;
}

// The target list: its addresses cannot be chosen any more (and are
// dropped from the selection).
function setTarget(l) {
  bm.target = l;
  bm.existing = new Set(l.sites.map((s) => s.url));
  for (const url of [...importPicker.selected]) if (bm.existing.has(url)) importPicker.selected.delete(url);
  importPicker.render();
}

// From the Home: all the lists, in the order of the Home; the current one
// may still be a new one (created when its first site is added).
function renderListSelect() {
  const cur = currentList();
  bm.targets = [cur, ...lists.filter((l) => l !== cur)];
  $('add-list').replaceChildren(...bm.targets.map((l, i) =>
    new Option(l.id ? listName(l) : `${listName(l)} (${t('lists.new')})`, String(i))));
  // By key: a new current list is a new object at each currentList().
  $('add-list').value = String(bm.targets.findIndex((l) => listKey(l) === listKey(bm.target)));
}
$('add-list').onchange = () => setTarget(bm.targets[Number($('add-list').value)]);

function updateAddOk() {
  const target = $('add-target');
  target.hidden = addTab === 'url' || addHome;
  $('add-list-pick').hidden = !addHome;
  if (addTab === 'url') {
    addOk.textContent = t('addDialog.ok');
    addOk.disabled = false;
    return;
  }
  const n = importPicker.selected.size;
  target.textContent = t('bookmarks.target', { list: listName(bm.target) });
  target.title = target.textContent;
  addOk.textContent = n === 0 ? t('bookmarks.addNone') : t(n === 1 ? 'bookmarks.add.one' : 'bookmarks.add.other', { count: n });
  addOk.disabled = n === 0;
}

function showImport(res) {
  if (res.error) importPicker.setStatus(t(res.denied ? 'bookmarks.deniedSource' : 'bookmarks.error'), true);
  else importPicker.setTree(prepareImport(res.tree));
}

// The browsers found but not readable: their bookmarks can still come
// from an exported file.
function renderDenied() {
  $('bm-denied').hidden = !bm.denied.length;
  $('bm-denied').textContent = bm.denied.length ? t('bookmarks.denied', { browsers: bm.denied.join(', ') }) : '';
}

// Where the browsers cannot be read (macOS) there is nothing to choose:
// the select gives way to the name of the chosen file.
function renderSourceSelect() {
  const fileName = $('bm-file-name');
  bmSourceSelect.hidden = !browserBookmarks;
  fileName.hidden = browserBookmarks;
  if (!browserBookmarks) {
    fileName.textContent = bm.file ? bm.file.name : t('bookmarks.noFile');
    fileName.title = bm.file ? bm.file.name : '';
    fileName.classList.toggle('none', !bm.file);
    return;
  }
  const options = (bm.sources ?? []).map((s) => new Option(s.profile ? `${s.browser} · ${s.profile}` : s.browser, s.id));
  if (bm.file) options.push(new Option(t('bookmarks.fileSource', { name: bm.file.name }), FILE_SOURCE));
  if (!options.length) {
    const none = new Option(bm.sources ? t('bookmarks.noSources') : t('bookmarks.loading'), '');
    none.disabled = true;
    options.push(none);
  }
  bmSourceSelect.replaceChildren(...options);
  bmSourceSelect.disabled = !bm.sources?.length && !bm.file;
  bmSourceSelect.value = bm.source ?? '';
}

async function showSource(id) {
  bm.source = id;
  renderSourceSelect();
  const request = ++bm.request;
  if (id === FILE_SOURCE) return showImport(bm.file);
  importPicker.setStatus(t('bookmarks.loading'));
  const res = await window.overlay.readBookmarks(id);
  if (request === bm.request) showImport(res);
}

// The sources are listed again at every opening (browsers installed or
// profiles added meanwhile); the one used last (`last`, remembered by
// main.js across restarts) is shown first.
async function loadSources() {
  const request = ++bm.request;
  bm.loading = true;
  importPicker.setStatus(t('bookmarks.loading'));
  const { sources, denied, last } = await window.overlay.bookmarkSources();
  if (request !== bm.request) return;
  bm.loading = false;
  bm.sources = sources;
  bm.denied = denied;
  renderDenied();
  const first = sources.find((s) => s.id === last) ?? sources[0];
  if (first) return showSource(first.id);
  renderSourceSelect();
  importPicker.setStatus(t(browserBookmarks ? 'bookmarks.noSources' : 'bookmarks.fileOnly'));
}

bmSourceSelect.onchange = () => showSource(bmSourceSelect.value);
$('bm-file').onclick = async () => {
  const res = await window.overlay.openBookmarkFile();
  if (!res || addDialog.hidden) return;
  bm.file = res;
  showSource(FILE_SOURCE);
};

function showAddTab(tab) {
  addTab = tab;
  $('add-tab-url').setAttribute('aria-selected', tab === 'url');
  $('add-tab-bm').setAttribute('aria-selected', tab === 'bm');
  $('add-url').hidden = tab !== 'url';
  $('add-bm').hidden = tab !== 'bm';
  addDialog.classList.toggle('wide', tab === 'bm');
  addError.textContent = '';
  if (tab === 'bm' && !bm.sources && !bm.loading) loadSources();
  updateAddOk();
  setTimeout(() => (tab === 'url' ? addInput : $('bm-search')).focus());
}
$('add-tab-url').onclick = () => { if (addTab !== 'url') logAction('add dialog: Address tab'); showAddTab('url'); };
$('add-tab-bm').onclick = () => { if (addTab !== 'bm') logAction('add dialog: Bookmarks tab'); showAddTab('bm'); };

function openAddDialog(tab, { home = false } = {}) {
  closeDialog?.(null);   // one dialog at a time
  addHome = home;
  $('add-tabs').hidden = home;
  $('import-msg').hidden = !home;
  addInput.value = '';
  $('bm-search').value = '';
  Object.assign(bm, { sources: null, denied: [], file: null, source: null, loading: false });
  renderDenied();
  bm.request++;
  importPicker.setTree(null);
  setTarget(currentList());
  if (home) renderListSelect();
  renderSourceSelect();
  addDialog.hidden = false;
  showAddTab(tab);
  logAction(`add dialog opened (${home ? 'Import bookmarks on the Home' : '"+" in the bar'}, ` +
    `${tab === 'url' ? 'Address' : 'Bookmarks'} tab)`);

  return new Promise((resolve) => {
    closeDialog = (result) => {
      closeDialog = null;
      closeSuggest();
      if (!result) logAction('add dialog cancelled');
      else if (result.url) logAction('add dialog: address confirmed');
      else {
        const source = bm.source === FILE_SOURCE ? 'file'
          : bm.sources?.find((s) => s.id === bm.source)?.browser ?? 'unknown source';
        logAction(`add dialog: ${result.bookmarks.length} bookmarks from ${source} confirmed for ${listRef(result.list)}`);
      }
      addDialog.hidden = true;
      addForm.onsubmit = null;
      bm.request++;
      importPicker.setTree(null);
      resolve(result || null);
    };
    addForm.onsubmit = (e) => {
      e.preventDefault();
      if (addTab === 'url') {
        if (!normalizeUrl(addInput.value)) { addError.textContent = t('site.invalidUrl'); addInput.focus(); return; }
        closeDialog({ url: addInput.value });
        return;
      }
      const chosen = importPicker.selected;
      if (!chosen.size) return;
      closeDialog({ bookmarks: [...chosen].map((url) => ({ url, title: bm.titles.get(url) })), list: bm.target });
    };
  });
}
$('add-cancel').onclick = () => closeDialog?.(null);
addDialog.addEventListener('mousedown', (e) => { if (e.target === addDialog) closeDialog?.(null); });
// Suggestions: the bookmarks of the other lists and the history, without
// the pages already in the target list; one chosen is added at once.
attachSuggest(addInput, {
  sites: () => siteCandidates(bm.target),
  hide: () => bm.target?.sites.map((s) => s.url) ?? [],
  onPick: (item) => { logAction(`address suggestion: ${item.source} in the add dialog`); addForm.requestSubmit(); },
});

// ---------- add to another list ----------
//
// "Add to another list..." in the menu of a bookmark's tab: the lists other
// than the bookmark's, as on the Home, one to choose; those that already
// have its address cannot be chosen. A new list (an application's, with no
// bookmarks yet) is not offered.

const copyDialog = $('copy-dialog'), copyForm = $('copy-form'), copyOk = $('copy-ok');
function copyTargets(id) { return lists.filter((l) => l !== listOfSite(id)); }

// The lists are the options of a listbox, one selected (the first one that
// can be chosen, at first): click or arrows to select, double click or
// Enter to confirm.
function openCopyDialog(site) {
  closeDialog?.(null);   // one dialog at a time
  const targets = copyTargets(site.id);
  const box = $('copy-lists');
  $('copy-msg').textContent = t('copyDialog.message', { name: siteName(site) });
  const options = targets.map((l, i) => {
    const has = hasUrl(l, site.url);
    const option = el('div', 'copy-list');
    option.id = `copy-option-${i}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    if (has) option.setAttribute('aria-disabled', 'true');
    const name = el('span', 'name', listName(l));
    name.title = listName(l);
    option.append(name);
    if (has) option.append(el('span', 'detail', t('copyDialog.already')));
    return option;
  });
  box.replaceChildren(...options);
  const enabled = options.filter((o) => !o.hasAttribute('aria-disabled'));
  let selected = null;
  const select = (option) => {
    if (!option || option.hasAttribute('aria-disabled')) return;
    selected?.setAttribute('aria-selected', 'false');
    selected = option;
    option.setAttribute('aria-selected', 'true');
    box.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  };
  box.removeAttribute('aria-activedescendant');
  select(enabled[0]);
  copyOk.disabled = !selected;
  box.tabIndex = enabled.length ? 0 : -1;
  box.onmousedown = (e) => select(e.target.closest('[role="option"]'));
  box.ondblclick = (e) => { if (selected && e.target.closest('[role="option"]') === selected) copyForm.requestSubmit(); };
  box.onkeydown = (e) => {
    const at = enabled.indexOf(selected);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: enabled.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); select(enabled[Math.max(0, Math.min(enabled.length - 1, to))]); }
    else if (e.key === 'Enter') { e.preventDefault(); copyForm.requestSubmit(); }
  };
  copyDialog.hidden = false;
  setTimeout(() => (selected ? box : $('copy-cancel')).focus());

  return new Promise((resolve) => {
    closeDialog = (result) => {
      closeDialog = null;
      copyDialog.hidden = true;
      copyForm.onsubmit = null;
      box.replaceChildren();
      resolve(result || null);
    };
    copyForm.onsubmit = (e) => {
      e.preventDefault();
      if (selected) closeDialog(targets[options.indexOf(selected)]);
    };
  });
}
$('copy-cancel').onclick = () => closeDialog?.(null);
copyDialog.addEventListener('mousedown', (e) => { if (e.target === copyDialog) closeDialog?.(null); });

async function copyToList(id) {
  const site = findSite(id);
  if (!site) return;
  const l = await openCopyDialog(site);
  // Meanwhile the bookmark or the list may have been removed.
  if (!l || !lists.includes(l)) { logAction(`copy of ${siteRef(id)} cancelled`); return; }
  copySite(site, l);
}

// ---------- export ----------
//
// "Export bookmarks..." on the Home: the sites of all the lists, one folder
// per list (current one first, as on the Home), all selected at first.
// The chosen ones are saved by the main process as an HTML bookmark file
// (see bookmarks.js), with the same folders, which browsers can import.

const exportDialog = $('export-dialog'), exportForm = $('export-form');
const exportOk = $('export-ok'), exportError = $('export-error');

const exportPicker = treePicker({
  container: $('ex-tree'),
  search: $('ex-search'),
  allBox: $('ex-all'),
  idOf: (n) => n.id,
  empty: () => t('exportDialog.empty'),
  onChange: () => updateExportOk(),
});

const hasSites = () => lists.some((l) => l.sites.length);

function updateExportOk() {
  const n = exportPicker.selected.size;
  exportOk.textContent = n === 0 ? t('exportDialog.none') : t(n === 1 ? 'exportDialog.one' : 'exportDialog.other', { count: n });
  exportOk.disabled = n === 0;
}

function exportTree() {
  const cur = currentList();
  return [cur, ...lists.filter((l) => l !== cur)]
    .filter((l) => l.sites.length)
    .map((l) => ({ title: listName(l), children: l.sites.map((s) => ({ id: s.id, title: siteName(s), url: s.url })) }));
}

function openExportDialog() {
  closeDialog?.(null);   // one dialog at a time
  $('ex-search').value = '';
  exportError.textContent = '';
  exportPicker.setTree(exportTree(), { open: 'all', selectAll: true });
  exportDialog.hidden = false;
  setTimeout(() => $('ex-search').focus());

  return new Promise((resolve) => {
    closeDialog = (result) => {
      closeDialog = null;
      exportDialog.hidden = true;
      exportForm.onsubmit = null;
      exportPicker.setTree(null);
      resolve(!!result);
    };
    exportForm.onsubmit = async (e) => {
      e.preventDefault();
      const chosen = exportPicker.selected;
      const folders = exportPicker.tree
        .map((f) => ({ title: f.title, sites: f.children.filter((s) => chosen.has(s.id)).map(({ title, url }) => ({ title, url })) }))
        .filter((f) => f.sites.length);
      if (!folders.length) return;
      exportError.textContent = '';
      exportOk.disabled = true;
      const res = await window.overlay.exportBookmarks(folders);
      if (exportDialog.hidden) return;   // closed meanwhile
      updateExportOk();
      if (!res) return;                  // the save dialog was cancelled
      if (res.error) { exportError.textContent = t('exportDialog.error'); return; }
      closeDialog(true);
    };
  });
}
$('export-btn').onclick = openExportDialog;
$('import-btn').onclick = importBookmarks;
$('export-cancel').onclick = () => closeDialog?.(null);
exportDialog.addEventListener('mousedown', (e) => { if (e.target === exportDialog) closeDialog?.(null); });

// ---------- About dialog ----------
//
// From the button at the top of the Home: version (and the newer one, see
// renderUpdate), versions of Electron and system, links to the project
// (opened by main.js in the system browser, by name) and "Copy
// information", the same in English for a bug report (written by main.js).

const aboutDialog = $('about-dialog'), aboutCopy = $('about-copy');
let about = null;   // state.about: versions and system
let copiedTimer = null;

function openAboutDialog() {
  closeDialog?.(null);   // one dialog at a time
  logAction('about dialog opened');
  $('about-system').textContent =
    `Electron ${about.electron} · Chromium ${about.chrome} · Node ${about.node}
` +
    `${about.os} ${about.osVersion} (${about.arch})${about.store ? ' · Microsoft Store' : ''}`;
  clearTimeout(copiedTimer);
  aboutCopy.textContent = t('about.copy');
  aboutDialog.hidden = false;
  setTimeout(() => $('about-close').focus());
  return new Promise((resolve) => {
    closeDialog = () => {
      closeDialog = null;
      aboutDialog.hidden = true;
      resolve();
    };
  });
}
$('about-btn').onclick = openAboutDialog;
$('about-close').onclick = () => closeDialog?.(null);
aboutDialog.addEventListener('mousedown', (e) => { if (e.target === aboutDialog) closeDialog?.(null); });
for (const a of aboutDialog.querySelectorAll('a[data-link]')) {
  a.onclick = (e) => { e.preventDefault(); window.overlay.openAboutLink(a.dataset.link); };
}
aboutCopy.onclick = async () => {
  await window.overlay.copyAbout();
  aboutCopy.textContent = t('about.copied');
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { aboutCopy.textContent = t('about.copy'); }, 2000);
};
$('about-more').onclick = () => {
  logAction('welcome panel opened from About');
  openWelcome({ kind: 'install', steps: welcomeIntro }, false);
};

// ---------- welcome panel ----------
//
// Shown at startup after an install or an update (state.welcome, decided by
// main.js with welcome.js), and from About ("How it works", the steps of
// state.welcomeIntro). Its content is a sequence of steps, one shown at a
// time, each a section of the panel (data-step): the introduction (what
// the app is and how to show it, then a step per feature, a description
// and a picture); after an update, a general step (the version, where to
// see every feature again), then the steps of the features newer than
// the version last used (marked "New in version"), then the other
// highlights of the versions since then, other content tied to a version. Back
// and Next move between them; on the last one the button closes the panel.
// The panel of the startup closes only with that button, which tells
// main.js ('welcome:close', prefs.lastVersion): hidden with it open, the
// overlay shows it again on the same step. The one of About closes as the
// other dialogs.

const welcomePanel = $('welcome');
const welcomeBack = $('welcome-back'), welcomeNext = $('welcome-next');
let welcomeContent = null;    // what the panel shows, null when closed
let welcomeIntro = [];        // steps of the introduction (state.welcomeIntro)
let welcomeSteps = [];        // the steps the page has a section for
let welcomeStep = 0;          // index of the step shown
let welcomeStartup = false;   // the panel of the startup, not closed yet
const TRAY_TEXT = { win32: 'welcome.trayWindows', darwin: 'welcome.trayMac' };
const stepSection = (id) => welcomePanel.querySelector(`.welcome-step[data-step="${id}"]`);

function renderWelcome() {
  const w = welcomeContent;
  if (!w) return;
  $('welcome-title').textContent = t(w.kind === 'install' ? 'welcome.installTitle' : 'welcome.updateTitle');
  const step = welcomeSteps[welcomeStep];
  for (const section of welcomePanel.querySelectorAll('.welcome-step')) section.hidden = section.dataset.step !== step.id;
  // A feature new for who updates: the version that brought it.
  $('welcome-new').hidden = !step.since;
  if (step.since) $('welcome-new').textContent = t('welcome.new', { version: shortVersion(step.since) });
  if (step.id === 'welcome') renderWelcomeIntro();
  if (step.id === 'updated') $('welcome-updated').textContent = t('welcome.updated', { version: shortVersion(step.version) });
  if (step.id === 'notes') renderWelcomeNotes(step.notes, welcomeSteps.some((s) => s.since));
  if (step.id === 'startAtLogin') refreshLoginItem();
  const last = welcomeStep === welcomeSteps.length - 1;
  $('welcome-progress').hidden = welcomeSteps.length < 2;
  $('welcome-progress').textContent = t('welcome.progress', { step: welcomeStep + 1, total: welcomeSteps.length });
  welcomeBack.hidden = welcomeStep === 0;
  welcomeNext.textContent = !last ? t(stepSection(welcomeSteps[welcomeStep + 1].id).dataset.nextLabel || 'welcome.next')
    : !welcomeStartup ? t('about.close')
    : t(w.kind === 'install' ? 'welcome.start' : 'welcome.continue');
}

// The shortcut in a <kbd> within its sentence, and where the tray icon is.
function renderWelcomeIntro() {
  const line = $('welcome-shortcut');
  if (currentShortcut) {
    const [before, after = ''] = t('welcome.shortcut').split('{shortcut}');
    const kbd = document.createElement('kbd');
    kbd.textContent = OverlayAccelerator.acceleratorLabel(currentShortcut, os);
    line.replaceChildren(before, kbd, after);
  } else {
    line.textContent = t('welcome.shortcutNone');
  }
  $('welcome-tray').textContent = t(TRAY_TEXT[os] ?? 'welcome.trayLinux');
}

// "1.1" for 1.1.0.
const shortVersion = (version) => version.replace(/\.0$/, '');

// The highlights of each version: one item per line of its text. `others`:
// after the steps of the features, the other highlights.
function renderWelcomeNotes(notes, others) {
  $('welcome-notes').replaceChildren(...notes.flatMap(({ version, key }) => {
    const title = document.createElement('h2');
    title.textContent = t(others ? 'welcome.otherNotes' : 'welcome.version', { version: shortVersion(version) });
    const items = document.createElement('ul');
    items.append(...t(key).split('\n').map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    return [title, items];
  }));
}

// Returns false if there is no step to show (none the page knows).
function openWelcome(content, startup) {
  closeDialog?.(null);   // one dialog at a time
  const steps = content.steps.filter((s) => stepSection(s.id));
  if (!steps.length) return false;
  welcomeContent = content;
  welcomeSteps = steps;
  welcomeStep = 0;
  welcomeStartup = startup;
  renderWelcome();
  welcomePanel.hidden = false;
  closeDialog = closeWelcomeDialog;
  setTimeout(() => welcomeNext.focus());
  return true;
}
// Esc, a click outside, another dialog opening: the panel of the startup stays.
function closeWelcomeDialog() {
  if (!welcomeStartup) hideWelcome();
}
function hideWelcome() {
  if (closeDialog === closeWelcomeDialog) closeDialog = null;
  welcomePanel.hidden = true;
  welcomeContent = null;
}
function finishWelcome() {
  if (welcomeStartup) {
    welcomeStartup = false;
    window.overlay.closeWelcome();
  }
  hideWelcome();
}
function goToWelcomeStep(index) {
  welcomeStep = index;
  renderWelcome();
  welcomeNext.focus();
}
welcomeNext.onclick = () => {
  if (welcomeStep < welcomeSteps.length - 1) goToWelcomeStep(welcomeStep + 1);
  else finishWelcome();
};
welcomeBack.onclick = () => { if (welcomeStep > 0) goToWelcomeStep(welcomeStep - 1); };
welcomePanel.addEventListener('mousedown', (e) => { if (e.target === welcomePanel) closeDialog?.(null); });

// When the window gets focus, the keyboard goes to the open site
// (otherwise it would stay on the page holding the tabs), unless
// a dialog is open.
window.addEventListener('focus', () => {
  if (isSite(active) && !closeDialog) webviews.get(active)?.focus();
});

// While a dialog is open the keyboard stays in it (the dialogs are modal).
// Chromium can hand the focus to a site's page behind it on its own: on
// macOS, on a slow machine, a few ms after the dialog took the focus,
// without any focus() of ours (#45); `inert` does not prevent it. The
// focus then goes back to the dialog's element that had it last.
// Remembered with the opening of the dialog it belongs to (each opening
// sets a new closeDialog): a dialog shown again does not get back the
// element of the previous time (the Cancel clicked then).
let dialogFocus = null;   // { element, owner: closeDialog }
document.addEventListener('focusin', (e) => {
  if (closeDialog && e.target.closest?.('.modal')) dialogFocus = { element: e.target, owner: closeDialog };
});
window.addEventListener('blur', () => {
  // A blur of the page with a webview focused: the focus went into the
  // site's page, the window still has it (otherwise the dialog's element
  // stays the active one).
  if (!closeDialog || document.activeElement?.tagName !== 'WEBVIEW') return;
  setTimeout(() => {
    const dialog = [...document.querySelectorAll('.modal')].find((m) => !m.hidden);
    if (!closeDialog || !dialog || document.activeElement?.tagName !== 'WEBVIEW') return;
    const usable = (el) => el && dialog.contains(el) && !el.disabled && el.checkVisibility();
    const last = dialogFocus?.owner === closeDialog ? dialogFocus.element : null;
    const target = usable(last) ? last
      : [...dialog.querySelectorAll('[tabindex="0"], input, select, textarea, button')].find(usable);
    if (!target) return;
    logAction('focus taken back by the dialog');
    target.focus();
  });
});

homeBtn.onclick = () => activate(null);
browseBtn.onclick = () => activate(BROWSE);
// As on the sites' tabs (renderTabs and the keys of tabsEl).
browseBtn.oncontextmenu = (e) => {
  e.preventDefault();
  openTabMenu(BROWSE, e.button !== 2 && !e.ctrlKey);
};
browseBtn.onkeydown = (e) => {
  if (!window.overlay.isMac || e.key !== 'F10' || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  e.preventDefault();
  openTabMenu(BROWSE, true);
};
historyBtn.onclick = () => activate(HISTORY);
settingsBtn.onclick = () => activate(SETTINGS);

// ---------- zoom button ----------
//
// A click zooms the window or brings it back (see 'window zoom' in main.js);
// held, or with the right click, Shift+F10 or the Menu key, it opens the
// menu under the button: the zoom, the saved positions (each with its button
// to remove it) and saving the current one. Closed as the other menus (see
// 'menus and panels').
// Opened by holding, the item under the pointer when the button is released
// is chosen, as in the system menus.
const zoomBtn = $('zoom-btn'), zoomMenu = $('zoom-menu');
const zoomPopup = makePopup(zoomMenu, zoomBtn, { below: true });
const closeZoomMenu = () => zoomPopup.close();
const ZOOM_HOLD = 400;   // ms
let zoomHold = null, zoomHeld = false;
let zoomDragging = false;   // held, the mouse button not released yet
const cancelZoomHold = () => { clearTimeout(zoomHold); zoomHold = null; };

function renderZoomMenu(state, focusIndex = null) {
  const item = (text, onclick, role = 'menuitem') => {
    const b = button(text, onclick);
    b.className = 'zoom-item';
    b.setAttribute('role', role);
    return b;
  };
  const rows = [item(t(state.zoomed ? 'window.restore' : 'window.zoom'), () => {
    closeZoomMenu();
    window.overlay.zoomWindow();
  })];
  const sep = el('div', 'zoom-sep');
  sep.setAttribute('role', 'separator');
  rows.push(sep);
  // The positions on two columns.
  const grid = el('div', 'zoom-positions');
  state.positions.forEach((p, index) => {
    const row = el('div', 'zoom-position');
    // The drawing of the position; its screen and size in words for the
    // screen readers and in the tooltip.
    const apply = item('', () => {
      closeZoomMenu();
      window.overlay.applyWindowPosition(index);
    }, 'menuitemradio');
    const description = `${screenName(p.preview.name)} · ${t('window.position', p)}`;
    apply.setAttribute('aria-label', description);
    apply.title = p.preview.model ? `${description} · ${p.preview.model}` : description;
    apply.append(screenDrawing(p.preview, POSITION_HEIGHT));
    apply.setAttribute('aria-checked', String(p.current));
    apply.disabled = !p.visible;
    const remove = iconButton(CLOSE_ICON, t('window.removePosition'), async () => {
      renderZoomMenu(await window.overlay.removeWindowPosition(index), index);
    }, 'zoom-remove');
    remove.setAttribute('role', 'menuitem');
    row.append(apply, remove);
    grid.append(row);
  });
  if (state.positions.length) rows.push(grid);
  const save = item(t('window.savePosition'), async () => {
    closeZoomMenu();
    await window.overlay.saveWindowPosition();
  });
  save.disabled = !state.canSave;
  rows.push(save);
  zoomMenu.replaceChildren(...rows);
  // After a removal: the focus on the next position's button, if any.
  if (focusIndex !== null) {
    const removes = zoomMenu.querySelectorAll('.zoom-remove');
    (removes[Math.min(focusIndex, removes.length - 1)] ?? zoomMenuItems()[0])?.focus();
  }
}

// In each saved position, the screen it is on, at most `height` px high,
// with the window where it puts it (screenPreview in window-zoom.js) and the
// screen's name in its middle, under the window (seen through it).
const POSITION_HEIGHT = 72;

function screenName({ key, n }) {
  const where = t(`screen.${key}`);
  return n > 1 ? t('screen.numbered', { name: where, n }) : where;
}

function screenDrawing({ name, aspect, window: w }, height) {
  const screenBox = el('span', 'zoom-preview-screen');
  screenBox.style.aspectRatio = String(aspect);
  // A screen turned upright is narrower.
  screenBox.style.width = `${Math.round(height * aspect)}px`;
  const windowBox = el('span', 'zoom-preview-window');
  const percent = (f) => `${f * 100}%`;
  Object.assign(windowBox.style, { left: percent(w.left), top: percent(w.top), width: percent(w.width), height: percent(w.height) });
  screenBox.append(el('span', 'zoom-preview-name', screenName(name)), windowBox);
  return screenBox;
}

const zoomMenuItems = () => [...zoomMenu.querySelectorAll('button:not(:disabled)')];

async function openZoomMenu(keyboard = false) {
  const state = await window.overlay.zoomMenuState();
  renderZoomMenu(state);
  zoomPopup.open();
  if (keyboard) zoomMenuItems()[0]?.focus();
}

zoomBtn.onpointerdown = (e) => {
  if (e.button !== 0) return;
  zoomHeld = false;
  cancelZoomHold();
  zoomHold = setTimeout(() => { zoomHold = null; zoomHeld = zoomDragging = true; openZoomMenu(); }, ZOOM_HOLD);
};
document.addEventListener('pointerup', (e) => {
  if (!zoomDragging || e.button !== 0) return;
  zoomDragging = false;
  // Not the removal of a position: only by its own click.
  const item = e.target.closest?.('#zoom-menu button:not(.zoom-remove)');
  if (item && !item.disabled && !zoomMenu.hidden) item.click();
});
zoomBtn.onpointerup = cancelZoomHold;
zoomBtn.onpointerleave = cancelZoomHold;
zoomBtn.onpointercancel = cancelZoomHold;
zoomBtn.onclick = () => {
  // The click that ends a hold: the menu was opened instead.
  if (zoomHeld) { zoomHeld = false; return; }
  closeZoomMenu();
  window.overlay.zoomWindow();
};
zoomBtn.oncontextmenu = (e) => {
  e.preventDefault();
  cancelZoomHold();
  // Shift+F10 and the Menu key come with no button pressed.
  openZoomMenu(e.button !== 2);
};
// On macOS Shift+F10 opens no context menu: by hand, as on the Browse tab.
zoomBtn.onkeydown = (e) => {
  if (!window.overlay.isMac || e.key !== 'F10' || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  e.preventDefault();
  openZoomMenu(true);
};
zoomMenu.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = zoomMenuItems();
  const i = items.indexOf(document.activeElement);
  const next = e.key === 'ArrowDown' ? i + 1 : (i < 0 ? items.length : i) - 1;
  items[(next + items.length) % items.length]?.focus();
});
window.overlay.onZoomed((zoomed) => {
  zoomBtn.classList.toggle('zoomed', zoomed);
  // Maximized or restored meanwhile (a double click on the bar): the zoom
  // menu would show what no longer is.
  closePopup();
});
window.overlay.onMoved(closePopup);

window.overlay.onSettings(() => activate(SETTINGS));
$('add-tab').onclick = promptAddTab;
window.overlay.onHome(() => activate(null));

// ---------- shortcut ----------

const shortcutEl = $('shortcut'), shortcutHint = $('shortcut-hint');
const changeBtn = $('shortcut-change');
let capturing = false;
let currentShortcut = null;
let defaultShortcut = null;   // the platform's, from main.js
let os = null;                // process.platform, for the names of the keys

function showShortcut(acc, msg, isError) {
  shortcutEl.textContent = acc ? OverlayAccelerator.acceleratorLabel(acc, os) : t('shortcut.none');
  shortcutHint.textContent = msg || '';
  shortcutHint.classList.toggle('err', !!isError);
}

// Converts a KeyboardEvent into the key of an Electron accelerator.
// e.code (physical key) is used so the result does not depend on the layout.
const CODE_KEYS = {
  Space: 'Space', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace',
  Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
};
function keyFromCode(code) {
  let m;
  if ((m = code.match(/^Key([A-Z])$/))) return m[1];
  if ((m = code.match(/^Digit(\d)$/))) return m[1];
  if ((m = code.match(/^Numpad(\d)$/))) return 'num' + m[1];
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  return CODE_KEYS[code] ?? null;
}

function startCapture() {
  capturing = true;
  window.overlay.suspendShortcut(true);
  shortcutEl.classList.add('capturing');
  showShortcut('…', t('shortcut.press'));
  changeBtn.disabled = true;
}
function endCapture() {
  capturing = false;
  shortcutEl.classList.remove('capturing');
  changeBtn.disabled = false;
}
// Cancels the capture and re-enables the current shortcut.
function cancelCapture() {
  if (!capturing) return;
  endCapture();
  window.overlay.suspendShortcut(false);
  showShortcut(currentShortcut);
}
async function applyShortcut(acc) {
  const res = await window.overlay.setShortcut(acc);
  currentShortcut = res.shortcut;
  if (res.ok) showShortcut(res.shortcut, t('shortcut.updated'));
  else showShortcut(res.shortcut, res.error, true);
}
window.addEventListener('blur', cancelCapture);

document.addEventListener('keydown', async (e) => {
  if (!capturing) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
    cancelCapture();
    return;
  }
  const key = keyFromCode(e.code);
  if (!key) return;   // modifier alone or unsupported key: wait for the next one
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  // Without modifiers only function keys are allowed, so as not to
  // "steal" from the whole system a key normally used for typing.
  if (!mods.length && !/^F\d+$/.test(key)) {
    showShortcut('…', t('shortcut.needModifier', { meta: OverlayAccelerator.metaKeyName(os) }), true);
    return;
  }
  endCapture();
  await applyShortcut([...mods, key].join('+'));
}, true);

changeBtn.onclick = startCapture;
$('shortcut-reset').onclick = () => { cancelCapture(); applyShortcut(defaultShortcut); };

// ---------- options ----------
//
// Each checkbox is bound to a `settings` key in prefs.json and is applied
// immediately. To add an option: an entry in OPTIONS and its default in
// main.js (DEFAULT_SETTINGS).

const OPTIONS = {
  hideOnBlur: $('opt-hide-on-blur'), checkUpdates: $('opt-check-updates'), verboseLog: $('opt-verbose-log'),
  keepDownloads: $('opt-keep-downloads'),
};
$('show-log').onclick = () => window.overlay.showLog();
$('clear-log').onclick = async () => {
  const ok = await openDialog({ message: t('settings.clearLogConfirm'), okLabel: t('settings.clearLog'), danger: true });
  if (!ok) return;
  const done = await window.overlay.clearLog();
  $('log-hint').textContent = t(done ? 'settings.logCleared' : 'settings.logClearError');
  $('log-hint').classList.toggle('err', !done);
};

function initOptions(settings) {
  for (const [key, input] of Object.entries(OPTIONS)) {
    input.checked = !!settings[key];
    input.onchange = () => window.overlay.setSetting(key, input.checked);
  }
}
// Changed elsewhere (hideOnBlur from the tray menu).
window.overlay.onSettingChanged((key, value) => { if (OPTIONS[key]) OPTIONS[key].checked = !!value; });

// ---------- start at login ----------
//
// The same option in the Settings and in a step of the welcome panel
// ('startAtLogin', see welcome.js): a checkbox, applied at once on click.
// Its state is the system's (see 'start at login' in main.js): it comes
// with state.loginItem and is read again whenever the option comes into
// sight, since the user may change it from the system's settings too.
// Where the app can only open the system's settings (Microsoft Store
// version) a text and a button take the checkbox's place; on macOS, when
// the system asks the user to allow it, the same below the checkbox.
// null: not offered here, the option is hidden (and main.js leaves the
// step out of the panel); run from the sources (npm start), the option is
// shown disabled, its tooltip says why.

const loginItemBoxes = [$('login-item-setting'), $('login-item-welcome')];
let loginItem = null;   // { enabled, approval }, { manual: true }, { development: true } or null

function renderLoginItem() {
  $('login-item-setting').hidden = !loginItem;
  if (!loginItem) return;
  const note = loginItem.manual ? 'manual' : loginItem.approval ? 'approval' : null;
  for (const box of loginItemBoxes) {
    const el = (cls) => box.querySelector(cls);
    box.classList.toggle('manual', !!loginItem.manual);
    el('.login-item-switch').hidden = !!loginItem.manual;
    el('.login-item-check').checked = !!loginItem.enabled;
    el('.login-item-check').disabled = !!loginItem.development;
    el('.login-item-switch').title = loginItem.development ? t('loginItem.development') : '';
    el('.login-item-system').hidden = !note;
    if (!note) continue;
    el('.login-item-note').textContent = t(note === 'manual' ? 'loginItem.manual' : 'loginItem.approval');
    el('.login-item-open').textContent = t(note === 'manual' ? 'loginItem.openWindows' : 'loginItem.openMac');
  }
}
async function refreshLoginItem() {
  if (!loginItem) return;
  loginItem = await window.overlay.loginItem();
  renderLoginItem();
}
for (const box of loginItemBoxes) {
  const check = box.querySelector('.login-item-check');
  check.onchange = async () => {
    loginItem = await window.overlay.setLoginItem(check.checked);
    renderLoginItem();
  };
  box.querySelector('.login-item-open').onclick = () => window.overlay.openLoginItemSettings();
}

// ---------- browsing history ----------
//
// Recorded by main.js (see getWebview): here only how long it is kept and
// "Clear history".

const historyDaysSelect = $('opt-history-days'), historyHint = $('history-hint');
let historyChoices = [];
let historyDays = 90;

function renderHistoryDays() {
  historyDaysSelect.replaceChildren(...historyChoices.map((d) => new Option(t('settings.days', { count: d }), String(d))));
  historyDaysSelect.value = String(historyDays);
}

function initHistory(choices, days) {
  historyChoices = choices;
  historyDays = days;
  renderHistoryDays();
  historyDaysSelect.onchange = () => {
    historyDays = Number(historyDaysSelect.value);
    window.overlay.setSetting('historyDays', historyDays);
  };
}

$('history-clear').onclick = async () => {
  const ok = await openDialog({ message: t('settings.historyClearConfirm'), okLabel: t('settings.historyClear'), danger: true });
  if (!ok) return;
  const done = await window.overlay.clearHistory();
  historyHint.textContent = t(done ? 'settings.historyCleared' : 'settings.historyClearError');
  historyHint.classList.toggle('err', !done);
};

// ---------- History page ----------
//
// The browsing history kept by main.js (see 'browsing history' there),
// grouped by host and searched here (history.js, window.OverlayHistory):
// asked again when the page opens, when the overlay is shown again and after
// a deletion. Nothing of it goes to the log, the searches neither.

const OH = OverlayHistory;
const historySearch = $('history-search'), historyOnly = $('history-only');
const historyGroups = $('history-groups'), historyEmpty = $('history-empty');
const HISTORY_PAGES_SHOWN = 10;   // pages of a group shown before "Show all"
let historyData = { entries: [], icons: {} };
let historyOnlyList = false;      // "Only <list>": kept until the app is closed
const historyOpen = new Map();    // host -> expanded or not, as chosen (default: the first group only)
const historyAll = new Set();     // hosts showing all their pages
// Generic icon of a site without favicon: Material Icons "public" (Apache 2.0).
const SITE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/></svg>';
const CHEVRON_ICON = '<svg class="icon hg-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>';

async function loadHistoryPage() {
  historyData = await window.overlay.history();
  if (active === HISTORY) renderHistoryPage();
}

// When a page was visited: how long ago today ("5 min ago"), otherwise the
// day and time.
function visitTime(time) {
  const age = OH.visitAge(time, Date.now());
  if (!age) return new Date(time).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  if (age.minutes === 0) return t('history.justNow');
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto', style: 'short' });
  return age.minutes !== undefined ? rtf.format(-age.minutes, 'minute') : rtf.format(-age.hours, 'hour');
}

function iconButton(icon, label, onclick, className) {
  const b = button('', onclick);
  b.className = `dl-icon ${className}`;
  b.innerHTML = icon;
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}

function historyRow(e) {
  const row = el('div', 'he');
  const open = button('', () => {
    logAction('history: page opened in Browse');
    browseTo(e.url);
  });
  open.className = 'he-open';
  open.title = e.url;
  open.append(el('span', 'he-title', e.title || e.url), el('span', 'he-url', e.url));
  const time = el('span', 'he-time', visitTime(e.lastVisit));
  const add = button(t('nav.pin'), () => addFromHistory(e));
  add.className = 'he-add';
  add.disabled = !!pageMatch(e.url);
  if (add.disabled) add.title = t('history.inList');
  const remove = iconButton(CLOSE_ICON, t('history.delete'), async () => {
    if (await window.overlay.removeHistoryEntry(e.url)) loadHistoryPage();
  }, 'he-delete');
  row.append(open, time, add, remove);
  return row;
}

function historyGroup(group, expanded, query) {
  const section = el('section', 'hg');
  section.dataset.host = group.host;
  const head = el('div', 'hg-head');
  const toggle = button('', () => {
    historyOpen.set(group.host, !expanded);
    renderHistoryPage();
  });
  toggle.className = 'hg-toggle';
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.disabled = !!query;
  const icon = historyData.icons[group.host];
  let iconEl;
  if (icon) { iconEl = el('img', 'hg-icon'); iconEl.src = icon; iconEl.alt = ''; } else { iconEl = el('span', 'hg-icon'); iconEl.innerHTML = SITE_ICON; }
  const count = group.entries.length;
  toggle.innerHTML = CHEVRON_ICON;
  toggle.append(iconEl, el('span', 'hg-host', group.host),
    el('span', 'hg-count', t(count === 1 ? 'history.pages.one' : 'history.pages.other', { count })),
    el('span', 'hg-time', visitTime(group.lastVisit)));
  const remove = iconButton(CLOSE_ICON, t('history.deleteSite'), () => deleteHistoryHost(group.host), 'hg-delete');
  head.append(toggle, remove);
  section.append(head);
  if (!expanded) return section;
  const all = !!query || historyAll.has(group.host) || count <= HISTORY_PAGES_SHOWN;
  const pages = el('div', 'hg-pages');
  pages.append(...(all ? group.entries : group.entries.slice(0, HISTORY_PAGES_SHOWN)).map(historyRow));
  section.append(pages);
  if (!all) {
    const more = button(t('history.showAll', { count }), () => {
      historyAll.add(group.host);
      renderHistoryPage();
    });
    more.className = 'hg-more';
    section.append(more);
  }
  return section;
}

function renderHistoryPage() {
  const cur = currentList();
  $('history-only-label').textContent = t('history.onlyList', { list: listName(cur) });
  historyOnly.checked = historyOnlyList;
  const query = historySearch.value.trim();
  const groups = OH.groupHistory(historyData.entries, { query, list: historyOnlyList ? cur.match : undefined });
  // The keyboard stays on the group it was in (its header), the rows being built again.
  const focusHost = document.activeElement?.closest('#history-groups .hg')?.dataset.host;
  historyGroups.replaceChildren(...groups.map((g, i) => historyGroup(g, !!query || (historyOpen.get(g.host) ?? i === 0), query)));
  if (focusHost) {
    const head = [...historyGroups.children].find((g) => g.dataset.host === focusHost);
    head?.querySelector(query ? '.hg-delete' : '.hg-toggle').focus();
  }
  historyEmpty.hidden = groups.length > 0;
  historyEmpty.textContent = query ? t('history.noMatch') : t('history.none');
}

// "Add to the list": the page becomes a bookmark at the end of the current
// list, with its title and the favicon of its site.
function addFromHistory(e) {
  const url = normalizeUrl(e.url);
  if (!url || pageMatch(url)) return;
  const site = { id: crypto.randomUUID(), url, title: e.title || null };
  const icon = historyData.icons[OH.historyHost(url)];
  if (icon) site.icon = icon;
  materialize(currentList()).sites.push(site);
  logAction(`site added from the history: ${siteRef(site.id)}`);
  save();
  render();
  if (!site.title) resolveTitle(site);
}

async function deleteHistoryHost(host) {
  const count = OH.ofHost(historyData.entries, host).length;
  const ok = await openDialog({
    message: t(count === 1 ? 'history.deleteSiteConfirm.one' : 'history.deleteSiteConfirm.other', { host, count }),
    okLabel: t('history.delete'),
    danger: true,
  });
  if (!ok) return;
  await window.overlay.removeHistoryHost(host);
  historyOpen.delete(host);
  historyAll.delete(host);
  loadHistoryPage();
}

historySearch.oninput = renderHistoryPage;
historyOnly.onchange = () => {
  historyOnlyList = historyOnly.checked;
  renderHistoryPage();
};

// ---------- downloads ----------
//
// Kept by main.js (see 'downloads' there), which sends them at every change
// ({ entries, panel }: all those known and the ids of the panel's), without
// their path: the page acts on them by id. Shown by the button in the tab
// bar (only while there is a download to show, with the progress of those
// in progress around its icon), its panel (those of the session) and the
// download history page (all of them, by day, with search and filter by
// list), opened from the panel, the Settings and Ctrl+J (Cmd+Shift+J on
// macOS). The rows are kept while only the progress changes, so that a
// click on their buttons is not lost.

const DL = OverlayDownloads;
const FOLDER_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z"/></svg>';
let downloads = { entries: [], panel: [] };
const downloadsRing = $('downloads-ring'), downloadsPanelList = $('downloads-panel-list');
const downloadsSearch = $('downloads-search'), downloadsFilter = $('downloads-filter');
const downloadsGroups = $('downloads-groups'), downloadsEmpty = $('downloads-empty');
let downloadsFilterLists = [];   // the list of each option of the filter but the first (all)
const downloadRows = new Map();  // `${where}:${id}` -> { sig, row, meta, fill }
const dayHeads = new Map();      // `${date}` -> { sig, head }

function setDownloads(state) {
  downloads = state;
  renderDownloads();
}
window.overlay.onDownloads(setDownloads);

function renderDownloads() {
  renderDownloadsButton();
  if (!downloadsPanel.hidden) renderDownloadsPanel();
  if (active === DOWNLOADS) renderDownloadsPage();
}

// The list a download comes from: the site's tab's, the list in use for
// the Browse tab and the popups (see addDownload in main.js).
window.overlay.onDownloadWhichList((id, contentsId) => {
  let l = null;
  for (const [sid, wv] of webviews) {
    let wid = null;
    try { wid = wv.getWebContentsId(); } catch { /* not attached yet */ }
    if (wid === contentsId) { l = sid === BROWSE ? currentList() : listOfSite(sid); break; }
  }
  window.overlay.downloadList(id, (l ?? currentList()).match);
});

const listLabel = (match) => listName(lists.find((l) => sameMatch(l.match, match)) ?? { match });
const formatSize = (bytes) => DL.formatSize(bytes, i18n.language);

function downloadStatus(e) {
  if (e.state === 'progressing') {
    return e.size ? t('downloads.progress', { received: formatSize(e.received ?? 0), total: formatSize(e.size) })
      : formatSize(e.received ?? 0);
  }
  if (e.state === 'completed') return e.missing ? t('downloads.missing') : formatSize(e.size);
  return t(e.state === 'cancelled' ? 'downloads.cancelled' : 'downloads.failed');
}

function downloadMeta(e, page) {
  if (!page) return [downloadStatus(e), e.site].filter(Boolean).join(' · ');
  const time = new Date(e.time).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' });
  const list = e.list === undefined ? '' : listLabel(e.list);
  return [downloadStatus(e), time, e.site, list].filter(Boolean).join(' · ');
}

const downloadPercent = (e) => (e.size ? Math.min(100, ((e.received ?? 0) / e.size) * 100) : 0);

// The row of a download in the panel or in the history page (`page`): its
// name, size or progress, state, and what can be done with it.
function downloadRow(e, page) {
  const key = `${page ? 'page' : 'panel'}:${e.id}`;
  const sig = JSON.stringify([e.name, e.state, e.missing, e.runnable, e.site, e.list === undefined ? null : listLabel(e.list),
    e.state === 'progressing' ? !!e.size : e.size, i18n.language]);
  const cached = downloadRows.get(key);
  if (cached?.sig === sig) {
    cached.meta.textContent = downloadMeta(e, page);
    if (cached.fill) cached.fill.style.width = `${downloadPercent(e)}%`;
    return cached.row;
  }
  const row = el('div', `dl ${e.state}${e.missing ? ' missing' : ''}`);
  row.dataset.id = e.id;
  const info = el('div', 'dl-info');
  const name = el('div', 'dl-name', e.name);
  name.title = e.name;
  const meta = el('div', 'dl-meta', downloadMeta(e, page));
  info.append(name, meta);
  let fill = null;
  if (e.state === 'progressing') {
    const bar = el('div', `dl-progress${e.size ? '' : ' indeterminate'}`);
    fill = el('div');
    fill.style.width = `${downloadPercent(e)}%`;
    bar.append(fill);
    info.append(bar);
  }
  const actions = el('div', 'dl-actions');
  if (e.state === 'progressing') {
    actions.append(button(t('downloads.cancel'), () => window.overlay.cancelDownload(e.id)));
  }
  if (e.state === 'completed' && !e.missing) {
    // Material Icons "folder_open" (Apache 2.0); the text in the tooltip.
    const folder = button('', () => window.overlay.showDownload(e.id));
    folder.className = 'dl-icon';
    folder.innerHTML = FOLDER_ICON;
    folder.title = t('downloads.showInFolder');
    folder.setAttribute('aria-label', t('downloads.showInFolder'));
    actions.append(folder);
    // Programs and scripts are not started from here (see downloadFileAction in main.js).
    if (!e.runnable) actions.append(button(t('downloads.open'), () => window.overlay.openDownload(e.id)));
  }
  if (page && e.state !== 'progressing') {
    const remove = button('', () => window.overlay.removeDownload(e.id));
    remove.className = 'dl-icon dl-remove';
    remove.innerHTML = CLOSE_ICON;
    remove.title = t('downloads.remove');
    remove.setAttribute('aria-label', t('downloads.remove'));
    actions.append(remove);
  }
  row.append(info, actions);
  downloadRows.set(key, { sig, row, meta, fill });
  return row;
}

// Replaces the children only if they changed (the same rows in the same
// order are left in place).
function syncChildren(container, nodes) {
  const same = container.children.length === nodes.length && nodes.every((n, i) => container.children[i] === n);
  if (!same) container.replaceChildren(...nodes);
}

function forgetRows() {
  const ids = new Set(downloads.entries.map((e) => e.id));
  for (const key of downloadRows.keys()) if (!ids.has(key.slice(key.indexOf(':') + 1))) downloadRows.delete(key);
}

// ----- button -----

function renderDownloadsButton() {
  const { entries } = downloads;
  downloadsBtn.hidden = entries.length === 0;
  if (downloadsBtn.hidden) closeDownloadsPanel();
  const progressing = entries.filter((e) => e.state === 'progressing');
  const known = progressing.every((e) => e.size > 0);
  const total = progressing.reduce((n, e) => n + e.size, 0);
  const received = progressing.reduce((n, e) => n + (e.received ?? 0), 0);
  downloadsBtn.classList.toggle('progressing', progressing.length > 0);
  downloadsBtn.classList.toggle('indeterminate', progressing.length > 0 && !known);
  const percent = known && total ? Math.min(100, (received / total) * 100) : 25;
  downloadsRing.style.strokeDasharray = `${percent} 100`;
  const label = progressing.length ? t('downloads.buttonProgress', { count: progressing.length }) : t('downloads.button');
  downloadsBtn.title = label;
  downloadsBtn.setAttribute('aria-label', label);
  forgetRows();
}

// ----- panel -----

function renderDownloadsPanel() {
  const byId = new Map(downloads.entries.map((e) => [e.id, e]));
  const shown = downloads.panel.map((id) => byId.get(id)).filter(Boolean);
  const nodes = shown.map((e) => downloadRow(e, false));
  if (!nodes.length) nodes.push(el('div', 'dl-empty', t('downloads.panelEmpty')));
  syncChildren(downloadsPanelList, nodes);
  $('downloads-clear-list').disabled = !shown.some((e) => e.state !== 'progressing');
}

// Closed by a second click and as the other menus (see 'menus and panels').
const downloadsPopup = makePopup(downloadsPanel, downloadsBtn, { below: true });
const closeDownloadsPanel = () => downloadsPopup.close();

function openDownloadsPanel() {
  downloadsPopup.open();
  renderDownloadsPanel();
  window.overlay.checkDownloads();
}

downloadsBtn.onclick = () => { if (downloadsPanel.hidden) openDownloadsPanel(); else closeDownloadsPanel(); };
$('downloads-clear-list').onclick = () => window.overlay.clearDownloadList();
$('downloads-show-all').onclick = () => activate(DOWNLOADS);

// ----- history page -----

function dayLabel(group) {
  if (group.day === 'today') return t('downloads.today');
  if (group.day === 'yesterday') return t('downloads.yesterday');
  return new Date(group.date).toLocaleDateString(i18n.language, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

function dayHead(group) {
  const sig = `${group.day}:${i18n.language}`;
  const cached = dayHeads.get(group.date);
  if (cached?.sig === sig) return cached.head;
  const head = el('h2', 'dl-day', dayLabel(group));
  dayHeads.set(group.date, { sig, head });
  return head;
}

function renderDownloadsPage() {
  const { entries } = downloads;
  // Filter by list: all, or one of the lists the downloads started from
  // (also lists since removed, by their application).
  const selected = downloadsFilter.value === '' ? undefined : downloadsFilterLists[Number(downloadsFilter.value)];
  const lists = DL.downloadLists(entries);
  const at = selected === undefined ? -1 : lists.findIndex((l) => DL.sameList(l, selected));
  downloadsFilterLists = lists;
  syncFilterOptions(lists);
  downloadsFilter.value = at < 0 ? '' : String(at);
  const shown = DL.filterDownloads(entries, { query: downloadsSearch.value, list: at < 0 ? undefined : lists[at] });
  const nodes = [];
  for (const group of DL.groupByDay(shown, Date.now())) {
    nodes.push(dayHead(group), ...group.entries.map((e) => downloadRow(e, true)));
  }
  syncChildren(downloadsGroups, nodes);
  downloadsEmpty.hidden = shown.length > 0;
  downloadsEmpty.textContent = entries.length ? t('downloads.noMatch') : t('downloads.none');
  $('downloads-clear-history').disabled = !entries.some((e) => e.state !== 'progressing');
}

// The filter's options, rebuilt only when their texts change (an open
// select would close).
function syncFilterOptions(lists) {
  const labels = [t('downloads.allLists'), ...lists.map(listLabel)];
  const current = [...downloadsFilter.options].map((o) => o.textContent);
  if (current.length === labels.length && current.every((l, i) => l === labels[i])) return;
  downloadsFilter.replaceChildren(...labels.map((label, i) => new Option(label, i === 0 ? '' : String(i - 1))));
}

downloadsSearch.oninput = renderDownloadsPage;
downloadsFilter.onchange = renderDownloadsPage;

async function clearDownloadHistory(hint) {
  const ok = await openDialog({ message: t('downloads.clearHistoryConfirm'), okLabel: t('downloads.clearHistory'), danger: true });
  if (!ok) return;
  const done = await window.overlay.clearDownloadHistory();
  if (hint) {
    hint.textContent = t(done ? 'settings.downloadsCleared' : 'settings.downloadsClearError');
    hint.classList.toggle('err', !done);
  }
}
$('downloads-clear-history').onclick = () => clearDownloadHistory(null);
$('downloads-history-clear').onclick = () => clearDownloadHistory($('downloads-hint'));
$('downloads-history-show').onclick = () => activate(DOWNLOADS);

// The folder the save dialog of a download opens in (settings.downloadDir,
// '' = the system's Downloads folder, `downloadDirDefault`): chosen in the
// system's dialog by main.js, back to the default with Reset.
let downloadDirSetting = '', downloadDirDefault = '';
const downloadDirEl = $('download-dir');

function renderDownloadDir() {
  downloadDirEl.textContent = downloadDirSetting || t('settings.downloadDirDefault', { path: downloadDirDefault });
  downloadDirEl.title = downloadDirSetting || downloadDirDefault;
  $('download-dir-reset').disabled = !downloadDirSetting;
}
// Which downloads go through the save dialog (settings.downloadConfirm,
// see asksWhereToSave in downloads.js).
const downloadConfirmSelect = $('opt-download-confirm');
function initDownloadConfirm(value) {
  downloadConfirmSelect.value = value;
  downloadConfirmSelect.onchange = () => window.overlay.setSetting('downloadConfirm', downloadConfirmSelect.value);
}

function initDownloadDir(value, defaultDir) {
  downloadDirSetting = value;
  downloadDirDefault = defaultDir;
  renderDownloadDir();
}
$('download-dir-change').onclick = async () => {
  const dir = await window.overlay.chooseDownloadDir();
  if (!dir) return;
  downloadDirSetting = dir;
  renderDownloadDir();
};
$('download-dir-reset').onclick = () => {
  downloadDirSetting = '';
  window.overlay.setSetting('downloadDir', '');
  renderDownloadDir();
};

// Ctrl+J (Cmd+Shift+J on macOS) as in the browsers; from a site's page it
// comes from main.js (the page does not get its keys).
function openDownloadsPage() {
  if (!closeDialog && !capturing) activate(DOWNLOADS);
}
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.key.toLowerCase() !== 'j') return;
  const keys = window.overlay.isMac ? e.metaKey && e.shiftKey && !e.ctrlKey : e.ctrlKey && !e.metaKey && !e.shiftKey;
  if (!keys) return;
  e.preventDefault();
  openDownloadsPage();
});
window.overlay.onDownloadsPage(openDownloadsPage);

// ---------- new versions ----------
//
// main.js checks the GitHub releases (see 'new versions' there) and sends
// the newer version, or null: shown next to the app version at the top of
// the Home and as a strip below the navigation bar, until the user closes
// the strip (`dismissed`: then on the Home only).

let update = null;   // { version, url, dismissed } or null
const updateBar = $('update');

function renderUpdate() {
  updateBar.hidden = !update || update.dismissed;
  $('app-update').hidden = $('about-update').hidden = !update;
  if (!update) return;
  $('update-msg').textContent = t('update.available', { version: update.version });
  $('app-update-link').textContent = $('about-update-link').textContent = t('update.home', { version: update.version });
}
$('update-open').onclick = () => window.overlay.openUpdate();
$('app-update-link').onclick = $('about-update-link').onclick = (e) => { e.preventDefault(); window.overlay.openUpdate(); };
$('update-close').onclick = () => window.overlay.dismissUpdate();
window.overlay.onUpdate((u) => { update = u; renderUpdate(); });

// ---------- start page of the free browsing tab ----------
//
// Saved when the field is left or Enter is pressed: empty (no start page)
// or a valid address, otherwise the field is marked and nothing is saved.

const browseStartInput = $('opt-browse-start'), browseStartHint = $('browse-start-hint');
const browseStartClear = $('browse-start-clear');
// Suggestions: one chosen is saved at once, as with Enter.
attachSuggest(browseStartInput, {
  sites: () => siteCandidates(),
  onPick: (item) => {
    logAction(`address suggestion: ${item.source} as the start page`);
    browseStartInput.dispatchEvent(new Event('change'));
  },
});

function initBrowseStart(value) {
  browseStart = value;
  browseStartInput.value = value;
  // The "x" empties the field and saves it right away (no start page).
  const showClear = () => { browseStartClear.hidden = !browseStartInput.value; };
  showClear();
  browseStartInput.oninput = showClear;
  browseStartClear.onclick = () => {
    browseStartInput.value = '';
    showClear();
    commit();
    browseStartInput.focus();
  };
  const commit = () => {
    const raw = browseStartInput.value.trim();
    const url = raw ? normalizeUrl(raw) : '';
    const invalid = url === null;
    browseStartInput.classList.toggle('invalid', invalid);
    browseStartHint.classList.toggle('err', invalid);
    browseStartHint.textContent = t(invalid ? 'settings.browseStartInvalid' : 'settings.browseStartDesc');
    if (invalid) return;
    browseStartInput.value = url;
    showClear();
    if (url === browseStart) return;
    browseStart = url;
    window.overlay.setSetting('browseStart', url);
  };
  browseStartInput.onchange = commit;
  browseStartInput.onkeydown = (e) => { if (e.key === 'Enter') commit(); };
}

// ---------- search engine of the free browsing tab ----------
//
// One of SEARCH_ENGINES, or a custom address with %s in place of the text
// (shown only for 'custom'; saved like the start page, when valid).

const searchSelect = $('opt-search'), searchCustomInput = $('opt-search-custom'), searchHint = $('search-hint');

// A custom address: an http(s) address containing %s, normalized like the
// sites' (https:// added if missing); null if invalid, '' if empty.
function normalizeTemplate(raw) {
  const text = raw.trim();
  if (!text) return '';
  if (!text.includes('%s')) return null;
  const MARK = 'QUERY0SEARCH0TEXT';
  return normalizeUrl(text.replaceAll('%s', MARK))?.replaceAll(MARK, '%s') ?? null;
}

function renderSearch(invalid = false) {
  const options = Object.entries(SEARCH_ENGINES).map(([key, e]) => new Option(e.name, key));
  searchSelect.replaceChildren(...options, new Option(t('settings.searchCustom'), 'custom'));
  searchSelect.value = searchEngine;
  const custom = searchEngine === 'custom';
  searchCustomInput.hidden = searchHint.hidden = !custom;
  searchCustomInput.classList.toggle('invalid', invalid);
  searchHint.classList.toggle('err', invalid);
  searchHint.textContent = t(invalid ? 'settings.searchCustomInvalid' : 'settings.searchCustomDesc');
  updateNav();
}

function initSearch(settings) {
  searchEngine = settings.searchEngine;
  searchCustom = settings.searchCustom;
  searchCustomInput.value = searchCustom;
  searchSelect.onchange = () => {
    searchEngine = searchSelect.value;
    window.overlay.setSetting('searchEngine', searchEngine);
    renderSearch();
    if (searchEngine === 'custom' && !searchCustom) searchCustomInput.focus();
  };
  const commit = () => {
    const url = normalizeTemplate(searchCustomInput.value);
    if (url === null) { renderSearch(true); return; }
    searchCustomInput.value = url;
    renderSearch();
    if (url === searchCustom) return;
    searchCustom = url;
    window.overlay.setSetting('searchCustom', url);
    updateNav();
  };
  searchCustomInput.onchange = commit;
  searchCustomInput.onkeydown = (e) => { if (e.key === 'Enter') commit(); };
  renderSearch();
}

// ---------- fixed tabs: icon and name, or icon only ----------

const fixedTabsSelect = $('opt-fixed-tabs');

function applyFixedTabs(value) {
  document.body.classList.toggle('fixed-icons', value === 'icons');
  updateArrows();
}

function initFixedTabs(value) {
  fixedTabsSelect.value = value;
  applyFixedTabs(value);
  fixedTabsSelect.onchange = () => {
    applyFixedTabs(fixedTabsSelect.value);
    window.overlay.setSetting('fixedTabs', fixedTabsSelect.value);
  };
}

// ---------- opacity ----------
//
// The slider works in percent; the setting is a fraction (0.3–1). It is
// applied while dragging: by the main process where the window is
// translucent by itself, here via CSS where the platform requires it
// (state.platform.opacity === 'css'). Hidden where neither is possible.

const opacityGroup = $('opacity-setting');
const opacityInput = $('opt-opacity'), opacityValue = $('opt-opacity-value');
let opacityMode = 'none';

function showOpacity(value) {
  opacityValue.textContent = `${Math.round(value * 100)}%`;
  if (opacityMode === 'css') document.documentElement.style.setProperty('--window-opacity', value);
}

function initOpacity(platform, value) {
  opacityMode = platform.opacity;
  opacityGroup.hidden = opacityMode === 'none';
  if (opacityMode === 'none') return;
  if (opacityMode === 'css') document.documentElement.classList.add('css-opacity');
  opacityInput.min = Math.round(platform.opacityRange.min * 100);
  opacityInput.max = Math.round(platform.opacityRange.max * 100);
  opacityInput.value = Math.round(value * 100);
  showOpacity(value);
  opacityInput.oninput = () => {
    const v = Number(opacityInput.value) / 100;
    showOpacity(v);
    window.overlay.setSetting('opacity', v);
  };
}

// ---------- accent color ----------
//
// Predefined palette: the setting holds the name (validated by main.js
// against the same list), the page turns it into the CSS variables.
// accent: base color (lines, backgrounds of the confirmation buttons);
// text: lighter, readable as text on the dark background.

const ACCENT_COLORS = {
  amber:  { accent: '#f0a030', text: '#f5b750' },
  orange: { accent: '#f07a3a', text: '#f79b66' },
  red:    { accent: '#e5484d', text: '#f2787b' },
  pink:   { accent: '#e5559a', text: '#f07fb3' },
  purple: { accent: '#9b6cf0', text: '#b796f6' },
  blue:   { accent: '#4a90f5', text: '#7db0ff' },
  cyan:   { accent: '#22b8c8', text: '#5fd3df' },
  green:  { accent: '#4cb85a', text: '#7acc84' },
};
const accentsEl = $('accents');
let accentSetting = 'amber';

function applyAccent(name) {
  accentSetting = ACCENT_COLORS[name] ? name : 'amber';
  const { accent, text } = ACCENT_COLORS[accentSetting];
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--accent-text', text);
  for (const b of accentsEl.children) b.setAttribute('aria-checked', b.dataset.accent === accentSetting);
}

// Swatches, rebuilt when the language changes (their names are the tooltips).
function renderAccents() {
  accentsEl.replaceChildren(...Object.entries(ACCENT_COLORS).map(([name, { accent }]) => {
    const b = el('button');
    b.type = 'button';
    b.dataset.accent = name;
    b.setAttribute('role', 'radio');
    b.title = t('accent.' + name);
    b.style.setProperty('--swatch', accent);
    b.onclick = () => { applyAccent(name); window.overlay.setSetting('accent', name); };
    return b;
  }));
  applyAccent(accentSetting);
}

// ---------- memory ----------
//
// On the Settings page, updated every 2 seconds while it is open and the
// window is visible: total memory of the app and its split among the
// processes. Each open page usually has a process of its own (pages of the
// same site may share one); the pages of the other lists stay loaded too.
// How it is measured depends on the platform (memoryUsage in platform/).

const memoryTotal = $('memory-total'), memoryKind = $('memory-kind'), memoryTable = $('memory-table');
const closeAllPagesBtn = $('memory-close-all');
let memoryTimer = null;
let memory = null;   // last measurement from main.js
// Ids of the lists whose pages are shown in the table (each list's row
// opens and closes them, like the lists on the Home page); closed at first.
const memoryExpanded = new Set();

function formatBytes(bytes) {
  const mb = bytes / 1048576;
  const fmt = (v, digits) => v.toLocaleString(i18n.language, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return mb >= 1024 ? `${fmt(mb / 1024, 2)} GB` : `${fmt(mb, 0)} MB`;
}

// What a process hosts: the overlay's page, open sites (`pages`: their
// ids, `list`: their list when they all belong to the same one), or else
// its type; null for the minor ones (added up in a single row).
function memoryLabel(p, siteOfContents) {
  if (p.ui) return { label: t('memory.ui'), app: true };
  const ids = p.contents.map((id) => siteOfContents.get(id)).filter((id) => id === BROWSE || findSite(id));
  if (ids.length) {
    const owners = new Set(ids.map((id) => listOfSite(id) ?? null));
    const list = owners.size === 1 ? [...owners][0] : null;
    const label = ids.map((id) => {
      const min = minutesToUnload(id);
      const s = findSite(id);
      // Within its list's group the list is not repeated.
      const label = !s ? t('bar.browse') : list ? siteName(s) : `${siteName(s)} · ${listName(listOfSite(id))}`;
      return min === null ? label : `${label} ${t('memory.unloadIn', { count: min })}`;
    }).join(', ');
    return { label, pages: ids, list };
  }
  if (p.type === 'Browser') return { label: t('memory.main'), app: true };
  if (p.type === 'GPU') return { label: t('memory.gpu'), app: true };
  return null;
}

// The table is rebuilt at every measurement: not while a button is being
// pressed, or the click would be lost.
let memoryPressed = false;
memoryTable.addEventListener('pointerdown', () => { memoryPressed = true; });
window.addEventListener('pointerup', () => { memoryPressed = false; }, true);
window.addEventListener('pointercancel', () => { memoryPressed = false; }, true);

function renderMemory() {
  if (!memory) return;
  const siteOfContents = new Map();
  for (const [id, wv] of webviews) {
    try { siteOfContents.set(wv.getWebContentsId(), id); } catch { /* not attached yet */ }
  }
  // First the app's own processes (interface, main process, GPU, other
  // processes), sorted by memory; then, set apart, the pages, sorted by
  // memory: grouped by list (application), one group per list with its
  // total, and as single rows Browse and the processes shared by pages of
  // different lists.
  const own = [], entries = [];
  const groups = new Map();   // list -> group entry
  let total = 0, other = 0;
  for (const p of memory.processes) {
    total += p.bytes;
    const row = memoryLabel(p, siteOfContents);
    if (!row) { other += p.bytes; continue; }
    // A page just closed whose process has not ended yet: no longer listed.
    if (row.pages) row.pages = row.pages.filter((id) => webviews.has(id));
    row.bytes = p.bytes;
    if (row.app) { own.push(row); continue; }
    if (!row.list) { entries.push(row); continue; }
    let g = groups.get(row.list);
    if (!g) {
      g = { label: listName(row.list), id: row.list.id, bytes: 0, rows: [] };
      groups.set(row.list, g);
      entries.push(g);
    }
    g.bytes += row.bytes;
    g.rows.push(row);
  }
  const byBytes = (a, b) => b.bytes - a.bytes;
  if (other) own.push({ label: t('memory.other'), bytes: other });
  own.sort(byBytes);
  entries.sort(byBytes);
  for (const g of groups.values()) g.rows.sort(byBytes);
  memoryTotal.textContent = t('memory.total', { size: formatBytes(total) });
  memoryKind.textContent = t('memory.kind.' + memory.kind);
  closeAllPagesBtn.disabled = ![...webviews.keys()].some((id) => !inUse(id));
  if (memoryPressed) return;

  const closeButton = (closable, title) => {
    const b = el('button', null, t('memory.close'));
    b.type = 'button';
    b.title = t(title);
    b.onclick = () => closePages(closable);
    return b;
  };
  const tr = (cls, label, bytes, button) => {
    const row = el('tr', cls);
    const name = el('td', null, label);
    name.title = label;
    const action = el('td', 'action');
    if (button) action.append(button);
    row.append(name, el('td', 'size', formatBytes(bytes)), action);
    return row;
  };
  // Pages sharing a process are closed together: the memory is freed
  // only when all of them are.
  const processRow = ({ label, bytes, pages }, cls) => {
    const closable = pages?.filter((id) => !inUse(id)) ?? [];
    return tr(cls, label, bytes, closable.length &&
      closeButton(closable, closable.length > 1 ? 'memory.closeShared' : 'memory.closeTitle'));
  };
  const ownRows = own.map((r) => processRow(r, null));
  ownRows.at(-1)?.classList.add('own-end');
  memoryTable.replaceChildren(...ownRows, ...entries.flatMap((e) => {
    if (!e.rows) return [processRow(e, null)];
    const closable = e.rows.flatMap((r) => r.pages).filter((id) => !inUse(id));
    const open = memoryExpanded.has(e.id);
    const head = tr('group toggle', e.label, e.bytes, closable.length && closeButton(closable, 'memory.closeList'));
    head.firstChild.prepend(el('span', 'twisty', open ? '▾' : '▸'));
    head.onclick = (ev) => {
      if (ev.target.closest('button')) return;
      if (!memoryExpanded.delete(e.id)) memoryExpanded.add(e.id);
      renderMemory();
    };
    return open ? [head, ...e.rows.map((r) => processRow(r, 'in-group'))] : [head];
  }));
}

closeAllPagesBtn.onclick = () => closePages([...webviews.keys()]);

async function updateMemory() {
  if (document.visibilityState !== 'visible') return;
  memory = await window.overlay.memory();
  if (active === SETTINGS) renderMemory();
}

function watchMemory(on) {
  clearInterval(memoryTimer);
  memoryTimer = null;
  if (!on) return;
  updateMemory();
  memoryTimer = setInterval(updateMemory, 2000);
}

// ---------- language ----------
//
// Texts come from locales/*.json through the main process. Fixed texts are
// marked in the HTML (data-i18n for the content, data-i18n-title and
// data-i18n-placeholder for those attributes); the others use t() while
// rendering. Changing language re-applies everything without reloading the
// page, so the open tabs are kept.

const languageSelect = $('opt-language');
let i18n = { messages: {}, languages: [] };
let languageSetting = 'system';

function t(key, params = {}) {
  const text = i18n.messages[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);
}

function renderLanguageSelect() {
  const nameOf = (code) => i18n.languages.find((l) => l.code === code)?.name ?? code;
  const choices = [
    { value: 'system', label: t('settings.languageSystem', { name: nameOf(i18n.system) }) },
    ...i18n.languages.map((l) => ({ value: l.code, label: l.name })),
  ];
  languageSelect.replaceChildren(...choices.map(({ value, label }) => new Option(label, value)));
  // A saved language no longer available counts as the system one.
  languageSelect.value = choices.some((c) => c.value === languageSetting) ? languageSetting : 'system';
}

function applyI18n(state) {
  i18n = state;
  document.documentElement.lang = i18n.language;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  // Pictures of the app, one file per language (LOCALIZED_FILES in overlay-page.js).
  for (const el of document.querySelectorAll('[data-i18n-picture]')) el.src = el.dataset.i18nPicture.replace('{lang}', i18n.language);
  renderLanguageSelect();
  renderAccents();
}

languageSelect.onchange = async () => {
  languageSetting = languageSelect.value;
  applyI18n(await window.overlay.setLanguage(languageSetting));
  // Texts built while rendering, and messages still in the old language.
  showError();
  render();
  renderSearch(searchCustomInput.classList.contains('invalid'));
  renderMemory();
  renderUpdate();
  showUnloadAfter();
  renderHistoryDays();
  renderDownloads();
  renderDownloadDir();
  renderLoginItem();
  if (!capturing) showShortcut(currentShortcut);
};

// ---------- startup ----------

(async () => {
  const state = await window.overlay.loadState();
  initOpacity(state.platform, state.settings.opacity);
  browserBookmarks = state.platform.browserBookmarks;
  accentSetting = state.settings.accent;
  languageSetting = state.settings.language;
  applyI18n(state.i18n);
  lists = state.lists;
  pinnedId = state.pinnedList;
  presetsApplied = new Set(state.presetsApplied);
  context = contextOf(state.foregroundApp);
  renameContextList(state.foregroundApp);
  currentShortcut = state.shortcut;
  defaultShortcut = state.defaultShortcut;
  os = state.platform.os;
  showShortcut(currentShortcut);
  initOptions(state.settings);
  initUnload(state.unloadRange, state.settings);
  initBrowseStart(state.settings.browseStart);
  initSearch(state.settings);
  initFixedTabs(state.settings.fixedTabs);
  initHistory(state.historyDays, state.settings.historyDays);
  setDownloads(state.downloads);
  initDownloadDir(state.settings.downloadDir, state.downloadsDefaultDir);
  initDownloadConfirm(state.settings.downloadConfirm);
  $('app-version').textContent = t('home.version', { version: state.version });
  $('about-version').textContent = t('home.version', { version: state.version });
  about = state.about;
  welcomeIntro = state.welcomeIntro;
  loginItem = state.loginItem;
  renderLoginItem();
  $('check-updates-setting').hidden = !state.updates;
  update = state.update;
  renderUpdate();
  // No page is open yet: the current list starts from its first tab,
  // unless it was left on the Home or the Settings page.
  showCurrentList();
  lookupPreset();
  // After an install or an update: the overlay shows with the panel.
  if (state.welcome) {
    if (openWelcome(state.welcome, true)) window.overlay.welcomeReady();
    else window.overlay.closeWelcome();   // nothing this page can show
  }
  for (const l of lists) for (const site of l.sites) if (!site.title) resolveTitle(site);
})();

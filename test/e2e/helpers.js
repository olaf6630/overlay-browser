// Helpers of the UI tests: the app started on a temporary data folder
// (OVERLAY_TEST_DIR, see main.js) with the given preferences, and a local
// web server with test pages, so that no test depends on the network.
const { _electron: electron, expect } = require('@playwright/test');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

// Preferences of a test: English, the overlay does not hide when it loses
// the focus (the test windows may take it), plus what the test gives.
function testPrefs({ settings, ...rest } = {}) {
  return {
    settings: { language: 'en', hideOnBlur: false, checkUpdates: false, verboseLog: true, ...settings },
    ...rest,
  };
}

// Starts the app. `dir`: data folder to reuse (to restart the app on the
// same preferences), otherwise a new one with `prefs` (`prefsText`: the
// file's content as it is; `history`, `downloads`: the content of
// history.json and downloads.json, if any, a string as it is). `presets`: the predefined lists on (disabled in the app for now,
// see PRESETS_ENABLED in main.js). `welcome`: the welcome panel on (off
// otherwise, see WELCOME_ENABLED in main.js); `install`: no prefs.json, as
// after an install (the language is then the system's). `loginItem`: start
// at login as the system would offer it (see testLoginItem in main.js):
// 'off', 'on', 'approval', 'manual', 'store' (the startup task of the
// Microsoft Store version), 'unreadable' (its state cannot be read),
// 'development' (not offered, as when run from the sources: shown
// disabled), or '' not offered.
async function launch({ prefs, prefsText, history, downloads, dir, foregroundApp = null, show = true, presets = false, welcome = false, install = false, loginItem = '' } = {}) {
  if (!dir) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-e2e-'));
    if (!install) fs.writeFileSync(path.join(dir, 'prefs.json'), prefsText ?? JSON.stringify(testPrefs(prefs)));
    if (history) fs.writeFileSync(path.join(dir, 'history.json'), typeof history === 'string' ? history : JSON.stringify(history));
    if (downloads) fs.writeFileSync(path.join(dir, 'downloads.json'), typeof downloads === 'string' ? downloads : JSON.stringify(downloads));
  }
  const env = { ...process.env, OVERLAY_TEST_DIR: dir, OVERLAY_TEST_PRESETS: presets ? '1' : '', OVERLAY_TEST_WELCOME: welcome ? '1' : '', OVERLAY_TEST_LOGIN_ITEM: loginItem };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [ROOT], env });
  const page = await app.firstWindow();
  // Errors of the overlay's page fail the test when the app is closed
  // (a broken script often leaves the page apparently working).
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  // So do the violations of the page's Content-Security-Policy (index.html).
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) pageErrors.push(msg.text());
  });
  await page.waitForLoadState('domcontentloaded');
  const overlay = {
    app, page, dir, pageErrors,
    // Shows the overlay as the shortcut does, opened over `fgApp`
    // ({ exe, name, title }, null = no application).
    async show(fgApp = foregroundApp) {
      await app.evaluate((_e, a) => { global.overlayTest.foregroundApp = a; global.overlayTest.show(); }, fgApp);
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
    },
    hide: () => app.evaluate(() => global.overlayTest.hide()),
    // State of the main process exposed by main.js in test mode.
    test: (name, ...args) => app.evaluate((_e, { name, args }) => global.overlayTest[name](...args), { name, args }),
    // The webContents id of a site's webview (see inSite), for messages
    // that name the page they come from (site:open, site:openNew).
    async contentsId(urlPrefix) {
      return app.evaluate(({ webContents }, prefix) => webContents.getAllWebContents()
        .find((w) => w.getType() === 'webview' && w.getURL().startsWith(prefix))?.id ?? null, urlPrefix);
    },
    // The preferences as saved on disk.
    savedPrefs: () => JSON.parse(fs.readFileSync(path.join(dir, 'prefs.json'), 'utf8')),
    // history.json as on disk (null if missing).
    savedHistory() {
      try { return JSON.parse(fs.readFileSync(path.join(dir, 'history.json'), 'utf8')); } catch { return null; }
    },
    // downloads.json as on disk (null if missing).
    savedDownloads() {
      try { return JSON.parse(fs.readFileSync(path.join(dir, 'downloads.json'), 'utf8')); } catch { return null; }
    },
    // Runs `fn(document)` in the page of a site's webview (the one whose
    // address starts with `urlPrefix`, waited for up to 10 s once loaded),
    // from the main process. Returns what `fn` returns (it must be
    // serializable).
    async inSite(urlPrefix, fn) {
      return app.evaluate(async ({ webContents }, { prefix, code }) => {
        for (let i = 0; i < 100; i++) {
          const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().startsWith(prefix));
          if (wc && !wc.isLoading()) return wc.executeJavaScript(`(${code})(document)`);
          await new Promise((r) => setTimeout(r, 100));
        }
        throw new Error(`no webview on ${prefix}`);
      }, { prefix: urlPrefix, code: fn.toString() });
    },
    async close({ keepDir = false } = {}) {
      // Quits as the tray's Quit does (Playwright's close() may wait
      // seconds for the windows), then makes sure the process is gone.
      const closed = app.waitForEvent('close', { timeout: 10000 }).catch(() => {});
      await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0); }).catch(() => {});
      await closed;
      await app.close().catch(() => {});
      if (!keepDir) fs.rmSync(dir, { recursive: true, force: true });
      expect(pageErrors, 'errors in the overlay page').toEqual([]);
    },
  };
  if (show) await overlay.show();
  return overlay;
}

// Local web server: GET /<name> returns a page titled <name>, with links
// and scripts given by the query: ?blank=/<other> adds a target=_blank
// link (#blank), ?open=/<other> a button that calls window.open (#open),
// ?delay=<ms> answers that late, ?download=<file> sends a file to save
// ("content of <file>"; with &slow=1 only its first half, the rest never
// comes: a download that stays in progress). /icon.png is a favicon.
const ICON = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

async function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/icon.png' || url.pathname === '/favicon.ico') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(ICON);
      return;
    }
    const delay = Number(url.searchParams.get('delay')) || 0;
    if (delay) {
      setTimeout(() => { url.searchParams.delete('delay'); handle(url, res); }, delay);
      return;
    }
    handle(url, res);
  });
  function handle(url, res) {
    const name = decodeURIComponent(url.pathname.slice(1)) || 'index';
    const download = url.searchParams.get('download');
    if (download) {
      const content = `content of ${download}`;
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${download}"`,
        'Content-Length': Buffer.byteLength(content),
      });
      if (url.searchParams.get('slow')) res.write(content.slice(0, content.length >> 1));
      else res.end(content);
      return;
    }
    const blank = url.searchParams.get('blank');
    const open = url.searchParams.get('open');
    const esc = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const desc = url.searchParams.get('desc');
    const og = url.searchParams.get('og');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>${name}</title><link rel="icon" href="/icon.png">
${desc ? `<meta name="description" content="${esc(desc)}">` : ''}
${og ? `<meta property="og:description" content="${esc(og)}">` : ''}</head>
<body><h1 id="name">${name}</h1>
${blank ? `<a id="blank" href="${blank}" target="_blank">blank</a>` : ''}
${open ? `<button id="open" onclick="window.open('${open}')">open</button>` : ''}
</body></html>`);
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, url: (p) => base + p, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

// A list as saved in the preferences.
let nextId = 0;
const site = (url, title = null) => ({ id: `site-${++nextId}`, url, title });
// It opens on the Home unless `activeTab` says otherwise.
const list = (match, sites, extra = {}) => ({ id: `list-${++nextId}`, name: null, match, sites, activeTab: ':home', ...extra });

module.exports = { launch, startServer, site, list, testPrefs };

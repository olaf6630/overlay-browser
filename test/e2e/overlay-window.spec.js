// The overlay's window shows only its own page (see 'overlay window' in
// main.js) and the IPC channels answer only that page (see 'IPC').
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const PRELOAD = path.join(__dirname, '..', '..', 'preload.js');
const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
const windowCount = () => o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test('the overlay page cannot be navigated away nor open windows', async () => {
  o = await launch();
  const { page } = o;
  const start = page.url();
  expect(start).toBe('app://overlay/index.html');

  await page.evaluate((url) => { location.href = url; }, server.url('/Elsewhere'));
  await expect.poll(logText).toContain('overlay page: navigation blocked');
  expect(page.url()).toBe(start);
  // The page still works and still reaches the main process.
  const state = await page.evaluate(() => window.overlay.loadState());
  expect(state.version).toBeTruthy();

  expect(await page.evaluate((url) => window.open(url), server.url('/Popup'))).toBeNull();
  await expect.poll(logText).toContain('overlay page: new window blocked');
  expect(await windowCount()).toBe(1);

  // A "#" link of the page changes only the fragment: still the overlay page.
  await page.evaluate(() => { location.hash = 'x'; });
  expect((await page.evaluate(() => window.overlay.loadState())).version).toBeTruthy();
});

test('another page with the bridge is refused by every channel', async () => {
  const a = site(server.url('/Kept'), 'Kept');
  o = await launch({ prefs: { lists: [list(null, [a])] } });
  const before = o.savedPrefs().lists;

  const result = await o.app.evaluate(async ({ BrowserWindow }, { url, preload }) => {
    const w = new BrowserWindow({ show: false, webPreferences: { preload } });
    await w.loadURL(url);
    const r = await w.webContents.executeJavaScript(`(async () => {
      const outcome = (p) => p.then(() => 'answered', () => 'refused');
      return {
        bridge: typeof window.overlay,
        load: await outcome(window.overlay.loadState()),
        save: await outcome(window.overlay.saveLists([])),
        cookies: await outcome(window.overlay.clearCookies('example.com')),
      };
    })()`);
    await w.webContents.executeJavaScript(`window.overlay.logAction('from another page')`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    w.destroy();
    return r;
  }, { url: server.url('/Foreign'), preload: PRELOAD });

  expect(result).toEqual({ bridge: 'object', load: 'refused', save: 'refused', cookies: 'refused' });
  expect(o.savedPrefs().lists).toEqual(before);
  await expect.poll(logText).toContain('ipc: lists:save refused, not from the overlay page');
  expect(logText()).toContain('ipc: log:action refused, not from the overlay page');
  expect(logText()).not.toContain('from another page');
  // The overlay page itself is still answered.
  expect((await o.page.evaluate(() => window.overlay.loadState())).lists).toEqual(before);
});

test('the overlay page runs no inline or remote scripts and loads no remote images', async () => {
  const url = server.url('/Start');
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  const { page } = o;
  const result = await page.evaluate(async (remote) => {
    const inline = document.createElement('script');
    inline.textContent = 'window.inlineRan = true;';
    document.head.append(inline);
    const loaded = (el) => new Promise((resolve) => { el.onload = () => resolve('loaded'); el.onerror = () => resolve('blocked'); });
    const script = document.createElement('script');
    script.src = remote + '/script.js';
    const scriptDone = loaded(script);
    document.head.append(script);
    const img = new Image();
    const imgDone = loaded(img);
    img.src = remote + '/icon.png';
    return { inline: window.inlineRan === true, script: await scriptDone, image: await imgDone };
  }, server.base);
  expect(result).toEqual({ inline: false, script: 'blocked', image: 'blocked' });
  // The three violations just caused are expected (reported asynchronously):
  // any other error still fails the test.
  const csp = (e) => /Content Security Policy/i.test(e);
  await expect.poll(() => o.pageErrors.filter(csp).length).toBe(3);
  o.pageErrors.splice(0, o.pageErrors.length, ...o.pageErrors.filter((e) => !csp(e)));

  // The app's own content still works: styles, the logo, a site's webview.
  await o.page.locator('#tabs .tab').first().click();
  await o.inSite(url, () => true);
  expect(await page.evaluate(() => ({
    hidden: getComputedStyle(document.querySelector('[hidden]')).display,
    logo: document.getElementById('app-logo').naturalWidth > 0,
    webview: getComputedStyle(document.querySelector('webview:not([style*="none"])') ?? document.querySelector('webview')).display,
  }))).toEqual({ hidden: 'none', logo: true, webview: 'flex' });
});

test('only the files of the page are served, and only to the overlay page', async () => {
  const url = server.url('/Start');
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  const status = (address) => o.app.evaluate(async ({ session }, a) => {
    const ses = session.fromPartition('overlay-page');
    return ses.fetch(a).then((r) => r.status, () => 'refused');
  }, address);
  expect(await status('app://overlay/index.js')).toBe(200);
  expect(await status('app://overlay/main.js')).toBe('refused');
  expect(await status('app://overlay/..%2fpackage.json')).toBe('refused');
  await expect.poll(logText).toContain('overlay page: file refused, not one of the page');

  // A site: neither an image nor a frame of the app; its session (the
  // default one, with the logins) does not know the protocol.
  await o.page.locator('#tabs .tab').first().click();
  const seen = await o.inSite(url, async (document) => {
    const image = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve('loaded');
      img.onerror = () => resolve('blocked');
      img.src = 'app://overlay/assets/logo.png';
    });
    const script = await new Promise((resolve) => {
      const el = document.createElement('script');
      el.onload = () => resolve('loaded');
      el.onerror = () => resolve('blocked');
      el.src = 'app://overlay/urls.js';
      document.head.append(el);
    });
    document.body.append(Object.assign(document.createElement('iframe'), { src: 'app://overlay/index.html' }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    return { image, script };
  });
  expect(seen).toEqual({ image: 'blocked', script: 'blocked' });
  const sites = await o.app.evaluate(({ webContents, session }) => ({
    handled: session.defaultSession.protocol.isProtocolHandled('app'),
    webviews: webContents.getAllWebContents().filter((w) => w.getType() === 'webview').map((w) => ({
      defaultSession: w.session === session.defaultSession,
      frames: w.mainFrame.framesInSubtree.filter((f) => f.url.startsWith('app:')).length,
    })),
  }));
  expect(sites).toEqual({ handled: false, webviews: [{ defaultSession: true, frames: 0 }] });
});

// The overlay page's session is in memory: the sites must not end up in it,
// or every login would be lost when the app closes.
test('the cookies of a site are kept when the app restarts', async () => {
  const url = server.url('/Start');
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  await o.page.locator('#tabs .tab').first().click();
  await o.inSite(url, (document) => { document.cookie = 'login=kept; max-age=3600; path=/'; });
  await o.app.evaluate(({ session }) => session.defaultSession.cookies.flushStore());
  const { dir } = o;
  await o.close({ keepDir: true });
  o = await launch({ dir });
  await o.page.locator('#tabs .tab').first().click();
  expect(await o.inSite(url, (document) => document.cookie)).toContain('login=kept');
});

test('a failed load of the overlay page is logged as an error, without the address', async () => {
  o = await launch();
  await o.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'app://secret/index.html', true);
  });
  await expect.poll(logText).toContain('overlay page: failed to load (ERR_FILE_NOT_FOUND)');
  expect(logText()).not.toContain('secret');
});

// No application menu on Windows and Linux, the Edit menu alone on macOS:
// the shortcuts of Electron's default menu do nothing (#2), nor F12, which
// opens the developer tools with `npm start` only.
test("the shortcuts of Electron's default menu have no effect", async () => {
  o = await launch();
  const { page } = o;
  const roles = await o.app.evaluate(({ Menu }) => {
    const all = (menu) => (menu?.items ?? []).flatMap((i) => [i.role ?? '', ...all(i.submenu)]);
    const menu = Menu.getApplicationMenu();
    return { menu: !!menu, roles: all(menu).map((r) => r.toLowerCase()) };
  });
  expect(roles.menu).toBe(process.platform === 'darwin');
  for (const role of ['reload', 'forcereload', 'close', 'toggledevtools', 'togglefullscreen', 'zoomin', 'zoomout', 'resetzoom']) {
    expect(roles.roles).not.toContain(role);
  }

  // Sent as native input events (Playwright's keys do not reach the menu's
  // shortcuts), Ctrl+W last: it would close the app.
  await page.evaluate(() => { window.notReloaded = true; });
  const mod = process.platform === 'darwin' ? 'meta' : 'control';
  for (const [keyCode, ...modifiers] of [['I', mod, 'shift'], ['F12'], ['F11'], ['Plus', mod], ['R', mod], ['R', mod, 'shift'], ['W', mod]]) {
    await o.app.evaluate(({ BrowserWindow }, { keyCode, modifiers }) => {
      const { webContents } = BrowserWindow.getAllWindows()[0];
      webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    }, { keyCode, modifiers });
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect(await page.evaluate(() => window.notReloaded)).toBe(true);
  expect(await o.app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return { visible: w.isVisible(), fullScreen: w.isFullScreen(), devTools: w.webContents.isDevToolsOpened(), zoom: w.webContents.getZoomLevel() };
  })).toEqual({ visible: true, fullScreen: false, devTools: false, zoom: 0 });
});

// The developer tools are off outside `npm start` (DEV_TOOLS in main.js,
// off in the tests as in the packages): for the overlay page, the site
// pages and their popups.
test('the developer tools cannot be opened', async () => {
  const url = server.url('/Start');
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  await o.page.locator('#tabs .tab').first().click();
  await o.inSite(url, () => { window.open('/Popup', 'popup', 'width=300,height=200'); });
  await expect.poll(windowCount).toBe(2);
  const opened = await o.app.evaluate(async ({ webContents }) => {
    const all = webContents.getAllWebContents();
    for (const w of all) w.openDevTools({ mode: 'detach' });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return all.map((w) => ({ type: w.getType(), devTools: w.isDevToolsOpened() }));
  });
  expect(opened.map((w) => w.type).sort()).toEqual(['window', 'window', 'webview'].sort());
  expect(opened.filter((w) => w.devTools)).toEqual([]);
});

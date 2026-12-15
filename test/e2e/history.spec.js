// Browsing history: the pages visited in the site tabs and in the Browse
// tab, with their lists; its limits; the History section of the Settings.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { launch, startServer, site, list } = require('./helpers');
const { MAX_ENTRIES } = require('../../history');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const DAY = 86400000;
const GAME_APP = { exe: 'Game.exe', name: 'Game', title: 'Game' };
const GAME = { exe: 'game' };

// The history in memory, as { url: { title, visits, lists } }.
async function history() {
  const entries = await o.test('history');
  return Object.fromEntries(entries.map((e) => [e.url, { title: e.title, visits: e.visits, lists: e.lists }]));
}

test('the pages visited are recorded with their list: site tabs and Browse, not the popups', async () => {
  const a = site(server.url('/A'), 'A');
  o = await launch({ prefs: { lists: [list(GAME, [a], { activeTab: a.id })] }, foregroundApp: GAME_APP });
  const { page } = o;
  await o.inSite(a.url, (d) => d.title);
  await expect.poll(history).toMatchObject({ [a.url]: { title: 'A', visits: 1, lists: [GAME] } });

  // A page reached from the site's tab, then only its fragment changed.
  await o.inSite(a.url, () => { location.href = '/B'; });
  await expect.poll(async () => (await history())[server.url('/B')]).toEqual({ title: 'B', visits: 1, lists: [GAME] });
  await o.inSite(server.url('/B'), () => { location.hash = 'part'; });
  await expect(page.locator('#nav-url')).toHaveValue(server.url('/B#part'));
  expect((await history())[server.url('/B')].visits).toBe(1);

  // A popup opened by the page is not recorded.
  await o.inSite(server.url('/B'), () => { window.open('/Popup', 'login', 'width=400,height=300'); });
  await expect.poll(() => o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .some((w) => w.getParentWindow() && w.webContents.getURL().endsWith('/Popup')))).toBe(true);

  // Browse: the current list's, the application's.
  await page.locator('#browse-btn').click();
  await page.locator('#nav-url').fill(server.url('/C'));
  await page.locator('#nav-url').press('Enter');
  await expect.poll(async () => (await history())[server.url('/C')]).toEqual({ title: 'C', visits: 1, lists: [GAME] });

  // Over no application: the general list's; a page keeps every list. The
  // Browse tab is still on C: reloaded (a visit), not typed again. Enter on
  // the address the tab is already on would hang the test about one time in
  // three: the page moves the keyboard to the webview at the keydown, the
  // keyup goes to the page being reloaded, and Playwright waits forever for
  // its acknowledgement (a real keyboard does not wait for it).
  await o.hide();
  await o.show(null);
  await page.locator('#browse-btn').click();
  await expect(page.locator('#nav-url')).toHaveValue(server.url('/C'));
  await page.locator('#nav-reload').click();
  await expect.poll(async () => (await history())[server.url('/C')]).toEqual({ title: 'C', visits: 2, lists: [GAME, null] });

  expect(Object.keys(await history()).some((url) => url.includes('Popup'))).toBe(false);
  // Saved in history.json, read again at the next start.
  await o.close({ keepDir: true });
  expect(o.savedHistory().entries.map((e) => e.url).sort()).toEqual([a.url, server.url('/B'), server.url('/C')].sort());
  o = await launch({ dir: o.dir });
  expect(Object.keys(await history()).sort()).toEqual([a.url, server.url('/B'), server.url('/C')].sort());
});

test('the history keeps the visits of the chosen number of days, and a maximum of entries', async () => {
  const now = Date.now();
  const entry = (url, age) => ({ url, title: url, lastVisit: now - age, visits: 1, lists: [null] });
  const many = Array.from({ length: MAX_ENTRIES }, (_, i) => entry(`https://example.com/${i}`, 3 * DAY + i * DAY / 100));
  o = await launch({
    history: { version: 1, entries: [entry('https://recent.example/', DAY), entry('https://old.example/', 100 * DAY), ...many] },
  });
  const { page } = o;
  // At start: older than 90 days (the default) dropped, then the least recent beyond the maximum.
  let urls = Object.keys(await history());
  expect(urls).toHaveLength(MAX_ENTRIES);
  expect(urls).toContain('https://recent.example/');
  expect(urls).not.toContain('https://old.example/');
  expect(urls).not.toContain(`https://example.com/${MAX_ENTRIES - 1}`);

  // Lowered to 7 days: the older visits are dropped at once, on disk too.
  await page.locator('#settings-btn').click();
  await expect(page.locator('#opt-history-days')).toHaveValue('90');
  await expect(page.locator('#opt-history-days option')).toHaveText(['7 days', '30 days', '90 days', '365 days']);
  await page.locator('#opt-history-days').selectOption('7');
  await expect.poll(() => o.savedPrefs().settings.historyDays).toBe(7);
  urls = Object.keys(await history());
  expect(urls).toContain('https://recent.example/');
  expect(urls).toContain('https://example.com/0');      // 3 days
  expect(urls).not.toContain('https://example.com/1000');  // 13 days
  expect(urls.length).toBeLessThan(MAX_ENTRIES);
  expect(o.savedHistory().entries).toHaveLength(urls.length);
});

test('"Clear history" empties it in memory and on disk, after a confirmation', async () => {
  const a = site(server.url('/A'), 'A');
  o = await launch({ prefs: { lists: [list(null, [a], { activeTab: a.id })] } });
  const { page } = o;
  await o.inSite(a.url, (d) => d.title);
  await expect.poll(async () => Object.keys(await history())).toEqual([a.url]);
  await o.test('saveHistory');
  expect(o.savedHistory().entries).toHaveLength(1);

  await page.locator('#settings-btn').click();
  // Cancelled: nothing changes.
  await page.locator('#history-clear').click();
  await expect(page.locator('#dialog')).toBeVisible();
  await page.locator('#dialog-cancel').click();
  expect(Object.keys(await history())).toEqual([a.url]);

  await page.locator('#history-clear').click();
  await page.locator('#dialog-ok').click();
  await expect(page.locator('#history-hint')).toHaveText('History cleared.');
  expect(await o.test('history')).toEqual([]);
  expect(o.savedHistory().entries).toEqual([]);
});

test('an unreadable history starts empty, and the log never has its addresses nor titles', async () => {
  const a = site(server.url('/Secret'), 'Secret');
  o = await launch({
    prefs: { lists: [list(null, [a], { activeTab: a.id })] },
    history: '{"version":1,"entries":[{"url":"https://private.example/page","title":"Private"',
  });
  await o.inSite(a.url, (d) => d.title);
  await expect.poll(async () => Object.keys(await history())).toEqual([a.url]);
  await o.test('saveHistory');
  const log = fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
  expect(log).toContain('history: cannot read the file, starting empty: invalid JSON');
  for (const text of ['private.example', 'Private', server.base, 'Secret']) expect(log).not.toContain(text);
});

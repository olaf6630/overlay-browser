// The History page: the pages visited grouped by site, their search, the
// filter by list, the actions on pages and sites; the description and the
// favicon kept with the history.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const MIN = 60000;
const GAME_APP = { exe: 'Game.exe', name: 'Game', title: 'Game' };
const GAME = { exe: 'game' };
const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

// A history entry visited `minutes` ago.
const entry = (url, minutes, extra = {}) => ({
  url, title: '', lastVisit: Date.now() - minutes * MIN, visits: 1, lists: [null], ...extra,
});

const groups = (page) => page.locator('#history-groups .hg');
const group = (page, host) => page.locator(`#history-groups .hg[data-host="${host}"]`);
const hosts = (page) => page.locator('#history-groups .hg-host');

test('grouped by site, the most recent first; the first group open, 10 pages before "Show all"', async () => {
  const wiki = Array.from({ length: 12 }, (_, i) => entry(`https://wiki.example/page${i}`, 30 + i, { title: `Wiki page ${i}` }));
  o = await launch({
    history: {
      version: 1,
      entries: [
        entry('https://www.other.example/', 10, { title: 'Other' }),
        ...wiki,
        entry('https://a.fandom.com/x', 5, { title: 'A' }),
        entry('https://b.fandom.com/y', 20),
        entry('https://old.example/', 3 * 24 * 60, { title: 'Old' }),
      ],
      icons: { 'wiki.example': ICON },
    },
  });
  const { page } = o;
  await page.locator('#history-btn').click();
  await expect(page.locator('#history-page')).toBeVisible();
  // By host, not domain: each wiki of a hosting service on its own; "www." ignored.
  await expect(hosts(page)).toHaveText(['a.fandom.com', 'other.example', 'b.fandom.com', 'wiki.example', 'old.example']);
  await expect(group(page, 'a.fandom.com').locator('.hg-count')).toHaveText('1 page');
  await expect(group(page, 'wiki.example').locator('.hg-count')).toHaveText('12 pages');
  await expect(group(page, 'a.fandom.com').locator('.hg-time')).toHaveText(/5 min/);
  // An earlier day: day and time, not relative.
  await expect(group(page, 'old.example').locator('.hg-time')).not.toHaveText(/ago/);
  // The favicon kept for the host, a generic icon otherwise.
  await expect(group(page, 'wiki.example').locator('img.hg-icon')).toHaveAttribute('src', ICON);
  await expect(group(page, 'other.example').locator('img.hg-icon')).toHaveCount(0);
  await expect(group(page, 'other.example').locator('span.hg-icon svg')).toHaveCount(1);

  // Only the first group open.
  await expect(group(page, 'a.fandom.com').locator('.hg-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(group(page, 'a.fandom.com').locator('.he')).toHaveCount(1);
  await expect(group(page, 'wiki.example').locator('.he')).toHaveCount(0);
  // A page without title shows its address.
  await group(page, 'b.fandom.com').locator('.hg-toggle').click();
  await expect(group(page, 'b.fandom.com').locator('.he-title')).toHaveText('https://b.fandom.com/y');

  // A large group: the 10 most recent, then all of them.
  await group(page, 'wiki.example').locator('.hg-toggle').click();
  await expect(group(page, 'wiki.example').locator('.he-title')).toHaveText(wiki.slice(0, 10).map((e) => e.title));
  await expect(group(page, 'wiki.example').locator('.hg-more')).toHaveText('Show all (12)');
  await group(page, 'wiki.example').locator('.hg-more').click();
  await expect(group(page, 'wiki.example').locator('.he')).toHaveCount(12);
  await expect(group(page, 'wiki.example').locator('.hg-more')).toHaveCount(0);

  // Closing the first group, with the keyboard: it keeps the focus. The
  // choices stay when the page opens again.
  await group(page, 'a.fandom.com').locator('.hg-toggle').focus();
  await page.keyboard.press('Enter');
  await expect(group(page, 'a.fandom.com').locator('.he')).toHaveCount(0);
  await expect(group(page, 'a.fandom.com').locator('.hg-toggle')).toBeFocused();
  await page.locator('#home-btn').click();
  await page.locator('#history-btn').click();
  await expect(group(page, 'a.fandom.com').locator('.he')).toHaveCount(0);
  await expect(group(page, 'wiki.example').locator('.he')).toHaveCount(12);
});

test('the search: host, address, title and description, every word, accents and case ignored', async () => {
  o = await launch({
    history: {
      version: 1,
      entries: [
        entry('https://wiki.example/Malenia', 1, { title: 'Malenia, Blade of Miquella' }),
        entry('https://wiki.example/Radahn', 2, { title: 'Starscourge Radahn', description: 'A demigod boss fought in Caelid' }),
        entry('https://wiki.example/Items', 3, { title: 'Items' }),
        entry('https://other.example/sword', 4, { title: 'Épée longue' }),
        entry('https://bosses.example/', 5, { title: 'List' }),
      ],
    },
  });
  const { page } = o;
  await page.locator('#history-btn').click();
  const search = page.locator('#history-search');
  const titles = page.locator('#history-groups .he-title');

  await search.fill('malenia');
  await expect(hosts(page)).toHaveText(['wiki.example']);
  await expect(titles).toHaveText(['Malenia, Blade of Miquella']);
  await search.fill('CAELID boss');                     // the description
  await expect(titles).toHaveText(['Starscourge Radahn']);
  await search.fill('epee');                            // accents
  await expect(titles).toHaveText(['Épée longue']);
  await search.fill('sword');                           // the address
  await expect(titles).toHaveText(['Épée longue']);
  // The groups with matching pages, all open; a host with every word: all its pages.
  await search.fill('boss');
  await expect(hosts(page)).toHaveText(['wiki.example', 'bosses.example']);
  await expect(titles).toHaveText(['Starscourge Radahn', 'List']);
  await search.fill('wiki.example');
  await expect(titles).toHaveText(['Malenia, Blade of Miquella', 'Starscourge Radahn', 'Items']);
  await search.fill('nothing like this');
  await expect(groups(page)).toHaveCount(0);
  await expect(page.locator('#history-empty')).toHaveText('No pages found.');
  await search.fill('');
  await expect(groups(page)).toHaveCount(3);
  await expect(page.locator('#history-empty')).toBeHidden();

  // The log never has the searches nor the history.
  const log = fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
  for (const text of ['wiki.example', 'Malenia', 'nothing like this', 'caelid', 'CAELID']) expect(log).not.toContain(text);
});

test('"Only <list>": the visits made from the current list, kept until the app is closed', async () => {
  o = await launch({
    history: {
      version: 1,
      entries: [
        entry('https://game.example/a', 1, { title: 'From the game', lists: [GAME] }),
        entry('https://both.example/b', 2, { title: 'Both', lists: [null, GAME] }),
        entry('https://general.example/c', 3, { title: 'General only', lists: [null] }),
      ],
    },
    foregroundApp: GAME_APP,
  });
  const { page } = o;
  await page.locator('#history-btn').click();
  await expect(page.locator('#history-only-label')).toHaveText('Only Game');
  await expect(page.locator('#history-only')).not.toBeChecked();
  await expect(hosts(page)).toHaveCount(3);
  await page.locator('#history-only').check();
  await expect(hosts(page)).toHaveText(['game.example', 'both.example']);

  // Over no application: the general list's, still on.
  await o.hide();
  await o.show(null);
  await page.locator('#history-btn').click();
  await expect(page.locator('#history-only-label')).toHaveText('Only General');
  await expect(page.locator('#history-only')).toBeChecked();
  await expect(hosts(page)).toHaveText(['both.example', 'general.example']);
  await page.locator('#history-only').uncheck();
  await expect(hosts(page)).toHaveCount(3);
});

test('a page opens in Browse, is added to the list, is deleted; a site is deleted after a confirmation', async () => {
  const a = site(server.url('/A'), 'A');
  o = await launch({
    prefs: { lists: [list(GAME, [a])] },
    foregroundApp: GAME_APP,
    history: {
      version: 1,
      entries: [
        entry(server.url('/B'), 1, { title: 'B', lists: [GAME] }),
        entry(server.url('/A'), 2, { title: 'A', lists: [GAME] }),
        entry(server.url('/C'), 3, { title: 'C', lists: [GAME] }),
        entry('https://gone.example/1', 4, { title: 'Gone 1' }),
        entry('https://gone.example/2', 5, { title: 'Gone 2' }),
      ],
    },
  });
  let { page } = o;
  const host = new URL(server.base).host;
  await page.locator('#history-btn').click();
  const row = (title) => group(page, host).locator('.he').filter({ has: page.locator('.he-title', { hasText: new RegExp(`^${title}$`) }) });

  // The list's last tab, as the other fixed tabs.
  const gameList = () => o.savedPrefs().lists.find((l) => l.match?.exe === 'game');
  await expect.poll(() => gameList().activeTab).toBe(':history');

  // The address of a bookmark of the list: no "Add to bookmarks".
  await expect(row('A').locator('.he-add')).toBeDisabled();
  await expect(row('B').locator('.he-add')).toBeEnabled();
  await expect(row('B').locator('.he-add')).toHaveText('Add to bookmarks');

  // Add to bookmarks: a tab at the end of the list, with its title and no confirmation.
  await row('B').locator('.he-add').click();
  await expect(page.locator('#tabs .tab')).toHaveCount(2);
  await expect(page.locator('#tabs .tab').nth(1)).toHaveAttribute('title', 'B');
  await expect(row('B').locator('.he-add')).toBeDisabled();
  await expect.poll(() => gameList().sites.map((s) => s.url)).toEqual([server.url('/A'), server.url('/B')]);
  await expect(page.locator('#history-page')).toBeVisible();

  // Delete a page.
  await row('C').locator('.he-delete').click();
  await expect(row('C')).toHaveCount(0);
  await expect.poll(async () => (await o.test('history')).map((e) => e.url)).not.toContain(server.url('/C'));

  // Delete a site: cancelled, then confirmed.
  await group(page, 'gone.example').locator('.hg-delete').click();
  await expect(page.locator('#dialog-msg')).toHaveText('Delete from the history the 2 pages visited on gone.example?');
  await page.locator('#dialog-cancel').click();
  await expect(group(page, 'gone.example')).toHaveCount(1);
  await group(page, 'gone.example').locator('.hg-delete').click();
  await page.locator('#dialog-ok').click();
  await expect(group(page, 'gone.example')).toHaveCount(0);
  await o.test('saveHistory');
  expect(o.savedHistory().entries.map((e) => e.url).sort()).toEqual([server.url('/A'), server.url('/B')].sort());

  // At the next start the list opens on its last tab, the History page.
  await o.close({ keepDir: true });
  o = await launch({ dir: o.dir, foregroundApp: GAME_APP });
  ({ page } = o);
  await expect(page.locator('#history-page')).toBeVisible();
  await expect(page.locator('#history-btn')).toHaveClass(/active/);
  await expect(hosts(page)).toHaveText([host]);

  // A click on a page opens it in Browse.
  await row('A').locator('.he-open').click();
  await expect(page.locator('#browse-btn')).toHaveClass(/active/);
  await expect(page.locator('#nav-url')).toHaveValue(server.url('/A'));
  await expect.poll(() => o.inSite(server.url('/A'), (d) => d.getElementById('name')?.textContent).catch(() => null)).toBe('A');
});

test('the description and the favicon of the pages visited are kept with the history', async () => {
  const desc = site(server.url('/D?desc=' + encodeURIComponent('  A page   about\n things ')), 'D');
  o = await launch({ prefs: { lists: [list(null, [desc], { activeTab: desc.id })] } });
  const { page } = o;
  const host = new URL(server.base).host;
  const description = async (url) => (await o.test('history')).find((e) => e.url === url)?.description;
  // <meta name="description">, whitespace collapsed.
  await expect.poll(() => description(desc.url)).toBe('A page about things');
  // og:description when there is none.
  await page.locator('#browse-btn').click();
  const og = server.url('/E?og=Open+graph');
  await page.locator('#nav-url').fill(og);
  await page.locator('#nav-url').press('Enter');
  await expect.poll(() => description(og)).toBe('Open graph');
  // No description: none kept.
  // (Reached from the page: Enter in the address bar of a loaded page can
  // hang the test, see test/README.md.)
  const none = server.url('/F');
  await o.inSite(og, () => { location.href = '/F'; });
  await expect.poll(async () => (await o.test('history')).some((e) => e.url === none)).toBe(true);
  expect(await description(none)).toBeUndefined();

  // The favicon of the host, downloaded by main.js.
  await expect.poll(async () => (await o.test('historyIcons'))[host]).toMatch(/^data:image\/png;base64,/);
  await page.locator('#history-btn').click();
  await expect(group(page, host).locator('img.hg-icon')).toHaveAttribute('src', /^data:image\/png/);
  // Found by its description.
  await page.locator('#history-search').fill('about things');
  await expect(page.locator('#history-groups .he-title')).toHaveText(['D']);

  // Saved, and dropped with the last page of its host.
  await o.test('saveHistory');
  expect(o.savedHistory().icons[host]).toMatch(/^data:image\/png/);
  await page.locator('#history-search').fill('');
  await group(page, host).locator('.hg-delete').click();
  await page.locator('#dialog-ok').click();
  await expect(groups(page)).toHaveCount(0);
  await expect(page.locator('#history-empty')).toHaveText('No pages in the history.');
  await o.test('saveHistory');
  expect(o.savedHistory()).toMatchObject({ entries: [], icons: {} });
});

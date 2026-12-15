// Suggestions of the address fields: the address bar, the add dialog and
// the start page in the Settings, from the lists and the history.
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const GAME_APP = { exe: 'Game.exe', name: 'Game', title: 'Game' };
const GAME = { exe: 'game' };
const tabs = (page) => page.locator('#tabs .tab');
const heads = (page) => page.locator('#suggest .suggest-head');
const names = (page) => page.locator('#suggest .suggest-name');
const selected = (page) => page.locator('#suggest .suggest-item[aria-selected="true"] .suggest-name');

const history = (entries) => ({
  version: 1,
  entries: entries.map(([url, title, visits = 1]) => ({ url, title, lastVisit: Date.now() - 60000, visits, lists: [null] })),
});

// The Game list with "Game wiki", the general list with "Other wiki", the
// history with a page of neither.
function setup() {
  const a = site(server.url('/GameWiki'), 'Game wiki');
  const b = site(server.url('/B'), 'Other wiki');
  return {
    a, b,
    prefs: { lists: [list(GAME, [a]), list(null, [b])] },
    history: history([[server.url('/C'), 'Wiki history'], ['https://unrelated.example/', 'Nothing']]),
  };
}

test('the address bar suggests the bookmarks of the lists and the history; arrows and Enter open one', async () => {
  const { prefs, history: h } = setup();
  o = await launch({ prefs, history: h, foregroundApp: GAME_APP });
  const { page } = o;
  await page.locator('#browse-btn').click();
  const field = page.locator('#nav-url');
  await field.pressSequentially('wiki');
  await expect(page.locator('#suggest')).toBeVisible();
  await expect(field).toHaveAttribute('aria-expanded', 'true');
  await expect(heads(page)).toHaveText(['Bookmarks — Game', 'Other lists', 'History']);
  await expect(names(page)).toHaveText(['Game wiki', 'Other wiki', 'Wiki history']);
  // The matching part highlighted; the current list's bookmark offered as its tab.
  await expect(names(page).first().locator('mark')).toHaveText(['wiki']);
  await expect(page.locator('#suggest .suggest-tag')).toHaveText(['Switch to tab']);
  await expect(page.locator('#suggest .suggest-list')).toHaveText(['General']);
  await expect(page.locator('#suggest')).not.toContainText('Nothing');

  // Down three times: the history page; up wraps through "none".
  await field.press('ArrowDown');
  await expect(selected(page)).toHaveText('Game wiki');
  await expect(field).toHaveAttribute('aria-activedescendant', 'suggest-0');
  await field.press('ArrowDown');
  await field.press('ArrowDown');
  await expect(selected(page)).toHaveText('Wiki history');
  await field.press('Enter');
  await expect(page.locator('#suggest')).toBeHidden();
  await expect(field).toHaveAttribute('aria-expanded', 'false');
  expect(await o.inSite(server.url('/C'), (d) => d.title)).toBe('C');
  await expect(field).toHaveValue(server.url('/C'));
  await expect(page.locator('#browse-btn')).toHaveClass(/active/);
});

test('a bookmark of the current list switches to its tab; clicked with the mouse', async () => {
  const { prefs, history: h } = setup();
  o = await launch({ prefs, history: h, foregroundApp: GAME_APP });
  const { page } = o;
  await page.locator('#browse-btn').click();
  await page.locator('#nav-url').pressSequentially('game');
  await expect(names(page)).toHaveText(['Game wiki']);
  await page.locator('#suggest .suggest-item').first().click();
  await expect(tabs(page).first()).toHaveClass(/active/);
  await expect(page.locator('#nav-url')).toHaveValue(server.url('/GameWiki'));
  await expect(page.locator('#suggest')).toBeHidden();
  await o.inSite(server.url('/GameWiki'), (d) => d.title);   // loaded: its address no longer replaces what is typed
  // In its own tab the bookmark is not offered as a tab to switch to.
  await page.locator('#nav-url').fill('');
  await page.locator('#nav-url').pressSequentially('game');
  await expect(names(page)).toHaveText(['GameWiki']);   // named after its page by now
  await expect(page.locator('#suggest .suggest-tag')).toHaveCount(0);
});

test('Esc closes the suggestions first, then does what it does in the field; closed when the overlay hides', async () => {
  const { prefs, history: h } = setup();
  o = await launch({ prefs, history: h, foregroundApp: GAME_APP });
  const { page } = o;
  await tabs(page).first().click();
  const field = page.locator('#nav-url');
  await o.inSite(server.url('/GameWiki'), (d) => d.title);
  await expect(field).toHaveValue(server.url('/GameWiki'));
  await field.fill('');
  await field.pressSequentially('wiki');
  await expect(page.locator('#suggest')).toBeVisible();
  await field.press('Escape');
  await expect(page.locator('#suggest')).toBeHidden();
  await expect(field).toHaveValue('wiki');
  await expect(field).toBeFocused();
  // The second Esc: the field shows the page's address again.
  await field.press('Escape');
  await expect(field).toHaveValue(server.url('/GameWiki'));

  // Down arrow opens them again on the text; hiding the overlay closes them.
  await field.fill('other');
  await expect(names(page)).toHaveText(['Other wiki']);
  await field.press('Escape');
  await expect(page.locator('#suggest')).toBeHidden();
  await field.press('ArrowDown');
  await expect(names(page)).toHaveText(['Other wiki']);
  await o.hide();
  await expect(page.locator('#suggest')).toBeHidden();
  // Shown again: the app does not quit hidden.
  await o.show();
});

test('inline completion of a host, not while deleting', async () => {
  o = await launch({ history: history([['https://www.wikipedia.example/Main', 'Wikipedia', 3]]) });
  const { page } = o;
  await page.locator('#browse-btn').click();
  const field = page.locator('#nav-url');
  const selection = () => field.evaluate((e) => [e.selectionStart, e.selectionEnd]);
  await field.pressSequentially('wik');
  await expect(field).toHaveValue('wikipedia.example');
  expect(await selection()).toEqual([3, 17]);
  // A key typed replaces the completion, which follows again.
  await field.press('i');
  await expect(field).toHaveValue('wikipedia.example');
  expect(await selection()).toEqual([4, 17]);
  // Backspace deletes the completion and nothing comes back.
  await field.press('Backspace');
  await expect(field).toHaveValue('wiki');
  await field.press('Backspace');
  await expect(field).toHaveValue('wik');
  // Esc takes the completion away with the suggestions.
  await field.press('i');
  await expect(field).toHaveValue('wikipedia.example');
  await field.press('Escape');
  await expect(field).toHaveValue('wiki');
});

test('the add dialog suggests the pages not in the list; one chosen is added', async () => {
  const { a, history: h, prefs } = setup();
  h.entries.push({ url: a.url, title: 'Game wiki', lastVisit: Date.now(), visits: 5, lists: [GAME] });
  o = await launch({ prefs, history: h, foregroundApp: GAME_APP });
  const { page } = o;
  await page.locator('#add-tab').click();
  const field = page.locator('#add-input');
  await field.pressSequentially('wiki');
  // Not the Game list's own bookmark, from the lists nor from the history.
  await expect(heads(page)).toHaveText(['Other lists', 'History']);
  await expect(names(page)).toHaveText(['Other wiki', 'Wiki history']);
  await field.press('ArrowUp');
  await expect(selected(page)).toHaveText('Wiki history');
  // Esc closes the suggestions, not the dialog.
  await field.press('Escape');
  await expect(page.locator('#suggest')).toBeHidden();
  await expect(page.locator('#add-dialog')).toBeVisible();
  await field.press('ArrowDown');
  await field.press('ArrowUp');
  await field.press('Enter');
  await expect(page.locator('#add-dialog')).toBeHidden();
  await expect.poll(() => o.savedPrefs().lists.find((l) => l.match?.exe === 'game').sites.map((s) => s.url))
    .toEqual([a.url, server.url('/C')]);
});

test('the start page in the Settings: a suggestion chosen is saved', async () => {
  const { prefs, history: h } = setup();
  o = await launch({ prefs, history: h, foregroundApp: GAME_APP });
  const { page } = o;
  await page.locator('#settings-btn').click();
  const field = page.locator('#opt-browse-start');
  await field.pressSequentially('history');
  await expect(names(page)).toHaveText(['Wiki history']);
  await page.locator('#suggest .suggest-item').first().click();
  await expect(field).toHaveValue(server.url('/C'));
  await expect.poll(() => o.savedPrefs().settings.browseStart).toBe(server.url('/C'));
});

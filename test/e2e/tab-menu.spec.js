// Context menu of the sites' tabs, and the keyboard on the tabs.
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const tabs = (page) => page.locator('#tabs .tab');

// Replaces the native menu: each one shown is recorded in global.testMenus
// instead, to be answered with choose().
const recordMenus = (app) => app.evaluate(({ Menu }) => {
  global.testMenus = [];
  const build = Menu.buildFromTemplate.bind(Menu);
  Menu.buildFromTemplate = (template) => {
    const menu = build(template);
    menu.popup = (options) => { global.testMenus.push({ template, options }); };
    return menu;
  };
});
const menuCount = (app) => app.evaluate(() => global.testMenus.length);
// Waits for the `n`th menu: its items, the disabled ones in parentheses.
async function menuItems(app, n) {
  await expect.poll(() => menuCount(app)).toBe(n);
  return app.evaluate(() => global.testMenus.at(-1).template
    .map((i) => (i.type ? '-' : i.enabled ? i.label : `(${i.label})`)));
}
// Clicks an item of the last menu (null: closes it), in the order of some
// systems: the menu is closed first, then the click arrives.
const choose = (app, label) => app.evaluate((_e, label) => {
  const { template, options } = global.testMenus.at(-1);
  options.callback();
  if (label) template.find((i) => i.label === label).click();
}, label);
const webviewUrls = (app) => app.evaluate(({ webContents }) => webContents.getAllWebContents()
  .filter((w) => w.getType() === 'webview').map((w) => w.getURL()).sort());

// Two tabs, the first one open.
async function start(prefs = {}) {
  const a = site(server.url('/A'), 'A'), b = site(server.url('/B'), 'B');
  o = await launch({ prefs: { lists: [list(null, [a, b], { activeTab: a.id })], ...prefs } });
  await o.inSite(a.url, (d) => d.title);
  await recordMenus(o.app);
  return { ...o, a, b };
}

test('items enabled according to the tab\'s page', async () => {
  const { page, app, b } = await start();
  await tabs(page).nth(0).click({ button: 'right' });
  expect(await menuItems(app, 1)).toEqual(['Reload', 'Open in default browser', 'Copy address', '-', '(Add to another list…)', '(Free memory)', 'Remove bookmark']);
  await choose(app, null);
  // Never opened, and the right click does not open it.
  await tabs(page).nth(1).click({ button: 'right' });
  expect(await menuItems(app, 2)).toEqual(['(Reload)', 'Open in default browser', 'Copy address', '-', '(Add to another list…)', '(Free memory)', 'Remove bookmark']);
  await choose(app, null);
  await expect(tabs(page).nth(0)).toHaveClass(/active/);
  // Open and not the current one.
  await tabs(page).nth(1).click();
  await o.inSite(b.url, (d) => d.title);
  await tabs(page).nth(0).click({ button: 'right' });
  expect(await menuItems(app, 3)).toEqual(['Reload', 'Open in default browser', 'Copy address', '-', '(Add to another list…)', 'Free memory', 'Remove bookmark']);
  await choose(app, null);
  // Not on the fixed tabs. On macOS a right click selects the word under
  // the pointer, and a selection has its own menu: only those of the tabs
  // are counted.
  await page.locator('#home-btn').click({ button: 'right' });
  await page.waitForTimeout(300);
  expect(await app.evaluate(() => global.testMenus
    .filter(({ template }) => template.some((i) => i.label === 'Remove bookmark')).length)).toBe(3);
});

test('Reload, Free memory and Remove bookmark', async () => {
  const { page, app, a, b } = await start();
  await o.inSite(a.url, (d) => { d.body.dataset.mark = '1'; });
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 1);
  await choose(app, 'Reload');
  await expect.poll(() => o.inSite(a.url, (d) => d.body.dataset.mark ?? null)).toBe(null);

  // The page closed is reopened where it was, not on the site's address.
  await o.inSite(a.url, (d) => { d.defaultView.history.pushState(null, '', '/A/deeper'); });
  await tabs(page).nth(1).click();
  await o.inSite(b.url, (d) => d.title);
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 2);
  await choose(app, 'Free memory');
  await expect.poll(() => webviewUrls(app)).toEqual([b.url]);
  await expect(tabs(page)).toHaveCount(2);
  await tabs(page).nth(0).click();
  await expect.poll(() => webviewUrls(app)).toEqual([server.url('/A/deeper'), b.url]);

  await tabs(page).nth(1).click({ button: 'right' });
  await menuItems(app, 3);
  await choose(app, 'Remove bookmark');
  await expect(page.locator('#dialog')).toBeVisible();
  await expect(tabs(page)).toHaveCount(2);
  await page.locator('#dialog-ok').click();
  await expect(tabs(page)).toHaveCount(1);
});

test('Copy address copies the site\'s address, which is not logged', async () => {
  const { page, app, a } = await start();
  // The clipboard is the user's: replaced.
  await app.evaluate(({ clipboard }) => { clipboard.writeText = (text) => { global.testCopied = text; }; });
  await o.inSite(a.url, (d) => { d.defaultView.history.pushState(null, '', '/A/deeper'); });
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 1);
  await choose(app, 'Copy address');
  await expect.poll(() => app.evaluate(() => global.testCopied)).toBe(a.url);
  const log = () => require('fs').readFileSync(require('path').join(o.dir, 'overlay.log'), 'utf8');
  await expect.poll(log).toContain('tab menu: copyLink, site 1/2');
  expect(log()).not.toContain(server.base);
});

test('Open in default browser: the page\'s current address, the last visited or the site\'s', async () => {
  const { page, app, a, b } = await start();
  const opened = () => app.evaluate(() => global.overlayTest.openedInBrowser);
  const open = async (tab, n) => {
    await tabs(page).nth(tab).click({ button: 'right' });
    await menuItems(app, n);
    await choose(app, 'Open in default browser');
    await expect.poll(async () => (await opened()).length).toBe(n);
    return (await opened()).at(-1);
  };
  // Loaded: where the page is now, not the site's address.
  await o.inSite(a.url, (d) => { d.defaultView.history.pushState(null, '', '/A/deeper'); });
  expect(await open(0, 1)).toBe(server.url('/A/deeper'));
  // Never opened: the site's address; the page is not loaded nor shown.
  expect(await open(1, 2)).toBe(b.url);
  await expect(tabs(page).nth(0)).toHaveClass(/active/);
  expect(await webviewUrls(app)).toEqual([server.url('/A/deeper')]);
  // Closed to free memory: the last page visited.
  await tabs(page).nth(1).click();
  await o.inSite(b.url, (d) => d.title);
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 3);
  await choose(app, 'Free memory');
  await expect.poll(() => webviewUrls(app)).toEqual([b.url]);
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 4);
  await choose(app, 'Open in default browser');
  await expect.poll(opened).toEqual([server.url('/A/deeper'), b.url, server.url('/A/deeper')]);
  expect(await webviewUrls(app)).toEqual([b.url]);

  const log = () => require('fs').readFileSync(require('path').join(o.dir, 'overlay.log'), 'utf8');
  await expect.poll(log).toContain('tab menu: openExternal, site 2/2');
  expect(log()).not.toContain(server.base);
});

test('Open in default browser: only http(s) addresses', async () => {
  const { page, app } = await start();
  const log = () => require('fs').readFileSync(require('path').join(o.dir, 'overlay.log'), 'utf8');
  const refused = () => log().split('system browser: address refused, not http(s)').length - 1;
  const urls = ['file:///C:/secret.txt', 'steam://run/1', 'not an address', undefined];
  for (const [i, pageUrl] of urls.entries()) {
    const answer = page.evaluate((pageUrl) => window.overlay.tabMenu({ loaded: true, shown: true, url: '', pageUrl, at: null }), pageUrl);
    await menuItems(app, i + 1);
    await choose(app, 'Open in default browser');
    await answer;
    await expect.poll(refused).toBe(i + 1);
  }
  expect(await app.evaluate(() => global.overlayTest.openedInBrowser)).toEqual([]);
  expect(log()).not.toContain('secret');
});

test('menu of the Browse tab: its page\'s current address', async () => {
  const { page, app } = await start();
  await app.evaluate(({ clipboard }) => { clipboard.writeText = (text) => { global.testCopied = text; }; });
  const browse = page.locator('#browse-btn');
  // Nothing opened yet.
  await browse.click({ button: 'right' });
  expect(await menuItems(app, 1)).toEqual(['(Reload)', '(Open in default browser)', '(Copy address)']);
  await choose(app, null);
  await expect(tabs(page).nth(0)).toHaveClass(/active/);

  await browse.click();
  await page.locator('#nav-url').fill(server.url('/Found'));
  await page.locator('#nav-url').press('Enter');
  await o.inSite(server.url('/Found'), (d) => { d.body.dataset.mark = '1'; d.defaultView.history.pushState(null, '', '/Found/deeper'); });
  const all = ['Reload', 'Open in default browser', 'Copy address'];
  await browse.click({ button: 'right' });
  expect(await menuItems(app, 2)).toEqual(all);
  await choose(app, 'Copy address');
  await expect.poll(() => app.evaluate(() => global.testCopied)).toBe(server.url('/Found/deeper'));
  // Also from another tab, which stays the current one; with the keyboard.
  await tabs(page).nth(0).click();
  await browse.focus();
  await page.keyboard.press('Shift+F10');
  expect(await menuItems(app, 3)).toEqual(all);
  await choose(app, 'Open in default browser');
  await expect.poll(() => app.evaluate(() => global.overlayTest.openedInBrowser)).toEqual([server.url('/Found/deeper')]);
  await expect(tabs(page).nth(0)).toHaveClass(/active/);
  await browse.click({ button: 'right' });
  await menuItems(app, 4);
  await choose(app, 'Reload');
  await expect.poll(() => o.inSite(server.url('/Found'), (d) => d.body.dataset.mark ?? null)).toBe(null);

  const log = () => require('fs').readFileSync(require('path').join(o.dir, 'overlay.log'), 'utf8');
  await expect.poll(log).toContain('tab menu: reload, Browse');
  expect(log()).not.toContain(server.base);
});

test('a dialog keeps the keyboard when a site\'s page takes the focus', async () => {
  const a = site(server.url('/A'), 'A'), b = site(server.url('/B'), 'B');
  const other = list({ exe: 'other' }, [], { name: 'Other' });
  o = await launch({ prefs: { lists: [list(null, [a, b], { activeTab: b.id }), other] } });
  const { page, app } = o;
  await o.inSite(b.url, (d) => d.title);
  await recordMenus(app);
  // What Chromium can do on its own on a slow Mac (#45): the focus moves
  // into the open site's page, behind the dialog.
  const siteTakesFocus = () => page.evaluate(() => document.querySelector('webview').focus());
  const log = () => require('fs').readFileSync(require('path').join(o.dir, 'overlay.log'), 'utf8');

  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 1);
  await choose(app, 'Add to another list…');
  await expect(page.locator('#copy-lists')).toBeFocused();
  await siteTakesFocus();
  await expect.poll(log).toContain('focus taken back by the dialog');
  await expect(page.locator('#copy-lists')).toBeFocused();
  // The element that had it last, not the first one.
  await page.locator('#copy-cancel').focus();
  await siteTakesFocus();
  await expect(page.locator('#copy-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#copy-dialog')).toBeHidden();

  // Shown again, the site's page taking the focus before the dialog gives
  // it (its focus() skipped once here): its first element, not the Cancel
  // of the previous time.
  await page.evaluate(() => {
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (...args) {
      if (this.id !== 'copy-lists') return focus.apply(this, args);
      HTMLElement.prototype.focus = focus;
      return undefined;
    };
  });
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 2);
  await choose(app, 'Add to another list…');
  await expect(page.locator('#copy-dialog')).toBeVisible();
  await expect.poll(() => page.evaluate(() => HTMLElement.prototype.focus.toString().includes('copy-lists'))).toBe(false);
  await siteTakesFocus();
  await expect(page.locator('#copy-lists')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#copy-dialog')).toBeHidden();

  // The other dialogs too: the confirmation of the removal.
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 3);
  await choose(app, 'Remove bookmark');
  await expect(page.locator('#dialog')).toBeVisible();
  await expect(page.locator('#dialog-ok')).toBeFocused();
  await siteTakesFocus();
  await expect(page.locator('#dialog-ok')).toBeFocused();
  await page.locator('#dialog-cancel').click();
  await expect(page.locator('#dialog')).toBeHidden();

  // Without a dialog the site's page keeps it.
  await siteTakesFocus();
  await expect.poll(() => page.evaluate(() => document.activeElement.tagName)).toBe('WEBVIEW');
});

test('Add to another list: a copy of the bookmark in the list chosen, not where it is already', async () => {
  const icon = 'data:image/png;base64,iVBORw0KGgo=';
  const a = { ...site(server.url('/A'), 'A'), icon, iconSrc: server.url('/A/icon.png') };
  const b = site(server.url('/B'), 'B');
  const game = list({ exe: 'game' }, [site(server.url('/A'), 'A in game')], { name: 'Game' });
  const other = list({ exe: 'other' }, [], { name: 'Other' });
  o = await launch({ prefs: { lists: [list(null, [a, b], { activeTab: b.id }), game, other] } });
  const { page, app } = o;
  await o.inSite(b.url, (d) => d.title);
  await recordMenus(app);
  const options = page.locator('#copy-lists [role="option"]');

  // Cancelled: nothing changes.
  await tabs(page).nth(0).click({ button: 'right' });
  // A never opened: Reload and Free memory disabled.
  expect(await menuItems(app, 1)).toEqual(['(Reload)', 'Open in default browser', 'Copy address', '-', 'Add to another list…', '(Free memory)', 'Remove bookmark']);
  await choose(app, 'Add to another list…');
  await expect(page.locator('#copy-dialog')).toBeVisible();
  await expect(page.locator('#copy-msg')).toHaveText('Add "A" to the list:');
  // The other lists; Game already has the address.
  await expect(options).toHaveText(['Gamealready in the list', 'Other']);
  await expect(options.nth(0)).toHaveAttribute('aria-disabled', 'true');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  // Not selectable, by click or with the arrows.
  await options.nth(0).click({ force: true });   // Playwright does not click a disabled one by itself
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#copy-lists')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'false');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#copy-dialog')).toBeHidden();

  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 2);
  await choose(app, 'Add to another list…');
  // Enter confirms.
  await expect(page.locator('#copy-lists')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#copy-dialog')).toBeHidden();
  // Address, name and icon; the tabs of the list in use stay as they are.
  const sitesOf = (id) => o.savedPrefs().lists.find((l) => l.id === id).sites;
  await expect.poll(() => sitesOf(other.id).length).toBe(1);
  const [copy] = sitesOf(other.id);
  expect(copy).toMatchObject({ url: a.url, title: 'A', icon, iconSrc: a.iconSrc });
  expect(copy.id).not.toBe(a.id);
  expect(sitesOf(game.id)).toHaveLength(1);
  await expect(tabs(page)).toHaveText(['A', 'B']);
  await expect(tabs(page).nth(1)).toHaveClass(/active/);

  // Now in every other list: nothing to choose.
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 3);
  await choose(app, 'Add to another list…');
  await expect(page.locator('#copy-lists [aria-disabled="true"]')).toHaveCount(2);
  await expect(page.locator('#copy-lists [aria-selected="true"]')).toHaveCount(0);
  await expect(page.locator('#copy-ok')).toBeDisabled();
  await page.locator('#copy-cancel').click();

  const log = () => require('fs').readFileSync(require('path').join(o.dir, 'overlay.log'), 'utf8');
  await expect.poll(log).toContain('site copied: site 1/2 of general list to list of other');
  expect(log()).toContain('copy of site 1/2 of general list cancelled');
  expect(log()).not.toContain(server.base);
});

test('Add to another list: many lists scroll in the dialog; double click chooses', async () => {
  const a = site(server.url('/A'), 'A');
  const others = Array.from({ length: 30 }, (_, i) => list({ exe: `game${i}` }, [], { name: `Game ${i}` }));
  o = await launch({ prefs: { lists: [list(null, [a], { activeTab: a.id }), ...others] } });
  const { page, app } = o;
  await o.inSite(a.url, (d) => d.title);
  await recordMenus(app);
  await tabs(page).nth(0).click({ button: 'right' });
  await menuItems(app, 1);
  await choose(app, 'Add to another list…');
  const box = page.locator('#copy-lists');
  await expect(box.locator('[role="option"]')).toHaveCount(30);
  expect(await box.evaluate((b) => b.scrollHeight > b.clientHeight)).toBe(true);
  // The selection follows the keyboard into view.
  await page.keyboard.press('End');
  const last = box.locator('[role="option"]').last();
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await expect(last).toBeInViewport();
  await box.locator('[role="option"]', { hasText: 'Game 28' }).dblclick();
  await expect(page.locator('#copy-dialog')).toBeHidden();
  await expect.poll(() => o.savedPrefs().lists.find((l) => l.id === others[28].id).sites.map((s) => s.url)).toEqual([a.url]);
});

test('Add to another list: disabled when there is no other list', async () => {
  const { page, app } = await start();
  await tabs(page).nth(0).click({ button: 'right' });
  expect(await menuItems(app, 1)).toContain('(Add to another list…)');
});

test('keyboard: arrows between the tabs, Enter opens, Shift+F10 opens the menu', async () => {
  const { page, app } = await start();
  await page.locator('#browse-btn').focus();
  await page.keyboard.press('Tab');
  await expect(tabs(page).nth(0)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tabs(page).nth(1)).toBeFocused();
  await expect(tabs(page).nth(0)).toHaveClass(/active/);

  await page.keyboard.press('Shift+F10');
  expect(await menuItems(app, 1)).toEqual(['(Reload)', 'Open in default browser', 'Copy address', '-', '(Add to another list…)', '(Free memory)', 'Remove bookmark']);
  // Below the tab, not at the pointer.
  const box = await tabs(page).nth(1).boundingBox();
  const at = await app.evaluate(() => { const { x, y } = global.testMenus.at(-1).options; return { x, y }; });
  expect(at).toEqual({ x: Math.round(box.x), y: Math.round(box.y + box.height) });
  // Not removed: the focus goes back to the tab.
  await choose(app, 'Remove bookmark');
  await expect(page.locator('#dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tabs(page).nth(1)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(tabs(page).nth(1)).toHaveClass(/active/);
  await expect(tabs(page).nth(1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs(page).nth(0)).toBeFocused();
});

test('the overlay does not hide on blur while the menu is open', async () => {
  const { page, app } = await start({ settings: { hideOnBlur: true } });
  // The focus as the main process sees it is set by the test.
  await app.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows();
    global.testFocused = true;
    win.isFocused = () => global.testFocused;
    win.focus = () => { global.testFocused = true; };
  });
  const blur = () => app.evaluate(({ BrowserWindow }) => {
    global.testFocused = false;
    BrowserWindow.getAllWindows()[0].emit('blur');
  });
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  await tabs(page).nth(1).click({ button: 'right' });
  await menuItems(app, 1);
  await blur();
  expect(await visible()).toBe(true);
  // A command chosen: the overlay takes the focus back.
  await choose(app, 'Remove bookmark');
  await expect.poll(() => app.evaluate(() => global.testFocused)).toBe(true);
  expect(await visible()).toBe(true);
});

test('the focus is left to the system browser, and the overlay hides on blur', async () => {
  const { page, app } = await start({ settings: { hideOnBlur: true } });
  await app.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows();
    global.testFocusCalls = 0;
    global.overlayTest.platform.ownsForeground = () => false;   // the browser has it
    win.isFocused = () => false;
    win.focus = () => { global.testFocusCalls++; };
  });
  await tabs(page).nth(1).click({ button: 'right' });
  await menuItems(app, 1);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].emit('blur'); });
  await choose(app, 'Open in default browser');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(false);
  expect(await app.evaluate(() => global.testFocusCalls)).toBe(0);
});

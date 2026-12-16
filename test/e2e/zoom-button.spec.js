// The zoom button of the bar and its menu of saved positions (see 'window
// zoom' in main.js and 'zoom button' in index.js), and the handling shared
// by the page's menus and panels ('menus and panels' in index.js).
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

// Maximizing needs a window manager: none under xvfb.
const noWindowManager = !!process.env.CI && process.platform === 'linux';

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const menu = (page) => page.locator('#zoom-menu');
const items = (page) => page.locator('#zoom-menu .zoom-item');
const positions = (page) => page.locator('#zoom-menu .zoom-position');

const bounds = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
const maximized = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized());
// Bounds on the primary screen, `n` making each one different.
const somewhere = (app, n = 0) => app.evaluate(({ screen }, n) => {
  const w = screen.getPrimaryDisplay().workArea;
  return { x: w.x + 20 + n * 10, y: w.y + 20 + n * 10, width: 600 + n * 10, height: 400 };
}, n);
// Returns the bounds the window got (with a scale factor, maybe a pixel off).
async function setBounds(app, b) {
  await app.evaluate(({ BrowserWindow }, b) => BrowserWindow.getAllWindows()[0].setBounds(b), b);
  return bounds(app);
}

async function openByRightClick(page) {
  await page.locator('#zoom-btn').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
}

test('a click maximizes the window and restores it, the icon following', async () => {
  test.skip(noWindowManager, 'no window manager under xvfb');
  o = await launch();
  const { app, page } = o;
  const button = page.locator('#zoom-btn');
  const before = await bounds(app);

  await button.click();
  await expect.poll(() => maximized(app)).toBe(true);
  await expect(button).toHaveClass(/zoomed/);
  await button.click();
  await expect.poll(() => maximized(app)).toBe(false);
  await expect(button).not.toHaveClass(/zoomed/);
  expect(await bounds(app)).toEqual(before);

  // Maximized by the system (a double click on the bar) with the menu open:
  // the button follows, the menu closes.
  await openByRightClick(page);
  await expect(items(page).first()).toHaveText('Maximize');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
  await expect(button).toHaveClass(/zoomed/);
  await expect(menu(page)).toBeHidden();
  await openByRightClick(page);
  await expect(items(page).first()).toHaveText('Restore');
  await expect(page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' })).toBeDisabled();
});

test('positions saved, applied and removed', async () => {
  o = await launch();
  const { app, page } = o;
  const first = await setBounds(app, await somewhere(app, 0));

  // No position yet: the zoom, the separator, saving.
  await openByRightClick(page);
  await expect(items(page)).toHaveText(['Maximize', 'Save current position']);
  await page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' }).click();
  await expect(menu(page)).toBeHidden();
  await expect.poll(() => o.savedPrefs().windowPositions).toEqual([first]);

  const second = await setBounds(app, await somewhere(app, 1));
  await openByRightClick(page);
  await page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' }).click();
  await expect.poll(() => o.savedPrefs().windowPositions).toEqual([first, second]);

  // The current one checked, saving it again disabled; drawn on its screen.
  await openByRightClick(page);
  await expect(positions(page)).toHaveCount(2);
  const apply = (i) => positions(page).nth(i).locator('.zoom-item');
  await expect(apply(0)).toHaveAttribute('aria-checked', 'false');
  await expect(apply(1)).toHaveAttribute('aria-checked', 'true');
  await expect(apply(0)).toHaveAttribute('aria-label', `Primary · ${first.width} × ${first.height} · ${first.x}, ${first.y}`);
  await expect(positions(page).nth(0).locator('.zoom-preview-name')).toHaveText('Primary');
  await expect(page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' })).toBeDisabled();

  await apply(0).click();
  await expect(menu(page)).toBeHidden();
  await expect.poll(() => bounds(app)).toEqual(first);

  // Removed: the menu stays open, with the other one.
  await openByRightClick(page);
  await positions(page).nth(1).locator('.zoom-remove').click();
  await expect(menu(page)).toBeVisible();
  await expect(positions(page)).toHaveCount(1);
  await expect.poll(() => o.savedPrefs().windowPositions).toEqual([first]);
});

test('a position on no screen is disabled; invalid ones are dropped', async () => {
  const far = { x: 100000, y: 100000, width: 600, height: 400 };
  o = await launch({ prefs: { windowPositions: [far, { x: 0, y: 0, width: 10, height: 10 }, 'x'] } });
  const { page } = o;
  await openByRightClick(page);
  await expect(positions(page)).toHaveCount(1);
  await expect(positions(page).locator('.zoom-item')).toBeDisabled();
  await expect(positions(page).locator('.zoom-remove')).toBeEnabled();
});

test('held, the menu opens and the item under the pointer is chosen on release, not the removal', async () => {
  o = await launch();
  const { app, page } = o;
  const b = await setBounds(app, await somewhere(app, 2));
  const button = page.locator('#zoom-btn');
  const box = await button.boundingBox();

  // Held then released on the button: the menu stays open, no zoom.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(menu(page)).toBeVisible();
  await page.mouse.up();
  await expect(menu(page)).toBeVisible();
  expect(await maximized(app)).toBe(false);
  await page.keyboard.press('Escape');

  // Held, released on "Save current position".
  await page.mouse.down();
  await expect(menu(page)).toBeVisible();
  const save = await page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' }).boundingBox();
  await page.mouse.move(save.x + save.width / 2, save.y + save.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(menu(page)).toBeHidden();
  await expect.poll(() => o.savedPrefs().windowPositions).toEqual([b]);

  // Held, released on a position's removal: nothing.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(menu(page)).toBeVisible();
  const remove = await positions(page).first().locator('.zoom-remove').boundingBox();
  await page.mouse.move(remove.x + remove.width / 2, remove.y + remove.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(menu(page)).toBeVisible();
  await expect(positions(page)).toHaveCount(1);
  expect(o.savedPrefs().windowPositions).toEqual([b]);
});

test('the keyboard opens the menu, moves in it and closes it', async () => {
  o = await launch({ prefs: { windowPositions: [{ x: 100000, y: 0, width: 600, height: 400 }] } });
  const { page } = o;
  await page.locator('#zoom-btn').focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('#zoom-btn')).toHaveAttribute('aria-expanded', 'true');
  // Only the enabled buttons: the zoom, the removal of the position
  // (disabled itself), saving.
  await expect(items(page).first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(positions(page).locator('.zoom-remove')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items(page).first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#zoom-menu .zoom-item', { hasText: 'Save current position' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(page.locator('#zoom-btn')).toBeFocused();
  await expect(page.locator('#zoom-btn')).toHaveAttribute('aria-expanded', 'false');
});

test('menus and panels: one at a time, closed by a click elsewhere, on the bars, a move of the window', async () => {
  const a = site(server.url('/A'), 'A');
  o = await launch({ prefs: { lists: [list(null, [a], { activeTab: a.id })] } });
  const { app, page } = o;
  await o.inSite(a.url, (d) => d.title);
  const navMenu = page.locator('#nav-menu');

  // The zoom menu closes the "..." menu, and the other way round (with the
  // keyboard: the zoom menu covers the "..." button).
  await page.locator('#nav-more').click();
  await expect(navMenu).toBeVisible();
  await openByRightClick(page);
  await expect(navMenu).toBeHidden();
  await page.locator('#nav-more').focus();
  await page.keyboard.press('Enter');
  await expect(navMenu).toBeVisible();
  await expect(menu(page)).toBeHidden();
  await openByRightClick(page);
  await expect(navMenu).toBeHidden();

  // While one is open the bars are not drag regions: a click there closes it.
  await expect(page.locator('body')).toHaveClass(/popup-open/);
  const bar = await page.locator('#bar').boundingBox();
  await page.mouse.click(bar.x + bar.width / 2, bar.y + 3);
  await expect(menu(page)).toBeHidden();
  await expect(page.locator('body')).not.toHaveClass(/popup-open/);

  // Esc closes the "..." menu too, the focus back to its button.
  await page.locator('#nav-more').click();
  await page.keyboard.press('Escape');
  await expect(navMenu).toBeHidden();
  await expect(page.locator('#nav-more')).toBeFocused();

  // The window moved: closed.
  await page.locator('#nav-more').click();
  await setBounds(app, await somewhere(app, 3));
  await expect(navMenu).toBeHidden();

  // A tab change: closed.
  await openByRightClick(page);
  await page.locator('#settings-btn').click();
  await expect(menu(page)).toBeHidden();
});

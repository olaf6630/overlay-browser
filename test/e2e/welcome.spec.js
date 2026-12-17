// The welcome panel (see 'welcome panel' in main.js and index.js, and
// welcome.js): shown at startup after an install or an update, and from About.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch } = require('./helpers');
const { FEATURES } = require('../../welcome');

// The introduction: what the app is, then a step per feature.
const INTRO = ['welcome', ...FEATURES.map((f) => f.id)];
// What is new for who updates from 1.0: the features of 1.1.
const NEW_IN_1_1 = FEATURES.filter((f) => f.since === '1.1.0').map((f) => f.id);

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const panel = (page) => page.locator('#welcome');
const step = (page, id) => page.locator(`#welcome .welcome-step[data-step="${id}"]`);
const next = (page) => page.locator('#welcome-next');
const back = (page) => page.locator('#welcome-back');
const visible = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
const appVersion = (app) => app.evaluate(({ app: a }) => a.getVersion());
const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
// A blur as when another window takes the foreground.
const blur = (app) => app.evaluate(({ BrowserWindow }) => {
  const [win] = BrowserWindow.getAllWindows();
  global.overlayTest.platform.ownsForeground = () => false;
  win.isFocused = () => false;
  win.emit('blur');
});

test('new install: the overlay shows with the introduction, in steps', async () => {
  o = await launch({ install: true, welcome: true, show: false });
  const { page, app } = o;
  await expect.poll(() => visible(app)).toBe(true);
  await expect(panel(page)).toBeVisible();
  // First step: what the app is and how to show it.
  await expect(step(page, 'welcome')).toBeVisible();
  await expect(step(page, 'updated')).toBeHidden();
  await expect(step(page, 'lists')).toBeHidden();
  await expect(step(page, 'notes')).toBeHidden();
  await expect(page.locator('#welcome-new')).toBeHidden();
  // The shortcut in its sentence, or that it could not be registered (the
  // real app, if open, has it).
  await expect(page.locator('#welcome-shortcut')).not.toBeEmpty();
  await expect(page.locator('#welcome-tray')).not.toBeEmpty();
  await expect(page.locator('#welcome-progress')).toHaveText(new RegExp(`1\\D+${INTRO.length}`));
  await expect(back(page)).toBeHidden();
  await expect(next(page)).toBeFocused();
  // Next and Back move between the steps.
  const nextLabel = await next(page).textContent();
  await next(page).click();
  await expect(step(page, 'welcome')).toBeHidden();
  await expect(step(page, 'lists')).toBeVisible();
  await expect(page.locator('#welcome-progress')).toHaveText(new RegExp(`2\\D+${INTRO.length}`));
  await back(page).click();
  await expect(step(page, 'welcome')).toBeVisible();
  await expect(back(page)).toBeHidden();
  // Every feature, each with its picture, not marked as new.
  for (const id of INTRO.slice(1)) {
    await next(page).click();
    await expect(step(page, id)).toBeVisible();
    await expect.poll(() => step(page, id).locator('.welcome-picture').evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('#welcome-new')).toBeHidden();
  }
  await expect(next(page)).not.toHaveText(nextLabel);   // the last one closes
  // Not closed by moving between the steps...
  expect(await o.test('welcome')).not.toBeNull();
  // ...but with the button of the last one: the running version is saved.
  await next(page).click();
  await expect(panel(page)).toBeHidden();
  await expect.poll(() => o.savedPrefs().lastVersion).toBe(await appVersion(app));
  expect(o.savedPrefs().introPending).toBe(false);
  expect(await o.test('welcome')).toBeNull();
});

test('update: the new features and the highlights of the versions in between', async () => {
  // Preferences of 1.0, without lastVersion.
  o = await launch({ welcome: true, show: false });
  const { page, app } = o;
  await expect.poll(() => visible(app)).toBe(true);
  await expect(step(page, 'welcome')).toBeHidden();
  // Esc and a click outside do not close it.
  await page.keyboard.press('Escape');
  await page.locator('#welcome').click({ position: { x: 5, y: 5 } });
  await expect(panel(page)).toBeVisible();
  // First the general step, with the version...
  const total = NEW_IN_1_1.length + 2;
  await expect(step(page, 'updated')).toBeVisible();
  const version = (await appVersion(app)).replace(/-.*/, '').replace(/\.0$/, '');
  await expect(page.locator('#welcome-updated')).toContainText(version);
  await expect(page.locator('#welcome-new')).toBeHidden();
  await expect(page.locator('#welcome-progress')).toHaveText(new RegExp(`1\\D+${total}`));
  await next(page).click();
  // ...then the features of 1.1, marked as new, not those of 1.0...
  for (const [i, id] of NEW_IN_1_1.entries()) {
    await expect(step(page, id)).toBeVisible();
    await expect(page.locator('#welcome-new')).toHaveText('New in version 1.1');
    await expect(page.locator('#welcome-progress')).toHaveText(new RegExp(`${i + 2}\\D+${total}`));
    await next(page).click();
  }
  // ...then the other highlights.
  await expect(page.locator('#welcome-notes h2').first()).toHaveText('Also new in version 1.1');
  expect(await page.locator('#welcome-notes li').count()).toBeGreaterThan(0);
  await expect(page.locator('#welcome-new')).toBeHidden();
  await expect(next(page)).toHaveText('Continue');
  expect(o.savedPrefs().lastVersion ?? null).toBeNull();
  await next(page).click();
  await expect(panel(page)).toBeHidden();
  await expect.poll(() => o.savedPrefs().lastVersion).toBe(await appVersion(app));
  expect(logText()).toContain('welcome: shown (update)');
  expect(logText()).toContain('welcome: closed');
});

test('update without highlights, or to an older version: nothing shown', async () => {
  // A prerelease of the same version: its highlights were already shown.
  o = await launch({ welcome: true, show: false, prefs: { lastVersion: '1.1.0-alpha.1' } });
  const version = await appVersion(o.app);
  // The running version is saved at startup.
  await expect.poll(() => o.savedPrefs().lastVersion).toBe(version);
  expect(await visible(o.app)).toBe(false);
  await expect(panel(o.page)).toBeHidden();
  await o.close();
  // Downgrade: the newer version is kept.
  o = await launch({ welcome: true, show: false, prefs: { lastVersion: '99.0.0' } });
  await o.page.waitForLoadState('load');
  await o.show();
  await expect(panel(o.page)).toBeHidden();
  expect(o.savedPrefs().lastVersion).toBe('99.0.0');
});

test('while the panel is open the overlay does not hide on blur', async () => {
  o = await launch({ welcome: true, show: false, prefs: { settings: { hideOnBlur: true } } });
  const { page, app } = o;
  await expect.poll(() => visible(app)).toBe(true);
  await blur(app);
  expect(await visible(app)).toBe(true);
  for (let i = 0; i < NEW_IN_1_1.length + 2; i++) await next(page).click();   // to the end
  await expect.poll(() => o.test('welcome')).toBeNull();
  await blur(app);
  await expect.poll(() => visible(app)).toBe(false);
});

test('hidden without closing the panel, it is shown again', async () => {
  o = await launch({ install: true, welcome: true, show: false });
  await expect.poll(() => visible(o.app)).toBe(true);
  await next(o.page).click();
  await o.hide();
  await o.show();
  // On the same step.
  await expect(panel(o.page)).toBeVisible();
  await expect(step(o.page, 'lists')).toBeVisible();
  // And at the next start: the introduction again, from its first step,
  // although the preferences now exist.
  expect(o.savedPrefs().introPending).toBe(true);
  const { dir } = o;
  await o.close({ keepDir: true });
  o = await launch({ dir, welcome: true, show: false });
  await expect.poll(() => visible(o.app)).toBe(true);
  await expect(panel(o.page)).toBeVisible();
  await expect(step(o.page, 'welcome')).toBeVisible();
});

test('the introduction from About', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#about-btn').click();
  await page.locator('#about-more').click();
  await expect(page.locator('#about-dialog')).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await expect(step(page, 'welcome')).toBeVisible();
  for (const id of INTRO.slice(1)) {
    await next(page).click();
    await expect(step(page, id)).toBeVisible();
  }
  await expect(next(page)).toHaveText('Close');
  // Closed as the other dialogs, without touching the preferences.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await page.locator('#about-btn').click();
  await page.locator('#about-more').click();
  await expect(step(page, 'welcome')).toBeVisible();   // from the start again
  for (let i = 0; i < INTRO.length; i++) await next(page).click();
  await expect(panel(page)).toBeHidden();
  expect(o.savedPrefs().lastVersion ?? null).toBeNull();
});

test('the picture of the lists is in the language of the app', async () => {
  o = await launch({ prefs: { settings: { language: 'it' } } });
  const { page } = o;
  await page.locator('#about-btn').click();
  await page.locator('#about-more').click();
  await next(page).click();
  const picture = step(page, 'lists').locator('.welcome-picture');
  await expect(picture).toHaveAttribute('src', 'assets/welcome/lists-it.png');
  await expect.poll(() => picture.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  // Changed with the language.
  await page.keyboard.press('Escape');
  await page.locator('#settings-btn').click();
  await page.locator('#opt-language').selectOption('de');
  await expect(picture).toHaveAttribute('src', 'assets/welcome/lists-de.png');
});

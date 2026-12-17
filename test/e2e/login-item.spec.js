// Start at login (see 'start at login' in main.js and index.js): asked in
// the welcome panel after an install or an update from 1.0, and in the
// Settings. The system's side is the test's login item (testLoginItem in
// main.js, OVERLAY_TEST_LOGIN_ITEM).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch } = require('./helpers');
const { FEATURES } = require('../../welcome');

// Steps of the panel before start at login: after an install the
// introduction, after an update from 1.0 the general step, the features of
// 1.1 and their other highlights.
const INSTALL_BEFORE = 1 + FEATURES.length;
const UPDATE_BEFORE = 2 + FEATURES.filter((f) => f.since === '1.1.0').length;

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const panel = (page) => page.locator('#welcome');
const step = (page) => page.locator('#welcome .welcome-step[data-step="startAtLogin"]');
const next = (page) => page.locator('#welcome-next');
const visible = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
const enabled = async () => (await o.test('loginItem')).enabled;
const settingBox = (page) => page.locator('#login-item-setting');

async function toStep(page, before) {
  for (let i = 0; i < before; i++) await next(page).click();
  await expect(step(page)).toBeVisible();
}

test('new install: the last step asks, applied at once on click', async () => {
  o = await launch({ install: true, welcome: true, show: false, loginItem: 'off' });
  const { page, app } = o;
  await expect.poll(() => visible(app)).toBe(true);
  await expect(page.locator('#welcome-progress')).toHaveText(new RegExp(`1\\D+${INSTALL_BEFORE + 1}`));
  const nextLabel = await next(page).textContent();
  await toStep(page, INSTALL_BEFORE);
  const check = step(page).locator('.login-item-check');
  // Off by default, as the system says.
  await expect(check).not.toBeChecked();
  await expect(step(page).locator('.login-item-system')).toBeHidden();
  await expect(next(page)).not.toHaveText(nextLabel);   // the last step (in the system's language)
  // Applied on click, not when the panel closes.
  await check.check();
  await expect.poll(enabled).toBe(true);
  expect(await o.test('welcome')).not.toBeNull();
  await check.uncheck();
  await expect.poll(enabled).toBe(false);
  await check.check();
  await expect.poll(enabled).toBe(true);
  await next(page).click();
  await expect(panel(page)).toBeHidden();
  expect(await enabled()).toBe(true);
  // Not in prefs.json.
  expect(JSON.stringify(o.savedPrefs())).not.toMatch(/login/i);
});

test('the panel shows the real state, read from the system', async () => {
  o = await launch({ install: true, welcome: true, show: false, loginItem: 'on' });
  await expect.poll(() => visible(o.app)).toBe(true);
  await o.test('setLoginItem', false);   // changed in the system meanwhile
  await toStep(o.page, INSTALL_BEFORE);
  await expect(step(o.page).locator('.login-item-check')).not.toBeChecked();
  await o.close();
  o = await launch({ install: true, welcome: true, show: false, loginItem: 'on' });
  await expect.poll(() => visible(o.app)).toBe(true);
  await toStep(o.page, INSTALL_BEFORE);
  await expect(step(o.page).locator('.login-item-check')).toBeChecked();
});

test('update from 1.0: asked after what is new', async () => {
  o = await launch({ welcome: true, show: false, loginItem: 'off' });   // no lastVersion: 1.0
  const { page, app } = o;
  await expect.poll(() => visible(app)).toBe(true);
  await toStep(page, UPDATE_BEFORE);
  await expect(next(page)).toHaveText('Continue');
  await step(page).locator('.login-item-check').check();
  await expect.poll(enabled).toBe(true);
});

test('update from 1.1, or where not offered: not asked', async () => {
  // From 1.1: nothing new to show (the running version is a 1.1).
  o = await launch({ welcome: true, show: false, loginItem: 'off', prefs: { lastVersion: '1.1.0' } });
  await o.page.waitForLoadState('load');
  expect(await o.test('welcome')).toBeNull();
  await o.close();
  // Not offered: the install ends with the introduction, the update from
  // 1.0 with the highlights.
  o = await launch({ install: true, welcome: true, show: false });
  expect((await o.test('welcome')).steps.map((s) => s.id)).not.toContain('startAtLogin');
  await o.close();
  o = await launch({ welcome: true, show: false });
  expect((await o.test('welcome')).steps.map((s) => s.id)).not.toContain('startAtLogin');
  expect(logText()).toContain('login item: unsupported');
});

test('Settings: the same option, read again when shown', async () => {
  o = await launch({ loginItem: 'off' });
  const { page } = o;
  await page.locator('#settings-btn').click();
  const check = settingBox(page).locator('.login-item-check');
  await expect(settingBox(page)).toBeVisible();
  await expect(check).not.toBeChecked();
  await check.check();
  await expect.poll(enabled).toBe(true);
  await check.uncheck();
  await expect.poll(enabled).toBe(false);
  // In the log: the state at startup and each change.
  expect(logText()).toMatch(/login item: disabled[\s\S]*login item: enabled[\s\S]*login item: disabled/);
  // Turned on from the system's settings: shown when the page is opened again...
  await o.test('setLoginItem', true);
  await page.locator('#home-btn').click();
  await page.locator('#settings-btn').click();
  await expect(check).toBeChecked();
  // ...or when the overlay is shown again on it.
  await o.test('setLoginItem', false);
  await o.hide();
  await o.show();
  await expect(check).not.toBeChecked();
});

test('Settings: hidden where not offered', async () => {
  o = await launch();
  await o.page.locator('#settings-btn').click();
  await expect(o.page.locator('#opt-hide-on-blur')).toBeVisible();
  await expect(settingBox(o.page)).toBeHidden();
});

test('run from the sources: disabled in the Settings, with the reason; not in the panel', async () => {
  o = await launch({ welcome: true, show: false, loginItem: 'development' });   // update from 1.0
  await expect.poll(() => visible(o.app)).toBe(true);
  expect((await o.test('welcome')).steps.map((s) => s.id)).not.toContain('startAtLogin');
  const { page } = o;
  for (let i = 0; i < UPDATE_BEFORE; i++) await next(page).click();
  await page.locator('#settings-btn').click();
  const check = settingBox(page).locator('.login-item-check');
  await expect(settingBox(page)).toBeVisible();
  await expect(check).toBeDisabled();
  await expect(check).not.toBeChecked();
  await expect(settingBox(page).locator('.login-item-switch')).toHaveAttribute('title', /npm start/);
  expect(logText()).toContain('login item: unsupported (development)');
});

test('only the system settings (Microsoft Store): a text and a button instead of the checkbox', async () => {
  o = await launch({ install: true, welcome: true, show: false, loginItem: 'manual' });
  const { page, app } = o;
  await expect.poll(() => visible(app)).toBe(true);
  await toStep(page, INSTALL_BEFORE);
  await expect(step(page).locator('.login-item-switch')).toBeHidden();
  await expect(step(page).locator('.login-item-note')).not.toBeEmpty();
  await expect(step(page).locator('.login-item-open')).not.toBeEmpty();
  await step(page).locator('.login-item-open').click();
  await expect.poll(async () => (await o.test('loginItem')).settingsOpened).toBe(1);
  // Hidden: always on top, it would cover the system's settings.
  await expect.poll(() => visible(app)).toBe(false);
  await o.show();
  await next(page).click();
  await page.locator('#settings-btn').click();
  await expect(settingBox(page).locator('.login-item-switch')).toBeHidden();
  await expect(settingBox(page).locator('.login-item-open')).toBeVisible();
});

test('Microsoft Store: the startup task, a checkbox until the user turns it off in Windows Settings', async () => {
  o = await launch({ loginItem: 'store' });
  const { page } = o;
  await page.locator('#settings-btn').click();
  const box = settingBox(page);
  const check = box.locator('.login-item-check');
  await expect(check).not.toBeChecked();
  await expect(box.locator('.login-item-open')).toBeHidden();
  await check.check();
  await expect.poll(enabled).toBe(true);
  await expect(check).toBeChecked();
  await check.uncheck();
  await expect.poll(enabled).toBe(false);
  // Turned off by the user in Windows Settings (DisabledByUser): only there
  // can it be turned on again.
  await o.test('setLoginItem', true);
  await o.test('setLoginItem', false);
  await o.hide();
  await o.show();
  await expect(box.locator('.login-item-switch')).toBeHidden();
  await expect(box.locator('.login-item-open')).toBeVisible();
  // Turned on there: the checkbox again.
  await o.test('setLoginItem', true);
  await o.hide();
  await o.show();
  await expect(check).toBeChecked();
});

test('a state that cannot be read: the link to the system settings', async () => {
  o = await launch({ loginItem: 'unreadable' });
  await o.page.locator('#settings-btn').click();
  const box = settingBox(o.page);
  await expect(box.locator('.login-item-switch')).toBeHidden();
  await expect(box.locator('.login-item-open')).toBeVisible();
  expect(logText()).toContain('login item: ERROR reading the state: HRESULT 0x80070490');
});

test('approval asked by the system (macOS): said below the checkbox, with a link', async () => {
  o = await launch({ loginItem: 'approval' });
  const { page } = o;
  await page.locator('#settings-btn').click();
  const box = settingBox(page);
  await expect(box.locator('.login-item-system')).toBeHidden();
  await box.locator('.login-item-check').check();
  await expect(box.locator('.login-item-system')).toBeVisible();
  await expect(box.locator('.login-item-check')).toBeChecked();
  await box.locator('.login-item-open').click();
  await expect.poll(async () => (await o.test('loginItem')).settingsOpened).toBe(1);
  await expect.poll(() => visible(o.app)).toBe(false);
  await o.show();
  expect(logText()).toContain('login item: enabled, requires approval');
  await box.locator('.login-item-check').uncheck();
  await expect(box.locator('.login-item-system')).toBeHidden();
});

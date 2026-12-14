// Permissions of the site pages (see 'permissions' in main.js): denied
// except fullscreen and writing to the clipboard; links to other
// applications confirmed by the user, never for network shares. The
// confirmation dialog is replaced from the main process.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

// Opens the site's only tab and waits for its page.
async function openSite(url) {
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  await o.page.locator('#tabs .tab').first().click();
  await expect(o.page.locator('#nav-url')).toHaveValue(url);
  await o.inSite(url, () => true);
}

// The confirmation of the links to other applications, recorded in
// global.testConfirms and answered with `response` (0 Open, 1 Cancel).
const recordConfirms = (app, response) => app.evaluate(({ dialog }, r) => {
  global.testConfirms = [];
  dialog.showMessageBox = async (_parent, options) => { global.testConfirms.push(options); return { response: r }; };
}, response);
const confirms = (app) => app.evaluate(() => global.testConfirms);

// Navigates the site's page to `link` as a click of the user would.
const followLink = (app, urlPrefix, link) => app.evaluate(({ webContents }, { prefix, link }) => {
  const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().startsWith(prefix));
  return wc.executeJavaScript(`location.href = ${JSON.stringify(link)}`, true);
}, { prefix: urlPrefix, link });

const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');

test('a site gets no notifications, location, camera or microphone', async () => {
  const url = server.url('/Start');
  await openSite(url);
  const result = await o.inSite(url, async () => ({
    notification: await Notification.requestPermission(),
    geolocation: (await navigator.permissions.query({ name: 'geolocation' })).state,
    camera: (await navigator.permissions.query({ name: 'camera' })).state,
    position: await new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve('granted'), (e) => resolve(e.code))),
    media: await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'granted', (e) => e.name),
  }));
  expect(result).toEqual({ notification: 'denied', geolocation: 'denied', camera: 'denied', position: 1, media: 'NotAllowedError' });
  await expect.poll(logText).toContain('permission: geolocation denied');
  await expect.poll(logText).toContain('permission: media denied');
});

test('a link to another application asks the user first, showing the site', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await recordConfirms(o.app, 1);
  await followLink(o.app, url, 'overlaytest://run/1');
  await expect.poll(() => confirms(o.app).then((c) => c.length)).toBe(1);
  const [options] = await confirms(o.app);
  expect(options.message).toBe('“127.0.0.1:' + new URL(url).port + '” wants to open a “overlaytest:” address with another application');
  expect(options.buttons).toEqual(['Open', 'Cancel']);
  expect(options.cancelId).toBe(1);
  expect(options.defaultId).toBe(1);
  await expect.poll(logText).toContain('external link: cancelled');
  // The log does not name the site nor the link.
  expect(logText()).not.toContain('127.0.0.1');
  expect(logText()).not.toContain('overlaytest');
});

test('a link to a network share is denied without asking', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await recordConfirms(o.app, 0);
  await followLink(o.app, url, 'smb://server/share');
  await expect.poll(logText).toContain('permission: openExternal denied');
  expect(await confirms(o.app)).toEqual([]);
});

test('with the overlay hidden a link to another application is denied without asking', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await recordConfirms(o.app, 0);
  await o.hide();
  await followLink(o.app, url, 'overlaytest://run/1');
  await expect.poll(logText).toContain('external link: denied');
  expect(await confirms(o.app)).toEqual([]);
});

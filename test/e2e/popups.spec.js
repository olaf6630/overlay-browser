// Popups opened by the sites (window.open with window features, see 'site
// popups' in main.js): child windows of the overlay, their title the origin
// of their page (never the page's own title), at most 5 open at a time,
// also when opened by another popup.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

async function openSite(url) {
  o = await launch({ prefs: { lists: [list(null, [site(url, 'Start')])] } });
  await o.page.locator('#tabs .tab').first().click();
  await expect(o.page.locator('#nav-url')).toHaveValue(url);
  await o.inSite(url, () => true);
}

// The windows other than the overlay, with their parent and title (one
// being closed may still be listed, destroyed, on Windows).
const windows = () => o.app.evaluate(({ BrowserWindow }) => {
  const all = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && !w.webContents.isDestroyed());
  const main = all.find((w) => w.webContents.getURL().startsWith('app:'));
  return all.filter((w) => w !== main).map((w) => ({
    childOfOverlay: w.getParentWindow() === main,
    onTop: w.isAlwaysOnTop(),
    title: w.getTitle(),
    url: w.webContents.getURL(),
  }));
});

const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');

test('a popup shows the origin of its page as title, not the page title', async () => {
  const url = server.url('/Start');
  await openSite(url);
  const host = new URL(url).host;
  // The page's title imitates another site's address.
  await o.inSite(url, () => { window.open('/accounts.google.com', 'login', 'width=400,height=300'); });
  await expect.poll(async () => (await windows())[0]?.url).toContain('/accounts.google.com');
  await expect.poll(async () => (await windows())[0].title).toBe(`${host} — Not secure`);
  // It follows the navigations of the popup.
  await o.app.evaluate(({ BrowserWindow }) => {
    const popup = BrowserWindow.getAllWindows().find((w) => w.getParentWindow());
    return popup.webContents.loadURL('data:text/html,<title>accounts.google.com</title>');
  });
  await expect.poll(async () => (await windows())[0].title).toBe('data:');
});

test('at most 5 popups are open at a time', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await o.inSite(url, () => {
    for (let i = 1; i <= 6; i++) window.open(`/Popup${i}`, `p${i}`, 'width=300,height=200');
  });
  await expect.poll(logText).toContain('popup denied: too many open');
  expect(await windows()).toHaveLength(5);
  // A popup that closes leaves its place to a new one.
  await o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getParentWindow()).close());
  await expect.poll(async () => (await windows()).length).toBe(4);
  await o.inSite(url, () => { window.open('/Again', 'again', 'width=300,height=200'); });
  await expect.poll(async () => (await windows()).some((w) => w.url.endsWith('/Again'))).toBe(true);
  expect(await windows()).toHaveLength(5);
});

test('a popup opened by a popup is a popup of the overlay too', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await o.inSite(url, () => { window.open('/First', 'first', 'width=400,height=300'); });
  await expect.poll(async () => (await windows()).length).toBe(1);
  await o.app.evaluate(({ BrowserWindow }) => {
    const popup = BrowserWindow.getAllWindows().find((w) => w.getParentWindow());
    return popup.webContents.executeJavaScript("window.open('/Second', 'second', 'width=300,height=200'), true", true);
  });
  await expect.poll(async () => (await windows()).some((w) => w.url.endsWith('/Second'))).toBe(true);
  const second = (await windows()).find((w) => w.url.endsWith('/Second'));
  expect(second).toMatchObject({ childOfOverlay: true, onTop: true, title: `${new URL(url).host} — Not secure` });
});

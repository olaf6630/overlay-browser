// Downloads of the site pages (see 'downloads' in main.js): saved only
// after a confirmation of the app showing the site and the file, then
// where the user chooses. Both dialogs are replaced from the main process.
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

// The confirmation answered with `response` (0 Save, 1 Cancel), the save
// dialog with `savePath`; both recorded in global.testDialogs.
const answerDialogs = (response, savePath) => o.app.evaluate(({ dialog }, { response, savePath }) => {
  global.testDialogs = [];
  dialog.showMessageBox = async (_parent, options) => { global.testDialogs.push({ kind: 'confirm', ...options }); return { response }; };
  dialog.showSaveDialog = async (_parent, options) => {
    global.testDialogs.push({ kind: 'save', ...options });
    return { canceled: false, filePath: savePath };
  };
}, { response, savePath });
const dialogs = () => o.app.evaluate(() => global.testDialogs);

// The site's page asks for a file, as a click on a download link.
const download = (url, file) => o.app.evaluate(({ webContents }, { url, file }) => {
  const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().startsWith(url));
  return wc.executeJavaScript(`location.href = '/file?download=${file}'; true`, true);
}, { url, file });

const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
const parts = () => { try { return fs.readdirSync(path.join(o.dir, 'download-parts')); } catch { return []; } };

test('a download is saved where the user chooses, after a confirmation showing the site and the file', async () => {
  const url = server.url('/Start');
  await openSite(url);
  const target = path.join(o.dir, 'saved-map.zip');
  await answerDialogs(0, target);
  await download(url, 'map.zip');
  await expect.poll(logText).toContain('download: saved');
  expect(fs.readFileSync(target, 'utf8')).toBe('content of map.zip');
  const [confirm, save] = await dialogs();
  expect(confirm).toMatchObject({ kind: 'confirm', type: 'question', message: `“${new URL(url).host}” wants to download “map.zip”` });
  expect(save.kind).toBe('save');
  expect(path.basename(save.defaultPath)).toBe('map.zip');
  expect(parts()).toEqual([]);
  expect(logText()).not.toContain('map.zip');
});

test('a cancelled download leaves no file', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await answerDialogs(1, path.join(o.dir, 'never.zip'));
  await download(url, 'map.zip');
  await expect.poll(logText).toContain('download: cancelled');
  expect((await dialogs()).map((d) => d.kind)).toEqual(['confirm']);
  await expect.poll(parts).toEqual([]);
  expect(fs.existsSync(path.join(o.dir, 'never.zip'))).toBe(false);
});

test('a program or script is confirmed with a warning', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await answerDialogs(1, null);
  await download(url, 'setup.exe');
  await expect.poll(async () => (await dialogs()).length).toBe(1);
  const [confirm] = await dialogs();
  expect(confirm.type).toBe('warning');
  expect(confirm.detail).toContain('can start an application');
});

test('with the overlay hidden a download is denied without asking', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await answerDialogs(0, path.join(o.dir, 'never.zip'));
  await o.hide();
  await download(url, 'map.zip');
  await expect.poll(logText).toContain('download: denied (overlay hidden or confirmation already open)');
  expect(await dialogs()).toEqual([]);
  await expect.poll(parts).toEqual([]);
});

test('while a confirmation is open another download is denied', async () => {
  const url = server.url('/Start');
  await openSite(url);
  // The confirmation stays open until the test answers it.
  await o.app.evaluate(({ dialog }) => {
    global.testDialogs = [];
    dialog.showMessageBox = (_parent, options) => {
      global.testDialogs.push({ kind: 'confirm', ...options });
      return new Promise((resolve) => { global.answerConfirm = () => resolve({ response: 1 }); });
    };
  });
  await download(url, 'first.zip');
  await expect.poll(async () => (await dialogs()).length).toBe(1);
  await download(url, 'second.zip');
  await expect.poll(logText).toContain('download: denied (overlay hidden or confirmation already open)');
  expect(await dialogs()).toHaveLength(1);
  await o.app.evaluate(() => global.answerConfirm());
  await expect.poll(logText).toContain('download: cancelled');
  await expect.poll(parts).toEqual([]);
});

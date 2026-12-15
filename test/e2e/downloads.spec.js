// Downloads of the site pages (see 'downloads' in main.js): through the
// system's save dialog (replaced from the main process) or saved in the
// download folder without asking, as settings.downloadConfirm says. In
// test mode the system's Downloads folder is `downloads` in the test's
// folder. The tests ask for every file unless they say otherwise.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

async function openSite(url, { settings, match = null, foregroundApp = null } = {}) {
  o = await launch({ prefs: { lists: [list(match, [site(url, 'Start')])], settings: { downloadConfirm: 'all', ...settings } }, foregroundApp });
  await o.page.locator('#tabs .tab').first().click();
  await expect(o.page.locator('#nav-url')).toHaveValue(url);
  await o.inSite(url, () => true);
}

// The save dialog answered with `savePath` (null: cancelled), recorded in
// global.testDialogs.
const answerDialogs = (savePath) => o.app.evaluate(({ dialog }, savePath) => {
  global.testDialogs = [];
  dialog.showSaveDialog = async (_parent, options) => {
    global.testDialogs.push(options);
    return savePath ? { canceled: false, filePath: savePath } : { canceled: true };
  };
}, savePath);
const dialogs = () => o.app.evaluate(() => global.testDialogs);

// The site's page asks for a file, as a click on a download link.
const download = (url, file, query = '') => o.app.evaluate(({ webContents }, { url, file, query }) => {
  const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().startsWith(url));
  return wc.executeJavaScript(`location.href = '/file?download=${file}${query}'; true`, true);
}, { url, file, query });

const logText = () => fs.readFileSync(path.join(o.dir, 'overlay.log'), 'utf8');
const parts = () => { try { return fs.readdirSync(path.join(o.dir, 'download-parts')); } catch { return []; } };
const downloadsDir = () => path.join(o.dir, 'downloads');

test('a download is saved where the user chooses in the save dialog, whose title names the site', async () => {
  const url = server.url('/Start');
  await openSite(url);
  const target = path.join(o.dir, 'saved-map.zip');
  await answerDialogs(target);
  await download(url, 'map.zip');
  await expect.poll(logText).toContain('download: saved');
  expect(fs.readFileSync(target, 'utf8')).toBe('content of map.zip');
  const [save] = await dialogs();
  expect(save.title).toBe(`Save the file from “${new URL(url).host}”`);
  expect(save.defaultPath).toBe(path.join(downloadsDir(), 'map.zip'));
  expect(parts()).toEqual([]);
  expect(logText()).not.toContain('map.zip');
});

test('a download cancelled in the save dialog leaves no file', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await answerDialogs(null);
  await download(url, 'map.zip');
  await expect.poll(logText).toContain('download: cancelled in the save dialog');
  await expect.poll(parts).toEqual([]);
  expect(fs.existsSync(downloadsDir()) && fs.readdirSync(downloadsDir()).length).toBeFalsy();
});

test('by default only programs and scripts ask where to save; the others go to the download folder', async () => {
  const url = server.url('/Start');
  await openSite(url, { settings: { downloadConfirm: 'runnable' } });
  await answerDialogs(null);
  await download(url, 'map.zip');
  await expect.poll(() => fs.existsSync(path.join(downloadsDir(), 'map.zip'))).toBe(true);
  expect(fs.readFileSync(path.join(downloadsDir(), 'map.zip'), 'utf8')).toBe('content of map.zip');
  expect(await dialogs()).toEqual([]);
  expect(logText()).toContain('download: saved without asking');
  await download(url, 'setup.exe');
  await expect.poll(async () => (await dialogs()).length).toBe(1);
  expect(fs.existsSync(path.join(downloadsDir(), 'setup.exe'))).toBe(false);
});

test('never asking, a taken name gets a number and the existing file stays', async () => {
  const url = server.url('/Start');
  await openSite(url, { settings: { downloadConfirm: 'none' } });
  fs.mkdirSync(downloadsDir(), { recursive: true });
  fs.writeFileSync(path.join(downloadsDir(), 'setup.exe'), 'mine');
  await answerDialogs(null);
  await download(url, 'setup.exe');
  await expect.poll(() => fs.existsSync(path.join(downloadsDir(), 'setup (1).exe'))).toBe(true);
  expect(fs.readFileSync(path.join(downloadsDir(), 'setup.exe'), 'utf8')).toBe('mine');
  expect(await dialogs()).toEqual([]);
  await expect(o.page.locator('#downloads-btn')).toBeVisible();
  await o.page.locator('#downloads-btn').click();
  await expect(o.page.locator('#downloads-panel .dl-name')).toHaveText(['setup (1).exe']);
});

test('the Settings choose which downloads ask where to save', async () => {
  o = await launch();
  await o.page.locator('#settings-btn').click();
  await expect(o.page.locator('#opt-download-confirm')).toHaveValue('runnable');
  await o.page.locator('#opt-download-confirm').selectOption('none');
  await expect.poll(() => o.savedPrefs().settings.downloadConfirm).toBe('none');
});

test('with the overlay hidden a download is denied without asking, also when not asked', async () => {
  const url = server.url('/Start');
  await openSite(url, { settings: { downloadConfirm: 'none' } });
  await answerDialogs(path.join(o.dir, 'never.zip'));
  await o.hide();
  await download(url, 'map.zip');
  await expect.poll(logText).toContain('download: denied (overlay hidden)');
  expect(await dialogs()).toEqual([]);
  await expect.poll(parts).toEqual([]);
  expect(fs.existsSync(path.join(downloadsDir(), 'map.zip'))).toBe(false);
});

test('while a save dialog is open another download that asks is denied', async () => {
  const url = server.url('/Start');
  await openSite(url);
  // The dialog stays open until the test answers it.
  await o.app.evaluate(({ dialog }) => {
    global.testDialogs = [];
    dialog.showSaveDialog = (_parent, options) => {
      global.testDialogs.push(options);
      return new Promise((resolve) => { global.answerSave = () => resolve({ canceled: true }); });
    };
  });
  await download(url, 'first.zip');
  await expect.poll(async () => (await dialogs()).length).toBe(1);
  await download(url, 'second.zip');
  await expect.poll(logText).toContain('download: denied (save dialog already open)');
  expect(await dialogs()).toHaveLength(1);
  await o.app.evaluate(() => global.answerSave());
  await expect.poll(logText).toContain('download: cancelled in the save dialog');
  await expect.poll(parts).toEqual([]);
});

// ---------- download manager: button, panel, history page ----------

const DAY = 86400000;
// A download as kept in downloads.json.
const saved = (id, extra = {}) => ({
  id, name: `${id}.zip`, path: path.join(os.tmpdir(), `overlay-no-such-dir-${id}`, `${id}.zip`), size: 2048,
  time: Date.now(), state: 'completed', site: 'example.com', list: null, ...extra,
});
const button = () => o.page.locator('#downloads-btn');
const panelRows = () => o.page.locator('#downloads-panel .dl');
const pageRows = () => o.page.locator('#downloads-page .dl');
// Files recorded by main.js in test mode instead of being shown or opened.
const recorded = (name) => o.app.evaluate((_e, n) => global.overlayTest[n], name);
const visible = () => o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());

// Downloads `file` into the test's folder, confirmed; resolves once saved.
async function downloadFile(url, file) {
  const target = path.join(o.dir, file);
  await answerDialogs(target);
  await download(url, file);
  await expect.poll(() => fs.existsSync(target)).toBe(true);
  return target;
}

test('the downloads button appears with the first download; its panel shows the file and acts on it', async () => {
  const url = server.url('/Start');
  await openSite(url, { match: { exe: 'game' }, foregroundApp: { exe: 'game.exe', name: 'Game' } });
  await expect(button()).toBeHidden();
  const target = await downloadFile(url, 'map.zip');
  await expect(button()).toBeVisible();
  await button().click();
  await expect(panelRows()).toHaveCount(1);
  await expect(panelRows().first().locator('.dl-name')).toHaveText('map.zip');
  await expect(panelRows().first().locator('.dl-meta')).toHaveText(`${'content of map.zip'.length} B · ${new URL(url).host}`);
  // Kept in downloads.json: name, path, size, site (its host only), list.
  await expect.poll(() => o.savedDownloads()?.entries[0]?.list).toEqual({ exe: 'game' });
  const [kept] = o.savedDownloads().entries;
  expect(kept).toMatchObject({ name: 'map.zip', path: target, size: 18, state: 'completed', site: new URL(url).host });
  expect(JSON.stringify(o.savedDownloads())).not.toContain('/file?download');
  expect(logText()).not.toContain('map.zip');
  // Show in folder: the file manager on it, and the overlay hides.
  await panelRows().first().getByRole('button', { name: 'Show in folder' }).click();
  await expect.poll(() => recorded('shownInFolder')).toEqual([target]);
  await expect.poll(visible).toBe(false);
  await o.show({ exe: 'game.exe', name: 'Game' });
  await button().click();
  await panelRows().first().getByRole('button', { name: 'Open file' }).click();
  await expect.poll(() => recorded('openedFiles')).toEqual([target]);
  await expect.poll(visible).toBe(false);
});

test('a program is not opened from the downloads, only shown in its folder', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await downloadFile(url, 'setup.exe');
  await button().click();
  await expect(panelRows().first().getByRole('button', { name: 'Show in folder' })).toBeVisible();
  await expect(panelRows().first().getByRole('button', { name: 'Open file' })).toHaveCount(0);
});

test('a download in progress shows its progress and can be cancelled from the panel', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await answerDialogs(path.join(o.dir, 'big.zip'));
  await download(url, 'big.zip', '&slow=1');
  await expect(button()).toHaveClass(/progressing/);
  await expect(button()).toHaveAttribute('title', 'Downloads in progress: 1');
  await button().click();
  await expect(panelRows().first().locator('.dl-meta')).toContainText(' of 18 B');
  await expect(o.page.locator('#downloads-clear-list')).toBeDisabled();
  await panelRows().first().getByRole('button', { name: 'Cancel' }).click();
  await expect(panelRows().first().locator('.dl-meta')).toContainText('Cancelled');
  await expect(button()).not.toHaveClass(/progressing/);
  await expect.poll(parts).toEqual([]);
  expect(fs.existsSync(path.join(o.dir, 'big.zip'))).toBe(false);
  await expect.poll(() => o.savedDownloads()?.entries[0]?.state).toBe('cancelled');
});

test('after a restart the button stays while the history has downloads; Clear list empties the panel only', async () => {
  o = await launch({ downloads: { version: 1, entries: [saved('old')] } });
  await expect(button()).toBeVisible();
  await button().click();
  await expect(o.page.locator('#downloads-panel .dl-empty')).toHaveText('No downloads in this session.');
  await o.page.locator('#downloads-show-all').click();
  await expect(o.page.locator('#downloads-page')).toBeVisible();
  await expect(pageRows()).toHaveCount(1);
  // Its file is not there.
  await expect(pageRows().first().locator('.dl-meta')).toContainText('File missing');
  await expect(pageRows().first().getByRole('button', { name: 'Show in folder' })).toHaveCount(0);
  await o.page.locator('#downloads-clear-history').click();
  await o.page.locator('#dialog-ok').click();
  await expect(button()).toBeHidden();
  await expect(o.page.locator('#downloads-empty')).toHaveText('No downloads.');
  await expect.poll(() => o.savedDownloads()?.entries).toEqual([]);
});

test('Clear list keeps the history and the button', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await downloadFile(url, 'map.zip');
  await button().click();
  await expect(panelRows()).toHaveCount(1);
  await o.page.locator('#downloads-clear-list').click();
  await expect(panelRows()).toHaveCount(0);
  await expect(button()).toBeVisible();
  expect(o.savedDownloads().entries).toHaveLength(1);
});

test('the history page: Ctrl+J, grouped by day, search, filter by list, remove', async () => {
  const now = Date.now();
  o = await launch({
    prefs: { lists: [list({ exe: 'game' }, [site('https://example.com/', 'Ex')], { name: 'Game' })] },
    downloads: {
      version: 1,
      entries: [
        saved('map', { list: { exe: 'game' }, time: now }),
        saved('guide', { list: null, time: now - DAY }),
        saved('patch', { list: { exe: 'removed' }, time: now - 5 * DAY }),
      ],
    },
  });
  await o.page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+J' : 'Control+J');
  await expect(o.page.locator('#downloads-page')).toBeVisible();
  await expect(o.page.locator('#downloads-groups .dl-day')).toHaveCount(3);
  await expect(o.page.locator('#downloads-groups .dl-day').nth(0)).toHaveText('Today');
  await expect(o.page.locator('#downloads-groups .dl-day').nth(1)).toHaveText('Yesterday');
  await expect(pageRows().first().locator('.dl-meta')).toContainText('example.com · Game');
  await expect(o.page.locator('#downloads-filter option')).toHaveText(['All lists', 'Game', 'General', 'removed']);
  await o.page.locator('#downloads-filter').selectOption({ label: 'General' });
  await expect(pageRows().locator('.dl-name')).toHaveText(['guide.zip']);
  await o.page.locator('#downloads-filter').selectOption({ label: 'All lists' });
  await o.page.locator('#downloads-search').fill('PAT');
  await expect(pageRows().locator('.dl-name')).toHaveText(['patch.zip']);
  await o.page.locator('#downloads-search').fill('nothing');
  await expect(o.page.locator('#downloads-empty')).toHaveText('No downloads found.');
  await o.page.locator('#downloads-search').fill('');
  await pageRows().filter({ hasText: 'guide.zip' }).getByRole('button', { name: 'Remove from history' }).click();
  await expect(pageRows()).toHaveCount(2);
  await expect.poll(() => o.savedDownloads().entries.map((e) => e.id)).toEqual(['map', 'patch']);
  // The page is not a tab: the list does not reopen on it.
  expect(o.savedPrefs().lists[0].activeTab).not.toBe(':downloads');
});

test('Ctrl+J from a site page opens the history page', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await o.test('send', 'downloads:page');   // as main.js sends it for the keys of a site page
  await expect(o.page.locator('#downloads-page')).toBeVisible();
});

test('the Settings show and clear the download history', async () => {
  o = await launch({ downloads: { version: 1, entries: [saved('old')] } });
  await o.page.locator('#settings-btn').click();
  await o.page.locator('#downloads-history-show').click();
  await expect(o.page.locator('#downloads-page')).toBeVisible();
  await o.page.locator('#settings-btn').click();
  await o.page.locator('#downloads-history-clear').click();
  await o.page.locator('#dialog-ok').click();
  await expect(o.page.locator('#downloads-hint')).toHaveText('Download history cleared.');
  await expect(button()).toBeHidden();
});

test('with the history off nothing is saved, and the button goes with Clear list', async () => {
  const url = server.url('/Start');
  await openSite(url, { settings: { keepDownloads: false } });
  await downloadFile(url, 'map.zip');
  await expect(button()).toBeVisible();
  expect(o.savedDownloads()).toBeNull();
  await button().click();
  await o.page.locator('#downloads-clear-list').click();
  await expect(button()).toBeHidden();
  expect(o.savedDownloads()).toBeNull();
});

test('turning the history off deletes it; the downloads of the session stay until restart', async () => {
  const url = server.url('/Start');
  o = await launch({
    prefs: { lists: [list(null, [site(url, 'Start')])], settings: { downloadConfirm: 'all' } },
    downloads: { version: 1, entries: [saved('old')] },
  });
  await o.page.locator('#tabs .tab').first().click();
  await o.inSite(url, () => true);
  await downloadFile(url, 'map.zip');
  await o.page.locator('#settings-btn').click();
  await o.page.locator('#opt-keep-downloads').uncheck();
  await expect.poll(() => o.savedDownloads()).toBeNull();
  await o.page.locator('#downloads-history-show').click();
  await expect(pageRows().locator('.dl-name')).toHaveText(['map.zip']);
  const { dir } = o;
  await o.close({ keepDir: true });
  o = await launch({ dir });
  await expect(button()).toBeHidden();
});

test('Show in folder is an icon, with its text in the tooltip', async () => {
  const url = server.url('/Start');
  await openSite(url);
  await downloadFile(url, 'map.zip');
  await button().click();
  const folder = panelRows().first().getByRole('button', { name: 'Show in folder' });
  await expect(folder).toHaveAttribute('title', 'Show in folder');
  await expect(folder).toHaveText('');
  await expect(folder.locator('svg')).toHaveCount(1);
});

test('the download folder chosen in the Settings is where the save dialog opens; Reset goes back to the system one', async () => {
  const url = server.url('/Start');
  await openSite(url);
  const chosen = path.join(o.dir, 'game-downloads');
  fs.mkdirSync(chosen);
  const systemDir = await o.app.evaluate(({ app }) => app.getPath('downloads'));
  await o.page.locator('#settings-btn').click();
  await expect(o.page.locator('#download-dir')).toHaveText(`${systemDir} (default)`);
  await expect(o.page.locator('#download-dir-reset')).toBeDisabled();
  await o.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async (_win, options) => { global.folderDialog = options; return { canceled: false, filePaths: [dir] }; };
  }, chosen);
  await o.page.locator('#download-dir-change').click();
  await expect(o.page.locator('#download-dir')).toHaveText(chosen);
  expect((await o.app.evaluate(() => global.folderDialog)).properties).toContain('openDirectory');
  await expect.poll(() => o.savedPrefs().settings.downloadDir).toBe(chosen);
  await o.page.locator('#tabs .tab').first().click();
  await downloadFile(url, 'map.zip');
  expect((await dialogs())[0].defaultPath).toBe(path.join(chosen, 'map.zip'));
  // The folder no longer there: the system one.
  fs.rmSync(chosen, { recursive: true, force: true });
  await downloadFile(url, 'other.zip');
  expect((await dialogs())[0].defaultPath).toBe(path.join(systemDir, 'other.zip'));
  await o.page.locator('#settings-btn').click();
  await o.page.locator('#download-dir-reset').click();
  await expect(o.page.locator('#download-dir')).toHaveText(`${systemDir} (default)`);
  await expect.poll(() => o.savedPrefs().settings.downloadDir).toBe('');
});

test('the page cannot set the download folder itself, only reset it', async () => {
  o = await launch({ prefs: { settings: { downloadDir: path.join(os.tmpdir(), 'kept') } } });
  await o.page.evaluate((dir) => window.overlay.setSetting('downloadDir', dir), path.join(os.tmpdir(), 'other'));
  await o.page.evaluate(() => window.overlay.setSetting('downloadDir', 'relative'));
  expect((await o.test('prefs')).settings.downloadDir).toBe(path.join(os.tmpdir(), 'kept'));
  await o.page.evaluate(() => window.overlay.setSetting('downloadDir', ''));
  await expect.poll(async () => (await o.test('prefs')).settings.downloadDir).toBe('');
});

test('the files are checked again when the overlay is shown with the history page open', async () => {
  const url = server.url('/Start');
  await openSite(url);
  const target = await downloadFile(url, 'map.zip');
  await o.page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+J' : 'Control+J');
  await expect(pageRows().first().getByRole('button', { name: 'Show in folder' })).toBeVisible();
  await o.hide();
  fs.rmSync(target);
  await o.show();
  await expect(pageRows().first().locator('.dl-meta')).toContainText('File missing');
  await expect(pageRows().first().getByRole('button', { name: 'Show in folder' })).toHaveCount(0);
});

// Links dropped on the overlay's own pages: the empty Browse tab opens
// them, the Bookmarks page offers to add them to the current list; files,
// other schemes and the Settings are ignored.
const { test, expect } = require('@playwright/test');
const { launch, startServer, site, list } = require('./helpers');

let server;
test.beforeAll(async () => { server = await startServer(); });
test.afterAll(async () => { await server.close(); });

let o;
test.afterEach(async () => { await o?.close(); o = null; });

const tabs = (page) => page.locator('#tabs .tab');

// Drags `data` ({ type: value }, or files) over `selector` and drops it
// there, as a drag from another application does. Returns whether the
// page accepted the drag (dragover prevented).
async function drop(page, selector, { data = {}, file = false } = {}) {
  const dataTransfer = await page.evaluateHandle(({ data, file }) => {
    const dt = new DataTransfer();
    for (const [type, value] of Object.entries(data)) dt.setData(type, value);
    if (file) dt.items.add(new File(['<p>x</p>'], 'page.html', { type: 'text/html' }));
    return dt;
  }, { data, file });
  return page.locator(selector).evaluate((el, dt) => {
    const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true });
    const accepted = !el.dispatchEvent(over);
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    return accepted;
  }, dataTransfer);
}

test('a link dropped on the empty Browse tab opens there', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#browse-btn').click();
  await expect(page.locator('#browse-empty')).toBeVisible();
  await expect(page.locator('#browse-empty')).toContainText('drag an address here');

  const url = server.url('/Dropped');
  expect(await drop(page, '#browse-empty', { data: { 'text/uri-list': url, 'text/plain': url } })).toBe(true);
  expect(await o.inSite(url, (d) => d.title)).toBe('Dropped');
  await expect(page.locator('#nav-url')).toHaveValue(url);
  await expect(page.locator('#browse-empty')).toBeHidden();
  await expect(page.locator('.drop-over')).toHaveCount(0);
});

test('a link dragged with a file, as from Firefox, is taken too', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#browse-btn').click();
  const url = server.url('/FromFirefox');
  expect(await drop(page, '#browse-empty', { data: { 'text/uri-list': url }, file: true })).toBe(true);
  expect(await o.inSite(url, (d) => d.title)).toBe('FromFirefox');
});

test('a link dropped on the Bookmarks page is added to the current list after a confirmation', async () => {
  const known = server.url('/Known');
  o = await launch({ prefs: { lists: [list(null, [site(known, 'Known')])] } });
  const { page } = o;
  await page.locator('#home-btn').click();
  await expect(page.locator('#home')).toBeVisible();

  // Cancelled: nothing added.
  const url = server.url('/Dropped');
  expect(await drop(page, '#lists', { data: { 'text/uri-list': url } })).toBe(true);
  await expect(page.locator('#dialog')).toBeVisible();
  await expect(page.locator('#dialog')).toContainText(url);
  await page.locator('#dialog-cancel').click();
  await expect(tabs(page)).toHaveText(['Known']);

  // Confirmed: added at the end of the list, the Bookmarks page stays.
  await drop(page, '#lists', { data: { 'text/plain': url } });
  await page.locator('#dialog-ok').click();
  await expect(tabs(page)).toHaveText(['Known', 'Dropped']);
  await expect(page.locator('#home')).toBeVisible();
  await expect.poll(() => o.savedPrefs().lists[0].sites.map((s) => s.url)).toEqual([known, url]);

  // Already a bookmark of the list: its tab opens, nothing asked.
  await drop(page, '#lists', { data: { 'text/uri-list': known } });
  await expect(tabs(page).first()).toHaveClass(/active/);
  await expect(page.locator('#dialog')).toBeHidden();
});

test('files, other schemes, plain text and drops on the Settings or in a field are ignored', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#home-btn').click();
  // A file: not accepted.
  expect(await drop(page, '#lists', { file: true })).toBe(false);
  // Not http(s), or not an address: accepted as a drag, then nothing.
  await drop(page, '#lists', { data: { 'text/uri-list': 'file:///C:/page.html' } });
  await drop(page, '#lists', { data: { 'text/plain': 'javascript:alert(1)' } });
  await drop(page, '#lists', { data: { 'text/plain': 'example.com' } });
  // A field keeps its own drop (the text is inserted).
  expect(await drop(page, '#lists input', { data: { 'text/plain': server.url('/X') } })).toBe(false);
  await expect(page.locator('#dialog')).toBeHidden();

  await page.locator('#settings-btn').click();
  expect(await drop(page, '#settings', { data: { 'text/uri-list': server.url('/X') } })).toBe(false);
  await expect(page.locator('#dialog')).toBeHidden();
  await expect(tabs(page)).toHaveCount(0);
  await expect.poll(() => o.savedPrefs().lists.flatMap((l) => l.sites)).toEqual([]);
});

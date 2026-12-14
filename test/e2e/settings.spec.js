// Settings page: options applied at once and saved.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { launch, startServer, site, list } = require('./helpers');

let o;
test.afterEach(async () => { await o?.close(); o = null; });

test('accent color, fixed tabs and language are applied and kept', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#settings-btn').click();

  await page.locator('#accents [data-accent="blue"]').click();
  await expect(page.locator('#accents [data-accent="blue"]')).toHaveAttribute('aria-checked', 'true');
  const accent = () => o.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const blue = await accent();
  expect(blue).not.toBe('');

  await page.locator('#opt-fixed-tabs').selectOption('icons');
  await expect(page.locator('body')).toHaveClass(/fixed-icons/);

  await page.locator('#opt-language').selectOption('it');
  const it = require('../../locales/it.json');
  await expect(page.locator('#home-btn .label')).toHaveText(it['bar.home']);

  await expect.poll(() => o.savedPrefs().settings).toMatchObject({ accent: 'blue', fixedTabs: 'icons', language: 'it' });
  await o.close({ keepDir: true });
  o = await launch({ dir: o.dir });
  await expect(o.page.locator('body')).toHaveClass(/fixed-icons/);
  await expect(o.page.locator('#home-btn .label')).toHaveText(it['bar.home']);
  await expect.poll(accent).toBe(blue);
});

test('the buttons of the memory section show their whole label, in every language', async () => {
  const server = await startServer();
  try {
    const a = site(server.url('/A'), 'A'), b = site(server.url('/B'), 'B');
    o = await launch({ prefs: { lists: [list(null, [a, b], { activeTab: a.id })] } });
    const { page } = o;
    await o.inSite(a.url, (d) => d.title);
    await page.locator('#tabs .tab').nth(1).click();
    await o.inSite(b.url, (d) => d.title);
    await page.locator('#settings-btn').click();
    // Both pages are loaded and not in use: each has its button.
    const buttons = page.locator('#memory-table td.action button');
    await expect.poll(() => buttons.count()).toBeGreaterThan(0);

    const languages = fs.readdirSync(path.join(__dirname, '../../locales')).map((f) => path.basename(f, '.json'));
    for (const language of languages) {
      await page.locator('#opt-language').selectOption(language);
      const label = require(`../../locales/${language}.json`)['memory.close'];
      await expect(buttons.first()).toHaveText(label);
      // Neither the button nor its cell cuts the label.
      const cut = await buttons.evaluateAll((all) => all.some((btn) => {
        const cell = btn.parentElement;
        return btn.scrollWidth > btn.clientWidth || cell.scrollWidth > cell.clientWidth;
      }));
      expect(cut, language).toBe(false);
    }
  } finally {
    await server.close();
  }
});

test('"never free the memory of unused pages": no page is closed, and the time starts again when turned off', async () => {
  const server = await startServer();
  try {
    const a = site(server.url('/A'), 'A'), b = site(server.url('/B'), 'B');
    o = await launch({ prefs: { lists: [list(null, [a, b], { activeTab: a.id })] } });
    const { page } = o;
    await o.inSite(a.url, (d) => d.title);
    await page.locator('#tabs .tab').nth(1).click();
    await o.inSite(b.url, (d) => d.title);
    await page.locator('#settings-btn').click();
    // Both pages loaded, not in use: the delay is shown on their rows.
    await expect(page.locator('#opt-keep-pages')).not.toBeChecked();
    await expect(page.locator('#opt-unload')).toBeEnabled();
    await page.locator('#memory-table tr.group').first().click();
    await expect(page.locator('#memory-table')).toContainText('(memory freed in');

    await page.locator('#opt-keep-pages').check();
    await expect(page.locator('#opt-unload')).toBeDisabled();
    await expect.poll(() => o.savedPrefs().settings).toMatchObject({ keepPages: true, unloadAfter: 30 });
    await expect(page.locator('#memory-table')).not.toContainText('(memory freed in');
    // Unused for longer than the delay: still loaded.
    const age = (min) => page.evaluate((m) => {
      for (const id of idleSince.keys()) idleSince.set(id, Date.now() - m * 60000);
      sweepPages();
      return webviews.size;
    }, min);
    expect(await age(120)).toBe(2);

    // Turned off: the time starts again, nothing is closed at once.
    await page.locator('#opt-keep-pages').uncheck();
    await expect(page.locator('#opt-unload')).toBeEnabled();
    await expect.poll(() => o.savedPrefs().settings.keepPages).toBe(false);
    expect(await page.evaluate(() => { sweepPages(); return webviews.size; })).toBe(2);
    // After the delay they are closed again.
    expect(await age(31)).toBe(0);
  } finally {
    await server.close();
  }
});

test('the "hide when it loses focus" option reaches the main process', async () => {
  o = await launch({ prefs: { settings: { hideOnBlur: false } } });
  const { page, app } = o;
  await page.locator('#settings-btn').click();
  await expect(page.locator('#opt-hide-on-blur')).not.toBeChecked();
  await page.locator('#opt-hide-on-blur').check();
  await expect.poll(() => o.savedPrefs().settings.hideOnBlur).toBe(true);
  expect(await app.evaluate(() => global.overlayTest.prefs().settings.hideOnBlur)).toBe(true);
});

test('invalid values in the preferences file fall back to the defaults', async () => {
  o = await launch({ prefs: { settings: { accent: 'nope', opacity: 5, unloadAfter: 1000, fixedTabs: 42 } } });
  expect(await o.app.evaluate(() => global.overlayTest.prefs().settings)).toMatchObject({
    accent: 'amber', opacity: 0.95, unloadAfter: 30, fixedTabs: 'labels',
  });
  await expect(o.page.locator('#home')).toBeVisible();
});

test('the shortcut is shown with the name of the Super key on this OS', async () => {
  o = await launch({ prefs: { shortcut: 'Super+F10' } });
  const { page } = o;
  await page.locator('#settings-btn').click();
  const label = { win32: 'Win+F10', darwin: 'Cmd+F10' }[process.platform] ?? 'Super+F10';
  await expect(page.locator('#shortcut')).toHaveText(label);
  // Only the label: the saved accelerator stays the one Electron reads.
  expect(await o.app.evaluate(() => global.overlayTest.prefs().shortcut)).toBe('Super+F10');
});

test('after recording a new shortcut the keyboard hook works again', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#settings-btn').click();
  await page.locator('#shortcut-change').click();
  await expect.poll(async () => (await o.test('hook')).suspended).toBe(true);
  // A key without modifiers other than F keys is refused: still recording.
  await page.keyboard.press('KeyQ');
  await expect(page.locator('#shortcut-hint')).not.toBeEmpty();
  await page.keyboard.press('Control+Alt+Shift+F9');
  await expect(page.locator('#shortcut-change')).toBeEnabled();
  // Whether or not another application holds the combination, the hook
  // is no longer suspended (it stayed off until restart, 0aa4e43).
  const hook = await o.test('hook');
  expect(hook.suspended).toBe(false);
  // Not on macOS, which has no keyboard hook.
  if (hook.available) expect(hook.combo).toBeTruthy();
});

test('Esc cancels the recording of the shortcut and resumes the hook', async () => {
  o = await launch();
  const { page } = o;
  await page.locator('#settings-btn').click();
  const before = await page.locator('#shortcut').textContent();
  await page.locator('#shortcut-change').click();
  await expect.poll(async () => (await o.test('hook')).suspended).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#shortcut')).toHaveText(before);
  expect((await o.test('hook')).suspended).toBe(false);
});

test('"Show log file" opens the file manager and hides the overlay without giving the focus back', async () => {
  o = await launch();
  const { page, app } = o;
  await app.evaluate(() => {
    global.testBeforeHide = 0;
    global.overlayTest.platform.beforeHide = () => { global.testBeforeHide++; };
  });
  await page.locator('#settings-btn').click();
  await page.locator('#show-log').click();
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(false);
  const shown = await app.evaluate(() => global.overlayTest.shownInFolder);
  expect(shown).toHaveLength(1);
  expect(path.basename(shown[0])).toBe('overlay.log');
  // The file manager, not the game, must get the focus.
  expect(await app.evaluate(() => global.testBeforeHide)).toBe(0);
});

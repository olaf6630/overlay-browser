// Screenshots of the Microsoft Store listing, one set per language, in
// store/screenshots/<folder>/ (the folder of the listing,
// store/listing/<folder>.md). Starts the real app in test mode (see
// test/e2e/helpers.js) with fictional games and sites (scripts/demo.js),
// served by the app itself: no network, no real brand.
//
//   node store/screenshots.js            all languages
//   node store/screenshots.js it en      only these (codes of locales/)
//
// The window is 1366x768, the smallest size the Store takes for desktop
// screenshots: the screen must be at least that large.
const fs = require('fs');
const path = require('path');
const { launch, list } = require('../test/e2e/helpers');
const { WIKI, bookmark, serveSites, demoHistory, WINDOW_POSITIONS, fakeScreens } = require('../scripts/demo');

// The folder of each language of locales/.
const FOLDERS = {
  en: 'en-US', it: 'it-IT', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', pt: 'pt-BR', ru: 'ru-RU', 'zh-Hans': 'zh-CN',
};

const SIZE = { width: 1366, height: 768 };
const OUT = path.join(__dirname, 'screenshots');

// Fictional games, each with its list of bookmarks, and the General list.
const STARFALL = [
  bookmark(WIKI, 'Starfall Wiki', '#3b6fd8'),
  bookmark('https://starfall-map.example/', 'Interactive map', '#2e9b5e'),
  bookmark('https://craftcalc.example/starfall/', 'Crafting calculator', '#d8873b'),
  bookmark('https://builds.example/starfall/', 'Starfall builds', '#9b3bd8'),
];
const LISTS = [
  list(null, [
    bookmark('https://translate.example/', 'Translator', '#555'),
    bookmark('https://units.example/', 'Unit converter', '#3b8fa8'),
  ]),
  list({ exe: 'starfall' }, STARFALL, { name: 'Starfall', activeTab: ':home' }),
  list({ exe: 'ironvale' }, [
    bookmark('https://ironvale.example/', 'Ironvale Database', '#b23a3a'),
    bookmark('https://ironvale-map.example/', 'Ironvale Map', '#2e9b5e'),
    bookmark('https://tierlist.example/ironvale', 'Unit tier list', '#c9a227'),
  ], { name: 'Ironvale Tactics' }),
  list({ exe: 'skyreach' }, [
    bookmark('https://skyreach-times.example/', 'Track records', '#d83b8f'),
    bookmark('https://skyreach-setups.example/', 'Car setups', '#3b6fd8'),
  ], { name: 'Skyreach Rally' }),
];
const GAME = { exe: 'starfall.exe', name: 'Starfall', title: 'Starfall' };
// The bookmarks' pages that no screenshot shows: titled as the bookmarks.
const TITLES = Object.fromEntries(STARFALL.map((b) => [b.url, b.title]));
const ARTICLE = `${WIKI}wiki/Crystal_Caverns`;

// Waits until no site page is loading, then a little more for the fonts.
async function settle(o) {
  await o.app.evaluate(async ({ webContents }) => {
    for (let i = 0; i < 100; i++) {
      if (!webContents.getAllWebContents().some((w) => w.getType() === 'webview' && w.isLoading())) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  await o.page.waitForTimeout(500);
}

// The screenshot of the whole window, without the pointer over a button.
async function shot(o, file) {
  await o.page.mouse.move(SIZE.width / 2, SIZE.height - 5);
  await o.page.waitForTimeout(400);
  await o.page.screenshot({ path: file });
}

async function shoot(language) {
  const dir = path.join(OUT, FOLDERS[language]);
  const o = await launch({
    show: false,
    prefs: {
      lists: LISTS,
      window: { x: 0, y: 0, ...SIZE },
      windowPositions: WINDOW_POSITIONS,
      settings: { language, opacity: 1, verboseLog: false },
    },
    history: demoHistory(),
  });
  try {
    const { page } = o;
    const size = await o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds());
    if (size.width !== SIZE.width || size.height !== SIZE.height) {
      throw new Error(`window ${size.width}x${size.height} instead of ${SIZE.width}x${SIZE.height}: screen too small?`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await serveSites(o, TITLES);
    await fakeScreens(o);
    await o.show(GAME);

    // 3. The History page, with the menu of the saved window positions:
    // first, before the pages of the other screenshots go in the history.
    await page.locator('#history-btn').click();
    await page.locator('#history-page .he').first().waitFor();
    await page.locator('#zoom-btn').click({ button: 'right' });
    await page.locator('#zoom-menu').waitFor();
    await shot(o, path.join(dir, '3-history.png'));
    await page.keyboard.press('Escape');

    // Every bookmark of the game opened once, so that the Settings show
    // their pages in memory; then the wiki's tab, on an article.
    const tabs = page.locator('#tabs .tab');
    for (let i = STARFALL.length - 1; i >= 0; i--) {
      await tabs.nth(i).click();
      await settle(o);
    }
    await page.locator('#nav-url').fill(ARTICLE);
    await page.locator('#nav-url').press('Enter');
    await o.inSite(ARTICLE, () => true);
    await page.evaluate(() => document.activeElement.blur());   // no caret in the address
    await settle(o);

    // 2. A bookmark's tab: the game's wiki.
    await shot(o, path.join(dir, '2-browse.png'));

    // 1. The Bookmarks page: the lists of the games, the one in use closed
    // so that all show, another one open with its bookmarks.
    await page.locator('#home-btn').click();
    await page.locator('#lists .list.current .list-head .name').click();
    await page.locator('#lists .list-head .name', { hasText: 'Ironvale Tactics' }).click();
    await page.waitForTimeout(300);
    await shot(o, path.join(dir, '1-bookmarks.png'));

    // 4. The Settings, at the Memory section, the game's pages shown.
    await page.locator('#settings-btn').click();
    const group = page.locator('#memory-table tr.group', { hasText: 'Starfall' });
    await group.waitFor();
    await group.click();
    await page.locator('#settings h2[data-i18n="settings.memory"]').evaluate((h) => h.scrollIntoView({ block: 'start' }));
    await shot(o, path.join(dir, '4-settings.png'));

    console.log(`${FOLDERS[language]}: ${fs.readdirSync(dir).join(', ')}`);
  } finally {
    await o.close();
  }
}

(async () => {
  const chosen = process.argv.slice(2);
  const unknown = chosen.filter((l) => !FOLDERS[l]);
  if (unknown.length) throw new Error(`unknown languages: ${unknown.join(', ')} (known: ${Object.keys(FOLDERS).join(', ')})`);
  for (const language of chosen.length ? chosen : Object.keys(FOLDERS)) await shoot(language);
})().catch((err) => { console.error(err); process.exit(1); });

// Makes the pictures of the welcome panel (assets/welcome/, see 'Welcome
// panel' in docs/features.md): the lists of the Bookmarks page, with
// fictional games, one picture per language of locales/. Run it again after
// changing the look of the Bookmarks page or adding a language:
//   npm run welcome-pictures [-- <code>...]
// It starts the app in test mode, as the UI tests do (test/e2e/helpers.js),
// so it needs a display (xvfb-run on a Linux without one).
const fs = require('fs');
const path = require('path');
const { launch, site, list } = require('../test/e2e/helpers');
const { LANGUAGES } = require('../overlay-page');

const OUT = path.join(__dirname, '..', 'assets', 'welcome');
// The picture's width: the room of a step of the panel (#welcome .box in
// index.css, 736 px less its padding).
const WIDTH = 688;
const MARGIN = 16;

// A favicon: a colored square with the title's initial.
const icon = (color, letter) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${color}"/>` +
  `<text x="8" y="12" font-family="sans-serif" font-size="11" font-weight="bold" fill="#fff" text-anchor="middle">${letter}</text></svg>`);
const bookmark = (url, title, color) => ({ ...site(url, title), icon: icon(color, title[0]) });

// Fictional games and sites (.example addresses): no real brand in a picture.
const LISTS = [
  list({ exe: 'starfall' }, [
    bookmark('https://starfall-wiki.example/', 'Starfall Wiki', '#3b6fd8'),
    bookmark('https://starfall-map.example/', 'Interactive map', '#2e9b5e'),
    bookmark('https://craftcalc.example/starfall', 'Crafting calculator', '#d8873b'),
    bookmark('https://builds.example/starfall', 'Builds and guides', '#9b3bd8'),
  ], { name: 'Starfall' }),
  list({ exe: 'ironvale' }, [
    bookmark('https://ironvale.example/', 'Ironvale Database', '#b23a3a'),
    bookmark('https://ironvale-map.example/', 'Ironvale Map', '#2e9b5e'),
  ], { name: 'Ironvale Tactics' }),
  list({ exe: 'farmstead' }, [
    bookmark('https://farmstead.example/', 'Farmstead Wiki', '#4a9b2e'),
    bookmark('https://planner.example/', 'Planner', '#3ba7d8'),
    bookmark('https://calendar.example/', 'Calendar', '#d83b8a'),
  ], { name: 'Farmstead Days' }),
  list(null, [bookmark('https://translate.example/', 'Translator', '#555')]),
];

async function picture(lang) {
  const o = await launch({ show: false, prefs: { settings: { language: lang }, lists: LISTS } });
  try {
    await o.show({ exe: 'starfall.exe', name: 'Starfall', title: 'Starfall' });
    // The window as wide as the picture: the lists take its width.
    await o.app.evaluate(({ BrowserWindow }, width) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setMinimumSize(200, 200);
      win.setSize(width, 700);
    }, WIDTH + MARGIN);
    await o.page.waitForTimeout(300);
    // The current list closed: only the heads of the lists, one per game.
    await o.page.locator('#lists .list.current .list-head').click();
    await o.page.mouse.move(0, 690);   // no hover on a button
    await o.page.waitForTimeout(400);
    const box = await o.page.locator('#lists').boundingBox();
    const file = path.join(OUT, `lists-${lang}.png`);
    await o.page.screenshot({
      path: file,
      clip: { x: box.x - MARGIN, y: box.y - 6, width: box.width + 2 * MARGIN, height: box.height + 10 },
    });
    console.log(path.relative(process.cwd(), file));
  } finally {
    await o.close();
  }
}

(async () => {
  const langs = process.argv.slice(2);
  for (const lang of langs) if (!LANGUAGES.includes(lang)) throw new Error(`unknown language: ${lang}`);
  fs.mkdirSync(OUT, { recursive: true });
  for (const lang of langs.length ? langs : LANGUAGES) await picture(lang);
})().catch((err) => { console.error(err); process.exit(1); });

// Makes the pictures of the welcome panel (assets/welcome/, see 'Welcome
// panel' in docs/features.md): one per step on a feature (FEATURES in
// welcome.js) and per language of locales/, with fictional games and sites.
// Run it again after changing the look of what a picture shows, or after
// adding a language or a step:
//   npm run welcome-pictures [-- <step or language>...]
// e.g. "-- history it de" (no step: all of them; no language: all of them).
// It starts the app in test mode, as the UI tests do (test/e2e/helpers.js),
// so it needs a display (xvfb-run on a Linux without one). The sites are
// served by the app itself, in place of the network (`serveSites`).
const fs = require('fs');
const path = require('path');
const { launch, list } = require('../test/e2e/helpers');
const { WIKI, bookmark, serveSites, demoHistory, WINDOW_POSITIONS, fakeScreens } = require('./demo');
const { LANGUAGES } = require('../overlay-page');

const OUT = path.join(__dirname, '..', 'assets', 'welcome');
// The pictures' size, the same for all (.welcome-picture in index.css): the
// room of a step of the panel in the window of the default size (1000×700,
// DEFAULT_SIZE in main.js), less the picture's margin and border, below
// three lines of text.
const WIDTH = 852;
const HEIGHT = 387;
// The window while taking them: its texts at 90%, so that the picture shows
// about as much as the window of the default size.
const WINDOW_HEIGHT = 700;
const ZOOM = 0.9;

// Fictional games and sites (.example addresses): no real brand in a picture.
// Two bookmarks in the list in use: their tabs have room for their names,
// and on the Bookmarks page the other lists show below it.
const LISTS = [
  list({ exe: 'starfall' }, [
    bookmark(WIKI, 'Starfall Wiki', '#3b6fd8'),
    bookmark('https://starfall-map.example/', 'Interactive map', '#2e9b5e'),
  ], { name: 'Starfall' }),
  list({ exe: 'ironvale' }, [
    bookmark('https://ironvale.example/', 'Ironvale Database', '#b23a3a'),
    bookmark('https://ironvale-map.example/', 'Ironvale Map', '#2e9b5e'),
  ], { name: 'Ironvale Tactics' }),
  list(null, [bookmark('https://translate.example/', 'Translator', '#555')]),
];
const STARFALL = { exe: 'starfall.exe', name: 'Starfall', title: 'Starfall' };

// The window as wide as the pictures, its texts at `zoom`.
async function resize(o, { width = WIDTH, height = WINDOW_HEIGHT, zoom = ZOOM } = {}) {
  await o.app.evaluate(({ BrowserWindow }, { width, height, zoom }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(200, 200);
    win.setSize(width, height);
    win.webContents.setZoomFactor(zoom);
  }, { width, height, zoom });
  await o.page.waitForTimeout(300);
}

// Opens an address in the Browse tab and waits for its page.
async function browse(o, url) {
  await o.page.locator('#browse-btn').click();
  await o.page.locator('#nav-url').fill(url);
  await o.page.locator('#nav-url').press('Enter');
  await o.inSite(url, () => true);
  await o.page.evaluate(() => document.activeElement.blur());   // no caret in the address
}

// The top of the window.
const top = () => ({ x: 0, y: 0, width: WIDTH, height: HEIGHT });

// Each picture: what to set up, then the part of the window to take.
const SCENES = {
  // The lists of the Bookmarks page: the one in use open, with its
  // bookmarks, the others below.
  async lists(o) {
    await resize(o, { height: 1000 });   // the whole page: no scroll bar
    // The page's coordinates are zoomed, the picture's are not.
    const box = await o.page.locator('#lists').boundingBox();
    return { ...top(), y: Math.round(box.y * ZOOM) - 10 };
  },

  // A wiki page in the Browse tab, next to the tabs of the list in use.
  browse: {
    async run(o) {
      await resize(o);
      await serveSites(o);
      await browse(o, `${WIKI}wiki/Crystal_Caverns`);
      return top();
    },
  },

  // The History page, a site open with its pages.
  history: {
    history: () => demoHistory(),
    async run(o) {
      await resize(o);
      await o.page.locator('#history-btn').click();
      await o.page.locator('#history-page .he').first().waitFor();
      return top();
    },
  },

  // The downloads panel, open over a wiki page: two files downloaded, one
  // in progress.
  downloads: {
    settings: { downloadConfirm: 'none' },
    async run(o) {
      await resize(o);
      await serveSites(o);
      await browse(o, `${WIKI}wiki/Crystal_Caverns`);
      const files = [
        'crystal-caverns-map.png?size=4404019',
        'starfall-ranger-guide.pdf?size=1258291',
        'starfall-texture-pack.zip?size=52428800&partial=1',
      ];
      for (const file of files) {
        await o.app.evaluate(({ webContents }, url) => {
          webContents.getAllWebContents().find((w) => w.getType() === 'webview').downloadURL(url);
        }, `https://files.example/files/${file}`);
        await o.page.waitForTimeout(700);
      }
      await o.page.locator('#downloads-btn').click();
      await o.page.locator('#downloads-panel').waitFor();
      return top();
    },
  },

  // The menu of the zoom button with the saved positions, on two screens
  // (the system's are replaced: the picture is the same on any computer).
  positions: {
    prefs: { windowPositions: WINDOW_POSITIONS },
    async run(o) {
      await resize(o);
      await fakeScreens(o);
      await o.page.locator('#zoom-btn').click({ button: 'right' });
      await o.page.locator('#zoom-menu').waitFor();
      return top();
    },
  },
};

async function picture(step, lang) {
  const scene = typeof SCENES[step] === 'function' ? { run: SCENES[step] } : SCENES[step];
  const o = await launch({
    show: false,
    prefs: { settings: { language: lang, ...scene.settings }, lists: scene.lists ?? LISTS, ...scene.prefs },
    history: scene.history?.(),
  });
  try {
    await o.show(STARFALL);
    const clip = await scene.run(o);
    await o.page.mouse.move(1, WINDOW_HEIGHT - 10);   // no hover on a button
    await o.page.waitForTimeout(400);
    const file = path.join(OUT, `${step}-${lang}.png`);
    await o.page.screenshot({ path: file, clip });
    console.log(path.relative(process.cwd(), file));
  } finally {
    await o.close();
  }
}

(async () => {
  const args = process.argv.slice(2);
  for (const arg of args) if (!SCENES[arg] && !LANGUAGES.includes(arg)) throw new Error(`unknown step or language: ${arg}`);
  const steps = args.filter((a) => SCENES[a]);
  const langs = args.filter((a) => LANGUAGES.includes(a));
  fs.mkdirSync(OUT, { recursive: true });
  for (const step of steps.length ? steps : Object.keys(SCENES)) {
    for (const lang of langs.length ? langs : LANGUAGES) await picture(step, lang);
  }
})().catch((err) => { console.error(err); process.exit(1); });

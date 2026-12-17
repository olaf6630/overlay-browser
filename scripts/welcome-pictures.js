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
const { launch, site, list } = require('../test/e2e/helpers');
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
const MINUTE = 60000;

// A favicon: a colored square with an initial.
const icon = (color, letter) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${color}"/>` +
  `<text x="8" y="12" font-family="sans-serif" font-size="11" font-weight="bold" fill="#fff" text-anchor="middle">${letter}</text></svg>`);
const bookmark = (url, title, color) => ({ ...site(url, title), icon: icon(color, title[0]) });

// Fictional games and sites (.example addresses): no real brand in a picture.
// Two bookmarks in the list in use: their tabs have room for their names,
// and on the Bookmarks page the other lists show below it.
const WIKI = 'https://starfall-wiki.example/';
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

// The page of a fictional wiki.
const wikiPage = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title} – Starfall Wiki</title>
<style>
body { margin: 0; font: 15px/1.55 sans-serif; background: #f4f5fa; color: #23263a; }
header { display: flex; align-items: center; gap: 18px; padding: 10px 22px; background: #24306b; color: #fff; }
header b { font-size: 17px; } header span { opacity: .75; font-size: 14px; }
header i { margin-left: auto; width: 170px; height: 26px; border-radius: 13px; background: #ffffff26; }
main { display: flex; gap: 22px; padding: 18px 22px; }
article { flex: 1; } h1 { margin: 0 0 10px; padding-bottom: 6px; font: 600 26px serif; border-bottom: 1px solid #ccd0e0; }
p { margin: 0 0 12px; } h2 { margin: 18px 0 6px; font: 600 19px serif; } a { color: #3b5bd8; text-decoration: none; }
aside { flex: none; width: 190px; background: #fff; border: 1px solid #ccd0e0; border-radius: 6px; overflow: hidden; font-size: 13px; }
aside .pic { height: 110px; background: radial-gradient(circle at 30% 35%, #8fd3ff 0 8%, transparent 9%),
  radial-gradient(circle at 70% 60%, #c59bff 0 10%, transparent 11%), linear-gradient(160deg, #1b2a6b, #4a2b7a 55%, #0f1330); }
aside div { padding: 4px 10px; border-top: 1px solid #e4e6f0; } aside b { display: inline-block; width: 70px; color: #666; font-weight: normal; }
</style></head><body>
<header><b>Starfall Wiki</b><span>Locations</span><span>Items</span><span>Quests</span><i></i></header>
<main><article><h1>${title}</h1>
<p><b>${title}</b> is a cave system under the <a href="#">Shattered Plains</a>, lit by glowing crystals.
It is home to the <a href="#">Prism Wardens</a> and the only source of <a href="#">Starlight Ore</a>.</p>
<p>Players reach it from level 24, through the <a href="#">Old Mine</a> or by taking the lift at <a href="#">Ember Camp</a>.
The lower caverns are flooded: a <a href="#">Diving Charm</a> is needed to explore them.</p>
<h2>Enemies</h2>
<p><a href="#">Prism Warden</a> · <a href="#">Cave Lurker</a> · <a href="#">Shard Beetle</a> · <a href="#">Crystal Maw</a> (boss)</p>
<h2>Resources</h2>
<p><a href="#">Starlight Ore</a>, <a href="#">Glow Moss</a> and <a href="#">Echo Quartz</a>, found along the walls of the upper caverns.</p></article>
<aside><div class="pic"></div><div><b>Region</b> Shattered Plains</div><div><b>Level</b> 24–30</div><div><b>Boss</b> Crystal Maw</div></aside></main>
</body></html>`;

// Serves the fictional sites in the app, in place of the network: the
// wiki's pages, and files to download (/files/<name>?size=<bytes>, with
// &partial=1 only part of it, the rest never comes: a download in progress).
async function serveSites(o) {
  await o.app.evaluate(({ session }, page) => {
    session.defaultSession.protocol.handle('https', (req) => {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/files/')) {
        const size = Number(url.searchParams.get('size'));
        const sent = url.searchParams.get('partial') ? Math.floor(size * 0.35) : size;
        const chunk = new Uint8Array(64 * 1024);
        let left = sent;
        const body = new ReadableStream({
          pull(controller) {
            if (left <= 0) {
              if (sent === size) controller.close();
              return new Promise(() => {});   // never ends
            }
            const n = Math.min(left, chunk.length);
            left -= n;
            controller.enqueue(chunk.slice(0, n));
          },
        });
        return new Response(body, { headers: {
          'Content-Type': 'application/octet-stream', 'Content-Length': String(size),
          'Content-Disposition': `attachment; filename="${url.pathname.slice('/files/'.length)}"`,
        } });
      }
      const title = decodeURIComponent(url.pathname.split('/').pop() || 'Crystal_Caverns').replace(/_/g, ' ');
      return new Response(page.replace(/\$\{title\}/g, title), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    });
  }, wikiPage('${title}'));
}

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
    history: () => {
      const now = Date.now();
      const entry = (url, title, minutes, visits = 1) =>
        ({ url, title, lastVisit: now - minutes * MINUTE, visits, lists: [{ exe: 'starfall' }] });
      return {
        version: 1,
        entries: [
          entry(`${WIKI}wiki/Crystal_Caverns`, 'Crystal Caverns – Starfall Wiki', 2, 3),
          entry(`${WIKI}wiki/Starlight_Ore`, 'Starlight Ore – Starfall Wiki', 9),
          entry(`${WIKI}wiki/Prism_Wardens`, 'Prism Wardens – Starfall Wiki', 14, 2),
          entry('https://craftcalc.example/starfall/diving-charm', 'Diving Charm – Crafting calculator', 21),
          entry('https://builds.example/starfall/ranger', 'Ranger build for level 25', 47),
          entry('https://forum.example/t/crystal-maw-tips', 'Crystal Maw: tips for the boss fight', 95),
        ],
        icons: {
          'starfall-wiki.example': icon('#3b6fd8', 'S'),
          'craftcalc.example': icon('#d8873b', 'C'),
          'builds.example': icon('#9b3bd8', 'B'),
          'forum.example': icon('#2e9b5e', 'F'),
        },
      };
    },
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
    prefs: {
      windowPositions: [
        { x: 1280, y: 60, width: 620, height: 980 },
        { x: 2000, y: 100, width: 1500, height: 1200 },
        { x: 40, y: 40, width: 760, height: 560 },
      ],
    },
    async run(o) {
      await resize(o);
      await o.app.evaluate(({ screen }) => {
        const display = (id, x, width, height) =>
          ({ id, label: '', bounds: { x, y: 0, width, height }, workArea: { x, y: 0, width, height }, scaleFactor: 1 });
        const displays = [display(1, 0, 1920, 1080), display(2, 1920, 2560, 1440)];
        const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        screen.getAllDisplays = () => displays;
        screen.getPrimaryDisplay = () => displays[0];
        screen.getDisplayMatching = (b) => displays.reduce((best, d) => (overlap(d.bounds, b) > overlap(best.bounds, b) ? d : best));
      });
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

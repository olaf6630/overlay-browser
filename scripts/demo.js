// Demo material shared by the pictures of the welcome panel
// (scripts/welcome-pictures.js) and the screenshots of the Store listing
// (store/screenshots.js): fictional games and sites (.example addresses, no
// real brand in a picture), served by the app itself in place of the
// network, and the screens of the window positions.
const { site } = require('../test/e2e/helpers');

const MINUTE = 60000;
const WIKI = 'https://starfall-wiki.example/';

// A favicon: a colored square with an initial.
const icon = (color, letter) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${color}"/>` +
  `<text x="8" y="12" font-family="sans-serif" font-size="11" font-weight="bold" fill="#fff" text-anchor="middle">${letter}</text></svg>`);
const bookmark = (url, title, color) => ({ ...site(url, title), icon: icon(color, title[0]) });

// The page of a fictional wiki; ${title} is the article's.
const WIKI_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>\${title} – Starfall Wiki</title>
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
<main><article><h1>\${title}</h1>
<p><b>\${title}</b> is a cave system under the <a href="#">Shattered Plains</a>, lit by glowing crystals.
It is home to the <a href="#">Prism Wardens</a> and the only source of <a href="#">Starlight Ore</a>.</p>
<p>Players reach it from level 24, through the <a href="#">Old Mine</a> or by taking the lift at <a href="#">Ember Camp</a>.
The lower caverns are flooded: a <a href="#">Diving Charm</a> is needed to explore them.</p>
<h2>Enemies</h2>
<p><a href="#">Prism Warden</a> · <a href="#">Cave Lurker</a> · <a href="#">Shard Beetle</a> · <a href="#">Crystal Maw</a> (boss)</p>
<h2>Resources</h2>
<p><a href="#">Starlight Ore</a>, <a href="#">Glow Moss</a> and <a href="#">Echo Quartz</a>, found along the walls of the upper caverns.</p></article>
<aside><div class="pic"></div><div><b>Region</b> Shattered Plains</div><div><b>Level</b> 24–30</div><div><b>Boss</b> Crystal Maw</div></aside></main>
</body></html>`;

// Serves the fictional sites in the app, in place of the network: at the
// addresses of `titles` a plain page with that title (a bookmark's page that
// no picture shows, titled as the bookmark so that its tab keeps its name),
// elsewhere the wiki's pages
// (/wiki/<Article>), and files to download (/files/<name>?size=<bytes>,
// with &partial=1 only part of it, the rest never comes: a download in
// progress).
async function serveSites(o, titles = {}) {
  await o.app.evaluate(({ session }, { page, titles }) => {
    session.defaultSession.protocol.handle('https', (req) => {
      const url = new URL(req.url);
      const html = (body) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      if (titles[url.href]) return html(`<!doctype html><meta charset="utf-8"><title>${titles[url.href]}</title><body style="margin:0;background:#20232c"></body>`);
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
      return html(page.replace(/\$\{title\}/g, title));
    });
  }, { page: WIKI_PAGE, titles });
}

// history.json with the pages of a game session, visited from the list of
// `exe`.
function demoHistory(exe = 'starfall') {
  const now = Date.now();
  const entry = (url, title, minutes, visits = 1) =>
    ({ url, title, lastVisit: now - minutes * MINUTE, visits, lists: [{ exe }] });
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
}

// Saved window positions on the two screens of fakeScreens.
const WINDOW_POSITIONS = [
  { x: 1280, y: 60, width: 620, height: 980 },
  { x: 2000, y: 100, width: 1500, height: 1200 },
  { x: 40, y: 40, width: 760, height: 560 },
];

// Two screens side by side in place of the system's, so that the menu of the
// zoom button is the same on any computer.
async function fakeScreens(o) {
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
}

module.exports = { MINUTE, WIKI, icon, bookmark, serveSites, demoHistory, WINDOW_POSITIONS, fakeScreens };

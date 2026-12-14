// Screenshots of the Microsoft Store listing, one set per language, in
// store/screenshots/<language>/. Starts the real app in test mode (see
// test/e2e/helpers.js) with demo preferences: two made-up games with their
// sites, real pages (Wikipedia, OpenStreetMap) in the language of the
// screenshot, so it needs the network.
//
//   node store/screenshots.js            all languages
//   node store/screenshots.js it en      only these
//
// The window is 1366x768, the smallest size the Store takes for desktop
// screenshots: the screen must be at least that large.
const fs = require('fs');
const path = require('path');
const { launch, site, list } = require('../test/e2e/helpers');

// Per language: the folder of the listing (store/listing/<folder>.md), the
// languages the sites are asked for (otherwise they follow the system's),
// the Wikipedia of the language and two articles that exist on it.
const LANGUAGES = {
  en: { folder: 'en-US', accept: 'en-US,en', wiki: 'en', articles: ['Video_game', 'Role-playing_video_game'] },
  it: { folder: 'it-IT', accept: 'it-IT,it', wiki: 'it', articles: ['Videogioco', 'Videogioco_di_ruolo'] },
  de: { folder: 'de-DE', accept: 'de-DE,de', wiki: 'de', articles: ['Computerspiel', 'Computer-Rollenspiel'] },
  es: { folder: 'es-ES', accept: 'es-ES,es', wiki: 'es', articles: ['Videojuego', 'Videojuego_de_rol'] },
  fr: { folder: 'fr-FR', accept: 'fr-FR,fr', wiki: 'fr', articles: ['Jeu_vidéo', 'Jeu_vidéo_de_rôle'] },
  pt: { folder: 'pt-BR', accept: 'pt-BR,pt', wiki: 'pt', articles: ['Jogo_eletrônico', 'Jogo_eletrônico_de_RPG'] },
  ru: { folder: 'ru-RU', accept: 'ru-RU,ru', wiki: 'ru', articles: ['Компьютерная_игра', 'Компьютерная_ролевая_игра'] },
  'zh-Hans': { folder: 'zh-CN', accept: 'zh-CN,zh', wiki: 'zh', articles: ['电子游戏', '电子角色扮演游戏'] },
};

const SIZE = { width: 1366, height: 768 };
const OUT = path.join(__dirname, 'screenshots');

// Waits until no site page is loading, then a little more for images and fonts.
async function settle(o) {
  await o.app.evaluate(async ({ webContents }) => {
    for (let i = 0; i < 300; i++) {
      if (!webContents.getAllWebContents().some((w) => w.getType() === 'webview' && w.isLoading())) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  await o.page.waitForTimeout(2000);
}

async function shoot(language) {
  const lang = LANGUAGES[language];
  const wiki = (article) => `https://${lang.wiki}.wikipedia.org/wiki/${encodeURIComponent(article)}`;
  const article = site(wiki(lang.articles[0]));
  const map = site('https://www.openstreetmap.org/#map=14/45.4642/9.1900');
  const rpg = site(wiki(lang.articles[1]));
  const game = list({ exe: 'starfall' }, [article, map, rpg], { name: 'Starfall Odyssey', activeTab: article.id });
  const other = list({ exe: 'ironharbor' }, [site(`https://${lang.wiki}.wikipedia.org/`)], { name: 'Iron Harbor' });
  const general = list(null, [site('https://www.openstreetmap.org/')]);
  const o = await launch({
    show: false,
    prefs: {
      lists: [general, game, other],
      window: { x: 0, y: 0, ...SIZE },
      settings: { language, opacity: 1, verboseLog: false },
    },
  });
  try {
    const { page } = o;
    const dir = path.join(OUT, lang.folder);
    fs.mkdirSync(dir, { recursive: true });
    const size = await o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds());
    if (size.width !== SIZE.width || size.height !== SIZE.height) {
      throw new Error(`window ${size.width}x${size.height} instead of ${SIZE.width}x${SIZE.height}: screen too small?`);
    }
    // The sites in the screenshot's language; OpenStreetMap without its
    // welcome panel.
    await o.app.evaluate(async ({ session }, accept) => {
      const ses = session.defaultSession;
      ses.setUserAgent(ses.getUserAgent(), accept);
      await ses.cookies.set({ url: 'https://www.openstreetmap.org', name: '_osm_welcome', value: 'hide' });
    }, lang.accept);
    await o.show({ exe: 'starfall', name: 'Starfall Odyssey' });
    // Every tab opened once, so they all have their page's name and icon.
    const tabs = page.locator('#tabs .tab');
    for (const i of [1, 2, 0]) {
      await tabs.nth(i).click();
      await settle(o);
    }
    await page.screenshot({ path: path.join(dir, '1-site.png') });
    await tabs.nth(1).click();
    await settle(o);
    // Whatever OpenStreetMap shows in its side panel (welcome, campaigns):
    // closed, and no field with the caret.
    await o.inSite('https://www.openstreetmap.org', (d) => {
      for (const b of d.querySelectorAll('#sidebar .btn-close, #sidebar .sidebar-close-controls button')) b.click();
      d.activeElement?.blur();
    });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(dir, '2-map.png') });
    await page.locator('#home-btn').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(dir, '3-home.png') });
    await page.locator('#settings-btn').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(dir, '4-settings.png') });
    console.log(`${lang.folder}: ${fs.readdirSync(dir).join(', ')}`);
  } finally {
    await o.close();
  }
}

(async () => {
  const chosen = process.argv.slice(2);
  const unknown = chosen.filter((l) => !LANGUAGES[l]);
  if (unknown.length) throw new Error(`unknown languages: ${unknown.join(', ')} (known: ${Object.keys(LANGUAGES).join(', ')})`);
  for (const language of chosen.length ? chosen : Object.keys(LANGUAGES)) await shoot(language);
})().catch((err) => { console.error(err); process.exit(1); });

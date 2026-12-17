const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PAGE_SCHEME, PAGE_URL, PAGE_FILES, LOCALIZED_FILES, LANGUAGES, pageFile } = require('../../overlay-page');
const { isLocalUrl } = require('../../urls');
const { permissionDecision } = require('../../permissions');
const pkg = require('../../package.json');

const root = path.join(__dirname, '..', '..');

test('pageFile: the page and its files', () => {
  assert.deepEqual(pageFile(PAGE_URL), { file: 'index.html', type: 'text/html; charset=utf-8' });
  assert.equal(pageFile(`${PAGE_URL}?x=1#y`).file, 'index.html');
  assert.deepEqual(pageFile('app://overlay/assets/logo.png'), { file: 'assets/logo.png', type: 'image/png' });
});

test('pageFile: nothing else of the app nor outside it', () => {
  for (const url of ['app://overlay', 'app://overlay/', 'app://overlay/main.js', 'app://overlay/package.json',
    'app://overlay/assets', 'app://overlay//index.html', 'app://overlay/../main.js', 'app://overlay/assets/../main.js',
    'app://overlay/%2e%2e/prefs.json', 'app://overlay/..%2fprefs.json', 'app://overlay/..%5cprefs.json',
    'app://overlay/C:/Windows/win.ini', 'app://other/index.html', 'app://overlay:1/index.html',
    'file:///index.html', 'https://overlay/index.html', 'index.html', '', undefined]) {
    assert.equal(pageFile(url), null, String(url));
  }
});

test('every file index.html loads is served, exists and is in the package', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loaded = [...html.matchAll(/\b(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.includes('index.js'), 'no files found: has index.html changed?');
  // The pictures with one file per language: one for each language.
  const pictures = [...html.matchAll(/\bdata-i18n-picture="([^"#]+)"/g)].map((m) => m[1]);
  assert.deepEqual(pictures.sort(), LOCALIZED_FILES.map(([file]) => file).sort());
  assert.ok(LANGUAGES.includes('en') && LANGUAGES.includes('it'), LANGUAGES.join());
  const localized = pictures.flatMap((file) => LANGUAGES.map((lang) => file.replace('{lang}', lang)));
  assert.deepEqual([...new Set(['index.html', ...loaded, ...localized])].sort(), [...PAGE_FILES.keys()].sort());
  for (const file of PAGE_FILES.keys()) {
    assert.ok(fs.existsSync(path.join(root, file)), file);
    assert.ok(pkg.build.files.includes(file) || pkg.build.files.includes(`${file.split('/')[0]}/**/*`), `${file}: build.files`);
  }
});

test('the site pages cannot go to the page nor hand its scheme to the system', () => {
  assert.equal(isLocalUrl(PAGE_URL), true);
  assert.equal(permissionDecision('openExternal', { externalURL: `${PAGE_SCHEME}://overlay/index.html` }), 'deny');
});

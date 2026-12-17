const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseCsv, formatCsv, parseListing, checkListing, buildCsv, readListings, generate, LIMITS, CSV_FILE,
} = require('../../store/listings');

const STORE = path.join(__dirname, '..', '..', 'store');

const md = (over = {}) => {
  const s = {
    'Product name': 'Overlay Browser',
    Description: 'First paragraph.\n\nSECOND\n- a "quoted", item',
    "What's new in this version": 'Fixes.',
    'Product features': '1. One\n2. Two',
    Screenshots: 'Captions, in the order of the files:\n\n1. `1-site.png`: A site\n2. `2-map.png` : A map',
    'Short description': 'Short.',
    'Search terms': '1. game overlay\n2. wiki',
    'Copyright and trademark info': '© 2026 Someone',
    'Additional license terms': 'Apache License 2.0',
    ...over,
  };
  return '# Store listing: Test\n\n' + Object.entries(s).map(([k, v]) => `## ${k}\n\n${v}\n`).join('\n');
};

test('parseCsv and formatCsv: Partner Center format, round trip', () => {
  const text = '\uFEFFField,ID,en-us\r\nDescription,2,"Line one\n\nsays ""hi"", then"\r\nTitle,4,Plain\r\n,,';
  const rows = parseCsv(text);
  assert.deepEqual(rows, [
    ['Field', 'ID', 'en-us'],
    ['Description', '2', 'Line one\n\nsays "hi", then'],
    ['Title', '4', 'Plain'],
    ['', '', ''],
  ]);
  assert.equal(formatCsv(rows), text);
  assert.throws(() => parseCsv('a,"b'), /unterminated/);
});

test('parseListing: the sections of a listing', () => {
  const l = parseListing(md().replace(/\n/g, '\r\n'));
  assert.equal(l.title, 'Overlay Browser');
  assert.equal(l.description, 'First paragraph.\n\nSECOND\n- a "quoted", item');
  assert.deepEqual(l.features, ['One', 'Two']);
  assert.deepEqual(l.screenshots, [{ file: '1-site.png', caption: 'A site' }, { file: '2-map.png', caption: 'A map' }]);
  assert.deepEqual(l.searchTerms, ['game overlay', 'wiki']);
  assert.equal(l.copyright, '© 2026 Someone');
  assert.throws(() => parseListing(md({ 'Product features': '1. One\n3. Three' })), /expected item 2/);
  assert.throws(() => parseListing(md().replace('## Short description', '## Other')), /missing section "## Short description"/);
});

test('checkListing: the limits of Partner Center', () => {
  assert.deepEqual(checkListing(parseListing(md())), []);
  const long = (n) => 'x'.repeat(n);
  const errors = checkListing(parseListing(md({
    Description: long(LIMITS.description + 1),
    'Product features': Array.from({ length: 21 }, (_, i) => `${i + 1}. f`).join('\n'),
    'Search terms': ['a b c d e f', 'a b c d e f', 'a b c d e f', 'a b c d e f', long(31)].map((t, i) => `${i + 1}. ${t}`).join('\n'),
  })));
  assert.equal(errors.length, 4, errors.join('\n'));
  assert.match(errors.join('\n'), /Description: 10001 characters/);
  assert.match(errors.join('\n'), /Product features: 21/);
  assert.match(errors.join('\n'), /Search term 5: 31 characters/);
  assert.match(errors.join('\n'), /Search terms: 25 words/);
});

test('buildCsv: fills the listing fields, keeps the others, adds a language column', () => {
  const H = ['Field', 'ID', 'Type (Type)', 'default', 'en-us'];
  const rows = [
    H,
    ['Description', '2', 'Text', '', 'old'],
    ['Title', '4', 'Text', '', 'old'],
    ['ReleaseNotes', '3', 'Text', '', 'old'],
    ['ShortDescription', '8', 'Text', '', 'old'],
    ['DevStudio', '9', 'Text', '', 'Someone'],
    ['CopyrightTrademarkInformation', '12', 'Text', '', 'old'],
    ['AdditionalLicenseTerms', '13', 'Text', '', 'old'],
    ...[1, 2, 3].map((n) => [`DesktopScreenshot${n}`, String(99 + n), 'Relative path', '', 'https://old']),
    ...[1, 2, 3].map((n) => [`DesktopScreenshotCaption${n}`, '', 'Text', '', '']),
    ...[1, 2, 3].map((n) => [`Feature${n}`, String(699 + n), 'Text', '', 'old']),
    ...[1, 2, 3].map((n) => [`SearchTerm${n}`, String(899 + n), 'Text', '', 'old']),
    ['', '', '', '', ''],
  ];
  const l = parseListing(md());
  const out = buildCsv(rows, { 'en-US': l, 'zh-CN': { ...l, title: '浏览器' } });
  const value = (name, col) => out.find((r) => r[0] === name)[out[0].indexOf(col)];
  assert.deepEqual(out[0], [...H, 'zh-cn']);
  assert.equal(value('Title', 'en-us'), 'Overlay Browser');
  assert.equal(value('Title', 'zh-cn'), '浏览器');
  assert.equal(value('Description', 'zh-cn'), l.description);
  assert.equal(value('DevStudio', 'zh-cn'), 'Someone');
  assert.equal(value('DesktopScreenshot2', 'zh-cn'), 'screenshots/zh-CN/2-map.png');
  assert.equal(value('DesktopScreenshot3', 'en-us'), '');
  assert.equal(value('DesktopScreenshotCaption1', 'en-us'), 'A site');
  assert.equal(value('Feature3', 'en-us'), '');
  assert.equal(value('SearchTerm1', 'en-us'), 'game overlay');
  assert.deepEqual(out[out.length - 1], ['', '', '', '', '', '']);
  assert.deepEqual(rows[0], H, 'the rows given are not changed');

  assert.throws(() => buildCsv(rows, { 'it-IT': l }), /column "en-us" has no listing/);
  assert.throws(() => buildCsv(rows, { 'en-US': { ...l, features: ['1', '2', '3', '4'] } }), /4 values for Feature/);
});

test('store listings: one per language of the package, within the limits, with their screenshots', () => {
  const listings = readListings();
  const pkg = JSON.parse(fs.readFileSync(path.join(STORE, '..', 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(listings).sort(), [...pkg.build.appx.languages].sort());
  for (const [lang, l] of Object.entries(listings)) {
    assert.deepEqual(checkListing(l), [], lang);
    for (const s of l.screenshots) assert.ok(fs.existsSync(path.join(STORE, 'screenshots', lang, s.file)), `${lang}: ${s.file}`);
  }
});

test('store/listings.csv is up to date with store/listing/ (npm run store-listings)', () => {
  assert.equal(fs.readFileSync(CSV_FILE, 'utf8'), generate());
});

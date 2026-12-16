const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { RELEASES, welcomeContent, isNewerVersion } = require('../../welcome');

const releases = [
  { version: '1.1.0', notes: 'n.1.1' },
  { version: '1.1.1' },   // fixes only
  { version: '1.2.0', notes: 'n.1.2', extras: ['startAtLogin'] },
  { version: '1.3.0', extras: ['startAtLogin', 'other'] },
];
const content = (lastVersion, current, install = false) => welcomeContent({ install, lastVersion, current, releases });

test('welcomeContent: new install, the introduction', () => {
  assert.deepEqual(content(null, '1.2.0', true), { kind: 'install' });
  assert.deepEqual(content('1.0.0', '1.2.0', true), { kind: 'install' });
});

test('welcomeContent: update, the versions in between', () => {
  assert.deepEqual(content('1.0.0', '1.1.1'), { kind: 'update', notes: [{ version: '1.1.0', key: 'n.1.1' }], extras: [] });
  assert.deepEqual(content('1.1.0', '1.2.0'), { kind: 'update', notes: [{ version: '1.2.0', key: 'n.1.2' }], extras: ['startAtLogin'] });
  assert.deepEqual(content('1.0.2', '1.3.0'), {
    kind: 'update',
    notes: [{ version: '1.1.0', key: 'n.1.1' }, { version: '1.2.0', key: 'n.1.2' }],
    extras: ['startAtLogin', 'other'],
  });
  // Preferences of a version that did not save it (1.0): all up to the running one.
  assert.deepEqual(content(null, '1.1.0'), { kind: 'update', notes: [{ version: '1.1.0', key: 'n.1.1' }], extras: [] });
  assert.deepEqual(content('not a version', '1.1.0').kind, 'update');
});

test('welcomeContent: a version with fixes only shows nothing', () => {
  assert.equal(content('1.1.0', '1.1.1'), null);
  assert.equal(content('1.2.0', '1.2.5'), null);
});

test('welcomeContent: same or older version, nothing', () => {
  assert.equal(content('1.2.0', '1.2.0'), null);
  assert.equal(content('1.3.0', '1.2.0'), null);
});

test('welcomeContent: prereleases count as their version', () => {
  // A beta of 1.2 shows what 1.2 has...
  assert.deepEqual(content('1.1.1', '1.2.0-beta.1').notes, [{ version: '1.2.0', key: 'n.1.2' }]);
  assert.deepEqual(content('1.1.1', '1.2.0-dev').notes, [{ version: '1.2.0', key: 'n.1.2' }]);
  // ...which the release, or a later beta, does not show again.
  assert.equal(content('1.2.0-beta.1', '1.2.0'), null);
  assert.equal(content('1.2.0-beta.1', '1.2.0-beta.2'), null);
});

test('welcomeContent: invalid running version, nothing', () => {
  assert.equal(content('1.0.0', 'dev'), null);
});

test('isNewerVersion', () => {
  assert.equal(isNewerVersion('1.1.0', null), true);
  assert.equal(isNewerVersion('1.1.0', 'garbage'), true);
  assert.equal(isNewerVersion('1.1.0', '1.0.3'), true);
  assert.equal(isNewerVersion('1.1.0', '1.1.0-beta.2'), true);
  assert.equal(isNewerVersion('1.1.0', '1.1.0'), false);
  assert.equal(isNewerVersion('1.0.3', '1.1.0'), false);   // downgrade: kept
  assert.equal(isNewerVersion('dev', null), false);
});

test('RELEASES: valid release versions, oldest first, texts in the locales', () => {
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'locales', 'en.json'), 'utf8'));
  let previous = null;
  for (const r of RELEASES) {
    assert.match(r.version, /^\d+\.\d+\.\d+$/, r.version);
    if (previous) assert.ok(isNewerVersion(r.version, previous), `${r.version} after ${previous}`);
    previous = r.version;
    if (r.notes) assert.ok(r.notes in en, `${r.notes} missing in en.json`);
  }
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { FEATURES, RELEASES, welcomeContent, introSteps, isNewerVersion } = require('../../welcome');

const features = [
  { id: 'lists', since: '1.0.0' },
  { id: 'history', since: '1.1.0' },
  { id: 'downloads', since: '1.1.0' },
  { id: 'login', since: '1.2.0' },
];
const releases = [
  { version: '1.1.0', notes: 'n.1.1' },
  { version: '1.1.1' },   // fixes only
  { version: '1.2.0', notes: 'n.1.2', extras: ['startAtLogin'] },
  { version: '1.3.0', extras: ['startAtLogin', 'other'] },
];
const content = (lastVersion, current, install = false) => welcomeContent({ install, lastVersion, current, features, releases });

const notes = (...n) => ({ id: 'notes', notes: n });
// The general step that starts an update.
const updated = (version) => ({ id: 'updated', version });
const intro = [{ id: 'welcome' }, { id: 'lists' }, { id: 'history' }, { id: 'downloads' }, { id: 'login' }];
const install = { kind: 'install', steps: [...intro, { id: 'startAtLogin' }] };

test('welcomeContent: new install, the introduction with every feature, then start at login', () => {
  assert.deepEqual(content(null, '1.2.0', true), install);
  assert.deepEqual(content('1.0.0', '1.2.0', true), install);
});

test('introSteps: the introduction of About, the steps of an install', () => {
  assert.deepEqual(introSteps(features), intro);
  assert.deepEqual(introSteps(), [{ id: 'welcome' }, ...FEATURES.map(({ id }) => ({ id }))]);
  // The install starts with them, then the choices, not in About.
  assert.deepEqual(welcomeContent({ install: true, current: '1.1.0' }).steps, [...introSteps(), { id: 'startAtLogin' }]);
});

test('welcomeContent: the steps that cannot be shown are left out', () => {
  const skip = ['startAtLogin'];
  assert.deepEqual(welcomeContent({ install: true, current: '1.2.0', features, releases, skip }), { kind: 'install', steps: intro });
  assert.deepEqual(welcomeContent({ lastVersion: '1.1.0', current: '1.2.0', features, releases, skip }), {
    kind: 'update', steps: [updated('1.2.0'), { id: 'login', since: '1.2.0' }, notes({ version: '1.2.0', key: 'n.1.2' })],
  });
  // Only what is left out: nothing to show.
  assert.equal(welcomeContent({ lastVersion: '1.2.0', current: '1.3.0', features, releases, skip: ['startAtLogin', 'other'] }), null);
});

test('welcomeContent: start at login asked to who updates from 1.0, not from 1.1', () => {
  const steps = (lastVersion, current) => welcomeContent({ lastVersion, current })?.steps.map((s) => s.id) ?? [];
  assert.ok(steps(null, '1.1.0').includes('startAtLogin'));
  assert.ok(steps('1.0.3', '1.1.0-beta.1').includes('startAtLogin'));
  assert.ok(steps('1.0.3', '1.2.0').includes('startAtLogin'));
  assert.ok(!steps('1.1.0', '1.2.0').includes('startAtLogin'));
  assert.ok(!steps('1.1.0-beta.1', '1.1.0').includes('startAtLogin'));
});

test('welcomeContent: update, the features and highlights of the versions in between', () => {
  // The general step, with the running release; the steps of the
  // features, with their version; then the highlights.
  assert.deepEqual(content('1.0.0', '1.1.1'), {
    kind: 'update',
    steps: [updated('1.1.1'), { id: 'history', since: '1.1.0' }, { id: 'downloads', since: '1.1.0' }, notes({ version: '1.1.0', key: 'n.1.1' })],
  });
  // Then a step per extra content.
  assert.deepEqual(content('1.1.0', '1.2.0'), {
    kind: 'update', steps: [updated('1.2.0'), { id: 'login', since: '1.2.0' }, notes({ version: '1.2.0', key: 'n.1.2' }), { id: 'startAtLogin' }],
  });
  // Several versions: all their features, their highlights in one step,
  // each extra once.
  assert.deepEqual(content('1.0.2', '1.3.0'), {
    kind: 'update',
    steps: [
      updated('1.3.0'), { id: 'history', since: '1.1.0' }, { id: 'downloads', since: '1.1.0' }, { id: 'login', since: '1.2.0' },
      notes({ version: '1.1.0', key: 'n.1.1' }, { version: '1.2.0', key: 'n.1.2' }), { id: 'startAtLogin' }, { id: 'other' },
    ],
  });
  // Extras only.
  assert.deepEqual(content('1.2.0', '1.3.0'), { kind: 'update', steps: [updated('1.3.0'), { id: 'startAtLogin' }, { id: 'other' }] });
  // A feature without highlights.
  assert.deepEqual(welcomeContent({ lastVersion: '1.0.0', current: '1.1.0', features, releases: [] }), {
    kind: 'update', steps: [updated('1.1.0'), { id: 'history', since: '1.1.0' }, { id: 'downloads', since: '1.1.0' }],
  });
  // The release of a prerelease.
  assert.deepEqual(content('1.0.0', '1.1.0-beta.2').steps[0], updated('1.1.0'));
});

test('welcomeContent: preferences without the version last used are of 1.0.x', () => {
  const from10 = content('1.0.0', '1.1.0');
  assert.deepEqual(content(null, '1.1.0'), from10);
  assert.deepEqual(content('not a version', '1.1.0'), from10);
  // The features of 1.0 are not new for them; nor anything for 1.0 itself.
  assert.ok(!from10.steps.some((s) => s.id === 'lists'));
  assert.equal(content(null, '1.0.2'), null);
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
  assert.deepEqual(content('1.1.1', '1.2.0-beta.1').steps[1], { id: 'login', since: '1.2.0' });
  assert.deepEqual(content('1.1.1', '1.2.0-dev').steps[2], notes({ version: '1.2.0', key: 'n.1.2' }));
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

test('RELEASES: valid release versions, oldest first, texts in the locales, a step for each extra', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'locales', 'en.json'), 'utf8'));
  let previous = null;
  for (const r of RELEASES) {
    assert.match(r.version, /^\d+\.\d+\.\d+$/, r.version);
    if (previous) assert.ok(isNewerVersion(r.version, previous), `${r.version} after ${previous}`);
    previous = r.version;
    if (r.notes) assert.ok(r.notes in en, `${r.notes} missing in en.json`);
    for (const id of r.extras ?? []) assert.ok(html.includes(`data-step="${id}"`), `${id}: no section in index.html`);
  }
});

test('FEATURES: valid release versions from 1.0.0, a step each, ids unique', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  assert.equal(new Set(FEATURES.map((f) => f.id)).size, FEATURES.length);
  for (const f of FEATURES) {
    assert.match(f.since, /^\d+\.\d+\.\d+$/, f.id);
    assert.ok(!isNewerVersion('1.0.0', f.since), `${f.id}: before 1.0.0`);
    assert.ok(html.includes(`data-step="${f.id}"`), `${f.id}: no section in index.html`);
  }
});

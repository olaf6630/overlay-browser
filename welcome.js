// Welcome panel (see 'welcome panel' in main.js and index.js): what it
// shows at startup, from the version the preferences were last used with
// (prefs.lastVersion) and the running one.
//
// - New install (no prefs.json): the introduction.
// - Update: the content of the versions in between, if any (none for a
//   version with fixes only): the steps on the features they brought, their
//   smaller highlights.
// - Same version, older one (downgrade): nothing.
//
// The content is a sequence of steps, shown one at a time, each { id }
// plus its data: the page has a section per id (data-step in index.html),
// and moves from one to the next with its buttons.
const { parseVersion, compareVersions } = require('./versions');

// The steps on the app's features, each with the version that brought it
// (a release version, x.y.z, from 1.0.0: the betas before it do not
// count), in the order they are shown. The introduction shows them all; an
// update the ones newer than the version last used, so that whoever
// updates sees, with the same description and picture, every feature they
// do not know yet.
const FEATURES = [
  { id: 'lists', since: '1.0.0' },
  { id: 'browse', since: '1.0.0' },
  { id: 'history', since: '1.1.0' },
  { id: 'downloads', since: '1.1.0' },
  { id: 'positions', since: '1.1.0' },
];

// What else a version shows to who updates to it from an older one, oldest
// first. `notes`: the locale key of its smaller highlights, those without a
// step of their own (a line per item, see renderWelcome in index.js);
// `extras`: other content tied to the version, by name, that the page
// knows how to show (e.g. a choice to ask the users updating from 1.0).
// A version listed here, or in FEATURES, is a release version (x.y.z):
// its prereleases (betas, the development version) show it too, and then
// the release itself no longer does.
const RELEASES = [
  // Start at login: asked after an install too (installSteps).
  { version: '1.1.0', notes: 'welcome.notes.1.1', extras: ['startAtLogin'] },
];

// Preferences without prefs.lastVersion are of 1.0.x, the first release,
// which did not save it.
const FIRST_RELEASE = '1.0.0';

// The introduction, also opened from About: what the app is and how to
// show it, then its features.
const introSteps = (features = FEATURES) => [{ id: 'welcome' }, ...features.map(({ id }) => ({ id }))];
// After an install: the introduction, then what to set up first (steps of
// choices, not in the introduction of About): whether the app starts at
// login.
const installSteps = (features) => [...introSteps(features), { id: 'startAtLogin' }];

// Only the x.y.z numbers: a version and its prereleases are the same here.
function compareCore(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  return 0;
}

// The panel's content, { kind: 'install' | 'update', steps }, or null when
// there is nothing to show. The steps of an update: first a general one
// ({ id: 'updated', version }: the running release, x.y.z), as the
// introduction starts with 'welcome'; then those of the features
// newer than the version last used ({ id, since }: the version that brought
// it, shown with it), then the smaller highlights ({ id: 'notes', notes:
// [{ version, key }] }), then a step per extra content ({ id: name }), once
// even if several versions have it.
// `install`: no preferences yet; `lastVersion`: prefs.lastVersion (null or
// invalid: preferences of 1.0.x, see FIRST_RELEASE); `current`: the
// running version; `skip`: the ids of the steps that cannot be shown here
// (e.g. 'startAtLogin' where the system does not allow it), left out.
function welcomeContent({ install, lastVersion, current, features = FEATURES, releases = RELEASES, skip = [] }) {
  const cur = parseVersion(current);
  if (!cur) return null;
  const shown = (step) => !skip.includes(step.id);
  if (install) return { kind: 'install', steps: installSteps(features).filter(shown) };
  const last = (lastVersion && parseVersion(lastVersion)) || parseVersion(FIRST_RELEASE);
  if (compareCore(last, cur) >= 0) return null;
  const isBetween = (version) => {
    const v = parseVersion(version);
    return v && compareCore(v, last) > 0 && compareCore(v, cur) <= 0;
  };
  const between = releases.filter((r) => isBetween(r.version));
  const notes = between.filter((r) => r.notes).map((r) => ({ version: r.version, key: r.notes }));
  const extras = [...new Set(between.flatMap((r) => r.extras ?? []))];
  const steps = [
    ...features.filter((f) => isBetween(f.since)).map(({ id, since }) => ({ id, since })),
    ...(notes.length ? [{ id: 'notes', notes }] : []),
    ...extras.map((id) => ({ id })),
  ].filter(shown);
  return steps.length ? { kind: 'update', steps: [{ id: 'updated', version: cur.core.join('.') }, ...steps] } : null;
}

// Whether prefs.lastVersion must become the running version: it is missing,
// invalid or older. Never lowered by an older version (a downgrade).
function isNewerVersion(current, lastVersion) {
  const cur = parseVersion(current);
  if (!cur) return false;
  const last = lastVersion ? parseVersion(lastVersion) : null;
  return !last || compareVersions(cur, last) > 0;
}

module.exports = { FEATURES, RELEASES, welcomeContent, introSteps, isNewerVersion };

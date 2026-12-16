// Welcome panel (see 'welcome panel' in main.js and index.js): what it
// shows at startup, from the version the preferences were last used with
// (prefs.lastVersion) and the running one.
//
// - New install (no prefs.json): the introduction.
// - Update: the content of the versions in between, if any (none for a
//   version with fixes only).
// - Same version, older one (downgrade): nothing.
const { parseVersion, compareVersions } = require('./versions');

// What a version shows to who updates to it from an older one, oldest
// first. `notes`: the locale key of its highlights (a line per item, see
// renderWelcome in index.js); `extras`: other content tied to the version,
// by name, that the page knows how to show (e.g. a choice to ask the
// users updating from 1.0). A version listed here is a release version
// (x.y.z): its prereleases (betas, the development version) show it too,
// and then the release itself no longer does.
const RELEASES = [
  { version: '1.1.0', notes: 'welcome.notes.1.1' },
];

// Only the x.y.z numbers: a version and its prereleases are the same here.
function compareCore(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  return 0;
}

// The panel's content: { kind: 'install' }, { kind: 'update', notes:
// [{ version, key }], extras: [name] }, or null when there is nothing to
// show. `install`: no preferences yet; `lastVersion`: prefs.lastVersion
// (null: preferences of a version that did not save it, 1.0 or older);
// `current`: the running version.
function welcomeContent({ install, lastVersion, current, releases = RELEASES }) {
  const cur = parseVersion(current);
  if (!cur) return null;
  if (install) return { kind: 'install' };
  const last = lastVersion ? parseVersion(lastVersion) : null;
  if (last && compareCore(last, cur) >= 0) return null;
  const between = releases.filter((r) => {
    const v = parseVersion(r.version);
    return v && (!last || compareCore(v, last) > 0) && compareCore(v, cur) <= 0;
  });
  const notes = between.filter((r) => r.notes).map((r) => ({ version: r.version, key: r.notes }));
  const extras = [...new Set(between.flatMap((r) => r.extras ?? []))];
  return notes.length || extras.length ? { kind: 'update', notes, extras } : null;
}

// Whether prefs.lastVersion must become the running version: it is missing,
// invalid or older. Never lowered by an older version (a downgrade).
function isNewerVersion(current, lastVersion) {
  const cur = parseVersion(current);
  if (!cur) return false;
  const last = lastVersion ? parseVersion(lastVersion) : null;
  return !last || compareVersions(cur, last) > 0;
}

module.exports = { RELEASES, welcomeContent, isNewerVersion };

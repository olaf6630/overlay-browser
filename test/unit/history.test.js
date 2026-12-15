const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_ENTRIES, HISTORY_VERSION, MAX_DESCRIPTION, historyKey, listMatch, recordVisit, updateTitle, pruneHistory, loadHistory,
  historyFile, cleanDescription, updateDescription, historyHost, ofHost, removeEntry, removeHost, pruneIcons, setIcon,
  normalizeText, groupHistory, visitAge, loadIcons,
} = require('../../history');

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 15);
const GAME = { exe: 'game' };

test('historyKey: http(s) addresses only, the same page whatever the fragment', () => {
  assert.equal(historyKey('https://a.example/wiki#top'), historyKey('https://a.example/wiki'));
  assert.equal(historyKey('http://www.a.example/wiki/'), historyKey('https://a.example/wiki'));
  assert.notEqual(historyKey('https://a.example/wiki?p=1'), historyKey('https://a.example/wiki?p=2'));
  for (const url of ['about:blank', 'file:///c:/x.html', 'data:text/html,x', 'javascript:1', '', null, 42]) {
    assert.equal(historyKey(url), null, String(url));
  }
  assert.equal(historyKey('https://a.example/' + 'x'.repeat(5000)), null);
});

test('listMatch: the key of a list as in prefs.lists', () => {
  assert.equal(listMatch(null), null);
  assert.deepEqual(listMatch({ exe: 'game' }), { exe: 'game' });
  assert.deepEqual(listMatch({ title: 'Window' }), { title: 'Window' });
  for (const bad of [undefined, 'game', {}, { exe: '' }, { exe: 1 }, { exe: 'a', title: 'b' }, { name: 'x' }]) {
    assert.equal(listMatch(bad), undefined, JSON.stringify(bad));
  }
});

test('recordVisit: one entry per page, with the last address, time and visit count', () => {
  const h = [];
  recordVisit(h, { url: 'https://a.example/wiki#intro', list: GAME, time: NOW - 1000 });
  assert.deepEqual(h, [{ url: 'https://a.example/wiki', title: '', lastVisit: NOW - 1000, visits: 1, lists: [GAME] }]);
  recordVisit(h, { url: 'https://www.a.example/wiki/', list: GAME, time: NOW, title: ' Wiki ' });
  assert.equal(h.length, 1);
  assert.deepEqual(h[0], { url: 'https://www.a.example/wiki/', title: 'Wiki', lastVisit: NOW, visits: 2, lists: [GAME] });
  // A visit without a title keeps the one known.
  recordVisit(h, { url: 'https://a.example/other', list: GAME, time: NOW });
  recordVisit(h, { url: 'https://www.a.example/wiki/', list: GAME, time: NOW });
  assert.equal(h[0].title, 'Wiki');
  assert.equal(h.length, 2);
});

test('recordVisit: the same page again (only the fragment changed) does not count', () => {
  const h = [];
  recordVisit(h, { url: 'https://a.example/wiki', list: null, time: NOW - 10 });
  recordVisit(h, { url: 'https://a.example/wiki#part', list: null, time: NOW, count: false });
  assert.equal(h[0].visits, 1);
  assert.equal(h[0].lastVisit, NOW);
  // Another address of the page, not counted by the page: counted.
  recordVisit(h, { url: 'https://www.a.example/wiki', list: null, time: NOW, count: false });
  assert.equal(h[0].visits, 2);
});

test('recordVisit: every list the page was visited from is kept, once', () => {
  const h = [];
  recordVisit(h, { url: 'https://a.example/', list: GAME, time: NOW });
  recordVisit(h, { url: 'https://a.example/', list: null, time: NOW });
  recordVisit(h, { url: 'https://a.example/', list: { exe: 'game' }, time: NOW });
  recordVisit(h, { url: 'https://a.example/', list: { title: 'Editor' }, time: NOW });
  assert.deepEqual(h[0].lists, [GAME, null, { title: 'Editor' }]);
});

test('recordVisit: addresses and lists not recorded', () => {
  const h = [];
  assert.equal(recordVisit(h, { url: 'about:blank', list: null, time: NOW }), null);
  assert.equal(recordVisit(h, { url: 'https://a.example/', list: 'game', time: NOW }), null);
  assert.equal(recordVisit(h, { url: 'https://a.example/', list: undefined, time: NOW }), null);
  assert.deepEqual(h, []);
});

test('updateTitle: the entry of the page at that address takes the title', () => {
  const h = [];
  recordVisit(h, { url: 'https://a.example/wiki', list: null, time: NOW });
  assert.equal(updateTitle(h, 'https://a.example/wiki#x', 'Wiki'), true);
  assert.equal(h[0].title, 'Wiki');
  assert.equal(updateTitle(h, 'https://a.example/wiki', 'Wiki'), false);
  assert.equal(updateTitle(h, 'https://a.example/other', 'Other'), false);
  assert.equal(updateTitle(h, 'https://a.example/wiki', '  '), false);
  assert.equal(updateTitle(h, 'https://a.example/wiki', 'x'.repeat(1000)), true);
  assert.equal(h[0].title.length, 500);
});

test('pruneHistory: visits older than the age limit dropped, the most recent first', () => {
  const entry = (url, age) => ({ url, title: '', lastVisit: NOW - age, visits: 1, lists: [null] });
  const h = [entry('https://a.example/old', 31 * DAY), entry('https://a.example/new', DAY), entry('https://a.example/mid', 29 * DAY)];
  assert.deepEqual(pruneHistory(h, { now: NOW, days: 30 }).map((e) => e.url), ['https://a.example/new', 'https://a.example/mid']);
  assert.equal(pruneHistory(h, { now: NOW, days: 90 }).length, 3);
  assert.equal(pruneHistory(h, { now: NOW, days: 7 }).length, 1);
});

test('pruneHistory: at most the maximum number of entries, the least recent dropped', () => {
  const h = Array.from({ length: MAX_ENTRIES + 10 }, (_, i) => ({ url: `https://a.example/${i}`, title: '', lastVisit: NOW - i, visits: 1, lists: [] }));
  const kept = pruneHistory(h, { now: NOW, days: 365 });
  assert.equal(kept.length, MAX_ENTRIES);
  assert.equal(kept.at(-1).url, `https://a.example/${MAX_ENTRIES - 1}`);
  assert.equal(pruneHistory(h, { now: NOW, days: 365, max: 2 }).length, 2);
});

test('loadHistory: valid entries only, within the limits, one per page', () => {
  const data = {
    version: HISTORY_VERSION,
    entries: [
      { url: 'https://a.example/wiki#x', title: 'Wiki', lastVisit: NOW - DAY, visits: 3, lists: [GAME, null, GAME, 'bad'] },
      { url: 'https://www.a.example/wiki', title: 'Older', lastVisit: NOW - 2 * DAY, visits: 1, lists: [] },
      { url: 'https://a.example/old', title: 'Old', lastVisit: NOW - 100 * DAY, visits: 1, lists: [] },
      { url: 'javascript:alert(1)', lastVisit: NOW },
      { url: 'https://a.example/no-time', title: 'x' },
      { url: 'https://a.example/bad-fields', title: 7, lastVisit: NOW - 10, visits: -2, lists: 'x' },
      null, 'garbage',
    ],
  };
  assert.deepEqual(loadHistory(data, { now: NOW, days: 90 }), [
    { url: 'https://a.example/bad-fields', title: '', lastVisit: NOW - 10, visits: 1, lists: [] },
    { url: 'https://a.example/wiki', title: 'Wiki', lastVisit: NOW - DAY, visits: 3, lists: [GAME, null] },
  ]);
  for (const bad of [null, undefined, 'x', {}, { entries: 'x' }]) assert.deepEqual(loadHistory(bad, { now: NOW, days: 90 }), []);
});

test('historyFile: the content saved, read back the same', () => {
  const h = [];
  recordVisit(h, { url: 'https://a.example/', list: GAME, time: NOW, title: 'A' });
  updateDescription(h, 'https://a.example/', 'About A');
  const icons = { 'a.example': ICON };
  const saved = JSON.parse(JSON.stringify(historyFile(h, icons)));
  assert.equal(saved.version, HISTORY_VERSION);
  const loaded = loadHistory(saved, { now: NOW, days: 90 });
  assert.deepEqual(loaded, h);
  assert.equal(loaded[0].description, 'About A');
  assert.deepEqual(loadIcons(saved, loaded), icons);
});

const ICON = 'data:image/png;base64,iVBORw0KGgo=';

test('cleanDescription: strings only, whitespace collapsed, cut', () => {
  assert.equal(cleanDescription('  A  wiki\n\tabout   games '), 'A wiki about games');
  assert.equal(cleanDescription('x'.repeat(1000)).length, MAX_DESCRIPTION);
  // Not cut in the middle of a character made of two code units.
  assert.equal(cleanDescription('😀'.repeat(400)), '😀'.repeat(MAX_DESCRIPTION));
  for (const bad of [null, undefined, 42, {}, ['a'], { toString: () => 'x' }]) assert.equal(cleanDescription(bad), '');
});

test('updateDescription: the entry of the page takes it, an empty one removes it', () => {
  const h = [];
  recordVisit(h, { url: 'https://a.example/wiki', list: GAME, time: NOW });
  assert.equal(updateDescription(h, 'https://www.a.example/wiki#x', ' The wiki '), true);
  assert.equal(h[0].description, 'The wiki');
  assert.equal(updateDescription(h, 'https://a.example/wiki', 'The wiki'), false);
  assert.equal(updateDescription(h, 'https://a.example/other', 'Other'), false);
  assert.equal(updateDescription(h, 'https://a.example/wiki', { not: 'a string' }), true);
  assert.equal('description' in h[0], false);
});

test('historyHost: the host with the port, without "www.", not the domain', () => {
  assert.equal(historyHost('https://www.example.com/a'), 'example.com');
  assert.equal(historyHost('http://eldenring.fandom.com/wiki/x'), 'eldenring.fandom.com');
  assert.equal(historyHost('http://127.0.0.1:8080/x'), '127.0.0.1:8080');
  for (const bad of ['about:blank', 'file:///x', 'nonsense', '']) assert.equal(historyHost(bad), '');
});

test('removeEntry, removeHost: the entry of a page, all those of a host', () => {
  const h = [];
  for (const url of ['https://a.example/1', 'https://www.a.example/2', 'https://b.a.example/3', 'https://c.example/4']) {
    recordVisit(h, { url, list: GAME, time: NOW });
  }
  assert.equal(removeEntry(h, 'https://www.c.example/4#x'), true);
  assert.equal(removeEntry(h, 'https://c.example/4'), false);
  assert.equal(removeHost(h, 'a.example'), 2);
  assert.deepEqual(h.map((e) => e.url), ['https://b.a.example/3']);
  assert.equal(removeHost(h, ''), 0);
  assert.deepEqual(ofHost(h, 'b.a.example').length, 1);
});

test('setIcon, pruneIcons: one favicon per host of the history, dropped with its last entry', () => {
  const h = [];
  recordVisit(h, { url: 'https://www.a.example/1', list: GAME, time: NOW });
  const icons = {};
  assert.equal(setIcon(icons, h, 'https://a.example/other', ICON), true);
  assert.deepEqual(icons, { 'a.example': ICON });
  assert.equal(setIcon(icons, h, 'https://a.example/1', ICON), false);
  assert.equal(setIcon(icons, h, 'https://b.example/', ICON), false);   // no entry of the host
  for (const bad of ['https://a.example/icon.png', 'data:text/html,x', 'data:image/svg+xml,' + 'x'.repeat(500000), 42]) {
    assert.equal(setIcon(icons, h, 'https://a.example/1', bad), false, String(bad).slice(0, 40));
  }
  assert.deepEqual(pruneIcons({ 'a.example': ICON, 'b.example': ICON, 'c.example': 'javascript:x' }, h), { 'a.example': ICON });
  removeHost(h, 'a.example');
  assert.deepEqual(pruneIcons(icons, h), {});
  for (const bad of [null, undefined, 'x']) assert.deepEqual(pruneIcons(bad, h), {});
});

test('normalizeText: lowercase, accents removed', () => {
  assert.equal(normalizeText('Élden Ríng ÇÀ'), 'elden ring ca');
  assert.equal(normalizeText(null), '');
});

// Entries for the grouping tests: { url, title, description, lastVisit, lists }.
const entry = (url, minutesAgo, extra = {}) => ({ url, title: '', lastVisit: NOW - minutesAgo * 60000, visits: 1, lists: [GAME], ...extra });

test('groupHistory: by host, groups and pages by their last visit, the most recent first', () => {
  const h = [
    entry('https://a.example/1', 30),
    entry('https://www.b.example/1', 10),
    entry('https://a.example/2', 5),
    entry('https://eldenring.fandom.com/wiki', 20),
    entry('https://b.example/2', 40),
  ];
  const groups = groupHistory(h);
  assert.deepEqual(groups.map((g) => [g.host, g.lastVisit, g.entries.map((e) => e.url)]), [
    ['a.example', NOW - 5 * 60000, ['https://a.example/2', 'https://a.example/1']],
    ['b.example', NOW - 10 * 60000, ['https://www.b.example/1', 'https://b.example/2']],
    ['eldenring.fandom.com', NOW - 20 * 60000, ['https://eldenring.fandom.com/wiki']],
  ]);
  assert.deepEqual(groupHistory([]), []);
});

test('groupHistory: filter by list', () => {
  const OTHER = { title: 'Window' };
  const h = [
    entry('https://a.example/1', 1, { lists: [GAME] }),
    entry('https://a.example/2', 2, { lists: [OTHER, null] }),
    entry('https://b.example/1', 3, { lists: [null] }),
  ];
  const urls = (list) => groupHistory(h, { list }).flatMap((g) => g.entries.map((e) => e.url));
  assert.deepEqual(urls(undefined), ['https://a.example/1', 'https://a.example/2', 'https://b.example/1']);
  assert.deepEqual(urls(GAME), ['https://a.example/1']);
  assert.deepEqual(urls(null), ['https://a.example/2', 'https://b.example/1']);
  assert.deepEqual(urls({ title: 'Window' }), ['https://a.example/2']);
  assert.deepEqual(urls({ exe: 'none' }), []);
});

test('groupHistory: search in host, address, title and description, every word, case and accents ignored', () => {
  const h = [
    entry('https://wiki.example/Malenia', 1, { title: 'Malenia, Blade of Miquella' }),
    entry('https://wiki.example/Radahn', 2, { title: 'Starscourge Radahn', description: 'A demigod boss fought in Caelid' }),
    entry('https://wiki.example/Items', 3, { title: 'Items' }),
    entry('https://other.example/Épée', 4, { title: 'Épée longue' }),
    entry('https://bosses.example/list', 5, { title: 'List' }),
  ];
  const found = (query) => groupHistory(h, { query }).map((g) => [g.host, g.hostMatch, g.entries.map((e) => e.title)]);
  assert.deepEqual(found('MALENIA'), [['wiki.example', false, ['Malenia, Blade of Miquella']]]);
  assert.deepEqual(found('caelid boss'), [['wiki.example', false, ['Starscourge Radahn']]]);
  assert.deepEqual(found('epee'), [['other.example', false, ['Épée longue']]]);
  assert.deepEqual(found('wiki radahn'), [['wiki.example', false, ['Starscourge Radahn']]]);   // host and title
  assert.deepEqual(found('Items'), [['wiki.example', false, ['Items']]]);                       // address and title
  // A host matching every word: all its pages.
  assert.deepEqual(found('wiki.example'), [['wiki.example', true, ['Malenia, Blade of Miquella', 'Starscourge Radahn', 'Items']]]);
  assert.deepEqual(found('boss'), [
    ['wiki.example', false, ['Starscourge Radahn']],
    ['bosses.example', true, ['List']],
  ]);
  assert.deepEqual(found('nothing here'), []);
  assert.equal(groupHistory(h, { query: '   ' }).length, 3);
  // The search and the list together.
  assert.deepEqual(groupHistory(h, { query: 'malenia', list: null }), []);
});

test('visitAge: minutes or hours ago for today, null for an earlier day or the future', () => {
  const noon = new Date(2026, 11, 15, 12, 0).getTime();
  assert.deepEqual(visitAge(noon - 30000, noon), { minutes: 0 });
  assert.deepEqual(visitAge(noon - 5 * 60000, noon), { minutes: 5 });
  assert.deepEqual(visitAge(noon - 61 * 60000, noon), { hours: 1 });
  assert.deepEqual(visitAge(new Date(2026, 11, 15, 0, 0).getTime(), noon), { hours: 12 });
  assert.equal(visitAge(new Date(2026, 11, 14, 23, 59).getTime(), noon), null);
  assert.equal(visitAge(noon + 60000, noon), null);
});

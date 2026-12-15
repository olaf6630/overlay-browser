const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_ENTRIES, HISTORY_VERSION, historyKey, listMatch, recordVisit, updateTitle, pruneHistory, loadHistory, historyFile,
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
  const saved = JSON.parse(JSON.stringify(historyFile(h)));
  assert.equal(saved.version, HISTORY_VERSION);
  assert.deepEqual(loadHistory(saved, { now: NOW, days: 90 }), h);
});

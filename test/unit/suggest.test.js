const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  SITES_MAX, HISTORY_MAX, queryWords, displayUrl, hostOf, matchTier, highlights, frecency,
  searchHistory, suggest, inlineCompletion,
} = require('../../suggest');

const DAY = 86400000;

test('queryWords: lowercase words; scheme and "www." dropped from a single word', () => {
  assert.deepEqual(queryWords('  Wiki  Game '), ['wiki', 'game']);
  assert.deepEqual(queryWords('HTTPS://www.Example.com/a'), ['example.com/a']);
  assert.deepEqual(queryWords('www.'), []);
  assert.deepEqual(queryWords(''), []);
  assert.deepEqual(queryWords(null), []);
  // With spaces the words are kept as typed.
  assert.deepEqual(queryWords('www.a b'), ['www.a', 'b']);
});

test('displayUrl: without http(s)://, final "/" of a bare host, escapes decoded', () => {
  assert.equal(displayUrl('https://example.com/'), 'example.com');
  assert.equal(displayUrl('http://example.com/a/'), 'example.com/a/');
  assert.equal(displayUrl('https://example.com/caf%C3%A9?q=1'), 'example.com/café?q=1');
  assert.equal(displayUrl('https://example.com/%E0%A4%A'), 'example.com/%E0%A4%A');
});

test('hostOf: host and port without "www.", only http(s)', () => {
  assert.equal(hostOf('https://www.Example.com:8080/a'), 'example.com:8080');
  assert.equal(hostOf('ftp://example.com/'), '');
  assert.equal(hostOf('not an address'), '');
});

test('matchTier: every word in the title or the address; host start, word start, elsewhere', () => {
  const wiki = { url: 'https://www.wikipedia.org/wiki/Main', title: 'Wikipedia, the free encyclopedia' };
  assert.equal(matchTier(wiki, ['wiki']), 0);
  assert.equal(matchTier(wiki, ['free', 'encyc']), 1);
  assert.equal(matchTier(wiki, ['main']), 1);
  assert.equal(matchTier(wiki, ['pedia']), 2);
  assert.equal(matchTier(wiki, ['wiki', 'missing']), null);
  assert.equal(matchTier(wiki, []), null);
  // Title missing: the address alone.
  assert.equal(matchTier({ url: 'https://example.com/' }, ['exa']), 0);
});

test('highlights: occurrences of the words, merged and sorted', () => {
  assert.deepEqual(highlights('Wiki of the wiki', ['wiki']), [[0, 4], [12, 16]]);
  assert.deepEqual(highlights('abcdef', ['cd', 'bc']), [[1, 4]]);
  assert.deepEqual(highlights('abc', ['x']), []);
  assert.deepEqual(highlights('', ['a']), []);
});

test('frecency: visits weighted by how recent the last one is', () => {
  const now = 100 * DAY;
  assert.equal(frecency({ visits: 4, lastVisit: now - DAY }, now), 4);
  assert.ok(frecency({ visits: 4, lastVisit: now - 20 * DAY }, now) < 4);
  assert.ok(frecency({ visits: 10, lastVisit: now - 95 * DAY }, now) < frecency({ visits: 2, lastVisit: now }, now));
});

test('searchHistory: matching entries, best match then frecency, at most the limit', () => {
  const now = 100 * DAY;
  const entry = (url, title, visits, age) => ({ url, title, visits, lastVisit: now - age * DAY, lists: [null] });
  const entries = [
    entry('https://other.example/wiki', 'Some wiki', 50, 1),
    entry('https://wiki.example/a', 'A', 1, 1),
    entry('https://wiki.example/b', 'B', 5, 1),
    entry('https://unrelated.example/', 'Unrelated', 100, 1),
  ];
  assert.deepEqual(searchHistory(entries, 'wiki', { now }).map((e) => e.url),
    ['https://wiki.example/b', 'https://wiki.example/a', 'https://other.example/wiki']);
  assert.deepEqual(searchHistory(entries, 'wiki', { now, limit: 1 }), [{ url: 'https://wiki.example/b', title: 'B' }]);
  assert.deepEqual(searchHistory(entries, '  ', { now }), []);
});

test('suggest: current list first, then the other lists, then the history without the same pages', () => {
  const sites = [
    { url: 'https://other.example/wiki', title: 'Other wiki', current: false },
    { url: 'https://wiki.example/', title: 'Game wiki', current: true },
    { url: 'https://calc.example/', title: 'Calculator', current: true },
  ];
  const history = [
    { url: 'http://www.wiki.example', title: 'Game wiki' },        // the same page as a site
    { url: 'https://wiki.example/page', title: 'A page' },
    { url: 'https://nowiki.example/', title: 'Nothing' },
  ];
  const res = suggest('wiki', { sites, history });
  assert.deepEqual(res.sites.map((s) => s.url), ['https://wiki.example/', 'https://other.example/wiki']);
  assert.deepEqual(res.history.map((h) => h.url), ['https://wiki.example/page', 'https://nowiki.example/']);
  assert.deepEqual(suggest('', { sites, history }), { sites: [], history: [] });
  // Hidden pages: neither as a site nor from the history.
  const hidden = suggest('wiki', { sites, history, hide: ['https://www.wiki.example'] });
  assert.deepEqual(hidden.sites.map((s) => s.url), ['https://other.example/wiki']);
  assert.deepEqual(hidden.history.map((h) => h.url), ['https://wiki.example/page', 'https://nowiki.example/']);
});

test('suggest: the same page in two lists once; at most SITES_MAX and HISTORY_MAX', () => {
  const sites = [
    { url: 'https://wiki.example/', title: 'Wiki', current: true },
    { url: 'https://www.wiki.example', title: 'Wiki copy', current: false },
    ...Array.from({ length: 10 }, (_, i) => ({ url: `https://wiki${i}.example/`, title: `W${i}`, current: false })),
  ];
  const history = Array.from({ length: 10 }, (_, i) => ({ url: `https://h.example/wiki/${i}`, title: '' }));
  const res = suggest('wiki', { sites, history });
  assert.equal(res.sites.length, SITES_MAX);
  assert.equal(res.sites.filter((s) => hostOf(s.url) === 'wiki.example').length, 1);
  assert.equal(res.sites[0].title, 'Wiki');
  assert.equal(res.history.length, HISTORY_MAX);
});

test('inlineCompletion: rest of the first host the text starts, ignoring scheme and "www."', () => {
  const urls = ['https://example.com/a', 'https://www.wikipedia.org/wiki/X', 'https://wiki.example/'];
  assert.equal(inlineCompletion('wik', urls), 'ipedia.org');
  assert.equal(inlineCompletion('Wik', urls), 'ipedia.org');
  assert.equal(inlineCompletion('https://www.wik', urls), 'ipedia.org');
  assert.equal(inlineCompletion('wiki.e', urls), 'xample');
  // Nothing: the whole host typed, a path, spaces, no host starting so.
  assert.equal(inlineCompletion('example.com', urls), '');
  assert.equal(inlineCompletion('example.com/', urls), '');
  assert.equal(inlineCompletion('wik i', urls), '');
  assert.equal(inlineCompletion('pedia', urls), '');
  assert.equal(inlineCompletion('www.', urls), '');
  assert.equal(inlineCompletion('', urls), '');
});

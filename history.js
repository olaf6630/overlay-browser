// Browsing history: the pages visited in the site tabs and in the Browse
// tab (not the popups), kept by main.js in history.json. Used by main.js;
// the page sends the visits and the titles (see 'history' in index.js).
//
// One entry per address: { url, title, lastVisit, visits, lists }.
// - The address is the page's without the fragment; two addresses that are
//   the same page as pageMatch sees it (urls.js pageKey: http/https,
//   "www.", final "/", fragment ignored) share the entry, which keeps the
//   last one visited.
// - `title`: the page's title ('' until the page reports one).
// - `lastVisit`: time of the last visit (ms); `visits`: how many.
// - `lists`: the lists the address was visited from, by the key of the
//   list as in prefs.lists (its `match`: { exe }, { title }, or null for
//   the general list). The entry of a deleted list keeps it.

const { pageKey } = require('./urls');

const HISTORY_VERSION = 1;    // format of history.json, saved in it as `version`
const MAX_ENTRIES = 3000;     // the least recent beyond it are dropped
const MAX_URL = 4096;         // longer addresses are not recorded
const MAX_TITLE = 500;        // longer titles are cut
const DAY = 86400000;

const isHistoryUrl = (url) => typeof url === 'string' && url.length <= MAX_URL && /^https?:\/\//i.test(url);

// The entry key of an address, null if it is not recorded.
const historyKey = (url) => (isHistoryUrl(url) ? pageKey(url) : null);

// The key of an entry, kept until its address changes (the history is
// searched at every visit).
const keys = new WeakMap();   // entry -> { url, key }
function entryKey(entry) {
  const k = keys.get(entry);
  if (k?.url === entry.url) return k.key;
  const key = pageKey(entry.url);
  keys.set(entry, { url: entry.url, key });
  return key;
}
const findEntry = (entries, key) => entries.find((e) => entryKey(e) === key);

// The address as recorded: without the fragment.
function withoutFragment(url) {
  const i = url.indexOf('#');
  return i < 0 ? url : url.slice(0, i);
}

// The key of a list as recorded ({ exe }, { title } or null), or undefined
// if `match` is not one.
function listMatch(match) {
  if (match === null) return null;
  if (match && typeof match === 'object') {
    const keys = Object.keys(match);
    if (keys.length === 1 && typeof match.exe === 'string' && match.exe) return { exe: match.exe };
    if (keys.length === 1 && typeof match.title === 'string' && match.title) return { title: match.title };
  }
  return undefined;
}

const sameList = (a, b) => (a?.exe ?? null) === (b?.exe ?? null) && (a?.title ?? null) === (b?.title ?? null);

const cleanTitle = (title) => (typeof title === 'string' ? title.trim().slice(0, MAX_TITLE) : '');

// Records a visit of `url` from the list `list` at `time`, in place.
// `count`: whether it counts as a visit (false: the same page again, e.g.
// only its fragment changed). `title`: the page's title if known, kept
// otherwise. Returns the entry, null if the address is not recorded.
function recordVisit(entries, { url, list, time, title, count = true }) {
  const key = historyKey(url);
  const match = listMatch(list);
  if (!key || match === undefined) return null;
  let entry = findEntry(entries, key);
  if (!entry) {
    entry = { url: '', title: '', lastVisit: 0, visits: 0, lists: [] };
    entries.push(entry);
  } else if (!count && entry.url !== withoutFragment(url)) {
    count = true;   // another address of the same page
  }
  entry.url = withoutFragment(url);
  entry.lastVisit = Math.max(entry.lastVisit, time);
  if (count || !entry.visits) entry.visits++;
  if (cleanTitle(title)) entry.title = cleanTitle(title);
  if (!entry.lists.some((l) => sameList(l, match))) entry.lists.push(match);
  return entry;
}

// The page at `url` reported its title: the entry of that address takes
// it. Returns true if an entry changed.
function updateTitle(entries, url, title) {
  const key = historyKey(url);
  const clean = cleanTitle(title);
  if (!key || !clean) return false;
  const entry = findEntry(entries, key);
  if (!entry || entry.title === clean) return false;
  entry.title = clean;
  return true;
}

// The entries within the limits: visited in the last `days` days, at most
// `max`, the most recent first. Returns a new array.
function pruneHistory(entries, { now, days, max = MAX_ENTRIES }) {
  const since = now - days * DAY;
  return entries.filter((e) => e.lastVisit >= since)
    .sort((a, b) => b.lastVisit - a.lastVisit)
    .slice(0, max);
}

// The entries of history.json (its parsed content), valid ones only, within
// the limits; an entry of the same page as a more recent one is dropped.
function loadHistory(data, limits) {
  const raw = data && typeof data === 'object' && Array.isArray(data.entries) ? data.entries : [];
  const valid = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || !isHistoryUrl(e.url)) continue;
    if (!Number.isFinite(e.lastVisit) || e.lastVisit <= 0) continue;
    const lists = Array.isArray(e.lists) ? e.lists.map(listMatch).filter((l) => l !== undefined) : [];
    valid.push({
      url: withoutFragment(e.url),
      title: cleanTitle(e.title),
      lastVisit: e.lastVisit,
      visits: Number.isInteger(e.visits) && e.visits > 0 ? e.visits : 1,
      lists: lists.filter((l, i) => lists.findIndex((m) => sameList(m, l)) === i),
    });
  }
  const seen = new Set();
  return pruneHistory(valid, limits).filter((e) => {
    const key = entryKey(e);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The content of history.json.
const historyFile = (entries) => ({ version: HISTORY_VERSION, entries });

module.exports = {
  HISTORY_VERSION, MAX_ENTRIES, isHistoryUrl, historyKey, listMatch, sameList,
  recordVisit, updateTitle, pruneHistory, loadHistory, historyFile,
};

// Browsing history: the pages visited in the site tabs and in the Browse
// tab (not the popups), kept by main.js in history.json. Shared by main.js,
// the page (index.html, loaded with a <script>: window.OverlayHistory: the
// History page groups and searches the entries there) and the unit tests
// (require); the page sends the visits, titles, descriptions and favicons
// (see 'history' in index.js).
//
// One entry per address: { url, title, description, lastVisit, visits, lists }.
// - The address is the page's without the fragment; two addresses that are
//   the same page as pageMatch sees it (urls.js pageKey: http/https,
//   "www.", final "/", fragment ignored) share the entry, which keeps the
//   last one visited.
// - `title`: the page's title ('' until the page reports one).
// - `description`: the page's meta description, only when it has one
//   (read from the page: untrusted, see cleanDescription).
// - `lastVisit`: time of the last visit (ms); `visits`: how many.
// - `lists`: the lists the address was visited from, by the key of the
//   list as in prefs.lists (its `match`: { exe }, { title }, or null for
//   the general list). The entry of a deleted list keeps it.
//
// The favicons: one per host (historyHost), { host: data: URL }, kept while
// the history has an entry of that host.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./urls'));
  else root.OverlayHistory = factory(root.OverlayUrls);
}(this, ({ pageKey }) => {

  const HISTORY_VERSION = 1;    // format of history.json, saved in it as `version`
  const MAX_ENTRIES = 3000;     // the least recent beyond it are dropped
  const MAX_URL = 4096;         // longer addresses are not recorded
  const MAX_TITLE = 500;        // longer titles are cut
  const MAX_DESCRIPTION = 300;  // longer descriptions are cut
  const MAX_ICON = 400000;      // longer favicons (data: URLs) are not kept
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

  // The meta description read from a page (executeJavaScript in the site's
  // page, which controls the result): kept only if it is a string,
  // whitespace collapsed, cut to MAX_DESCRIPTION characters.
  const cleanDescription = (text) => (typeof text === 'string'
    ? [...text.replace(/\s+/g, ' ').trim()].slice(0, MAX_DESCRIPTION).join('') : '');

  // The page at `url` has this description: the entry of that address takes
  // it ('' removes it). Returns true if an entry changed.
  function updateDescription(entries, url, text) {
    const key = historyKey(url);
    if (!key) return false;
    const entry = findEntry(entries, key);
    if (!entry) return false;
    const clean = cleanDescription(text);
    if ((entry.description ?? '') === clean) return false;
    if (clean) entry.description = clean; else delete entry.description;
    return true;
  }

  // The host of an address as the history groups it: with the port, without
  // "www." (as sameHost in urls.js), '' if not http(s). Not the registrable
  // domain: every wiki of a hosting service would end up in one group.
  function historyHost(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.host.replace(/^www\./, '') : '';
    } catch { return ''; }
  }

  // The host of an entry, kept until its address changes.
  const hosts = new WeakMap();   // entry -> { url, host }
  function entryHost(entry) {
    const h = hosts.get(entry);
    if (h?.url === entry.url) return h.host;
    const host = historyHost(entry.url);
    hosts.set(entry, { url: entry.url, host });
    return host;
  }

  // The entries of a host. `host` as historyHost gives it.
  const ofHost = (entries, host) => entries.filter((e) => entryHost(e) === host);

  // Removes the entry of the page at `url`, in place. Returns true if there was one.
  function removeEntry(entries, url) {
    const key = historyKey(url);
    const at = key ? entries.findIndex((e) => entryKey(e) === key) : -1;
    if (at < 0) return false;
    entries.splice(at, 1);
    return true;
  }

  // Removes all the entries of a host, in place. Returns how many.
  function removeHost(entries, host) {
    let count = 0;
    for (let i = entries.length - 1; i >= 0; i--) {
      if (host && entryHost(entries[i]) === host) { entries.splice(i, 1); count++; }
    }
    return count;
  }

  const isIcon = (icon) => typeof icon === 'string' && icon.length <= MAX_ICON && /^data:image\/[\w.+-]+[;,]/i.test(icon);

  // The favicons of the hosts the history has entries of (valid ones only):
  // the others are dropped with the last entry of their host. Returns a new
  // object.
  function pruneIcons(icons, entries) {
    const hostsKept = new Set(entries.map(entryHost));
    const result = {};
    if (!icons || typeof icons !== 'object') return result;
    for (const [host, icon] of Object.entries(icons)) if (hostsKept.has(host) && isIcon(icon)) result[host] = icon;
    return result;
  }

  // Gives the host of `url` the favicon `icon` (a data: URL), in place, if
  // the history has an entry of that host. Returns true if it changed.
  function setIcon(icons, entries, url, icon) {
    const host = historyHost(url);
    if (!host || !isIcon(icon) || icons[host] === icon || !entries.some((e) => entryHost(e) === host)) return false;
    icons[host] = icon;
    return true;
  }

  // ----- History page: grouping, search, filter by list -----

  // Text as matched by the search: lowercase, without accents (NFD without
  // the combining marks).
  const normalizeText = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  // The words of a query, normalized.
  const searchWords = (query) => normalizeText(query).split(/\s+/).filter(Boolean);

  // Whether every word is in the text (normalized).
  const hasWords = (text, words) => words.every((w) => text.includes(w));

  // The text of an entry as searched (host, address, title, description),
  // normalized; kept while they do not change (searched at every key).
  const searchTexts = new WeakMap();   // entry -> { sig, text }
  function searchText(entry, host) {
    const sig = `${entry.url}\n${entry.title}\n${entry.description ?? ''}`;
    const cached = searchTexts.get(entry);
    if (cached?.sig === sig) return cached.text;
    const text = normalizeText(`${host}\n${sig}`);
    searchTexts.set(entry, { sig, text });
    return text;
  }

  // The History page: the entries grouped by host (historyHost), the groups
  // ordered by their most recent visit, the entries of a group by their last
  // visit, the most recent first. `list`: only the entries visited from that
  // list (its key as listMatch gives it; undefined = all). `query`: only the
  // entries where every word appears in the host, address, title or
  // description, case and accents ignored; a group whose host has every word
  // keeps all its entries. Returns [{ host, lastVisit, entries, hostMatch }].
  function groupHistory(entries, { query = '', list } = {}) {
    const words = searchWords(query);
    const byHost = new Map();
    for (const e of entries) {
      if (list !== undefined && !e.lists.some((l) => sameList(l, list))) continue;
      const host = entryHost(e);
      if (!host) continue;
      let group = byHost.get(host);
      if (!group) byHost.set(host, group = { host, lastVisit: 0, entries: [], hostMatch: false });
      group.entries.push(e);
    }
    const groups = [];
    for (const group of byHost.values()) {
      if (words.length) {
        group.hostMatch = hasWords(normalizeText(group.host), words);
        if (!group.hostMatch) group.entries = group.entries.filter((e) => hasWords(searchText(e, group.host), words));
        if (!group.entries.length) continue;
      }
      group.entries.sort((a, b) => b.lastVisit - a.lastVisit);
      group.lastVisit = group.entries[0].lastVisit;
      groups.push(group);
    }
    return groups.sort((a, b) => b.lastVisit - a.lastVisit);
  }

  // How long ago `time` was, when it is today (local time) and not in the
  // future: { minutes } under an hour, { hours } otherwise; null for an
  // earlier day (shown as day and time).
  function visitAge(time, now) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    if (time < day.getTime() || time > now) return null;
    const minutes = Math.floor((now - time) / 60000);
    return minutes < 60 ? { minutes } : { hours: Math.floor(minutes / 60) };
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
      const entry = {
        url: withoutFragment(e.url),
        title: cleanTitle(e.title),
        lastVisit: e.lastVisit,
        visits: Number.isInteger(e.visits) && e.visits > 0 ? e.visits : 1,
        lists: lists.filter((l, i) => lists.findIndex((m) => sameList(m, l)) === i),
      };
      const description = cleanDescription(e.description);
      if (description) entry.description = description;
      valid.push(entry);
    }
    const seen = new Set();
    return pruneHistory(valid, limits).filter((e) => {
      const key = entryKey(e);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // The favicons of history.json (its parsed content), those of the hosts
  // of `entries` only.
  const loadIcons = (data, entries) => pruneIcons(data && typeof data === 'object' ? data.icons : null, entries);

  // The content of history.json.
  const historyFile = (entries, icons = {}) => ({ version: HISTORY_VERSION, entries, icons });

  return {
    HISTORY_VERSION, MAX_ENTRIES, MAX_DESCRIPTION, isHistoryUrl, historyKey, listMatch, sameList,
    recordVisit, updateTitle, cleanDescription, updateDescription, historyHost, ofHost, removeEntry, removeHost,
    pruneIcons, setIcon, normalizeText, groupHistory, visitAge, pruneHistory, loadHistory, loadIcons, historyFile,
  };
}));

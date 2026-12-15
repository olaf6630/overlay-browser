// Suggestions of the address fields (address bar, add dialog, start page of
// the Browse tab): matching, ranking and inline completion. Shared by the
// page (index.html, loaded with a <script>: window.OverlaySuggest), by
// main.js (the history is searched there: 'history:suggest') and the unit
// tests (require).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./urls'));
  else root.OverlaySuggest = factory(root.OverlayUrls);
}(this, (urls) => {
  const SITES_MAX = 6;      // suggestions from the lists
  const HISTORY_MAX = 6;    // suggestions from the history
  const DAY = 86400000;

  // The query as matched: lowercase, words split by spaces. A single word
  // loses its scheme ("https://wiki" -> "wiki"); "www." is ignored at the
  // start of the host, as in pageMatch.
  function queryWords(raw) {
    let q = (raw ?? '').trim().toLowerCase();
    if (!q) return [];
    if (!/\s/.test(q)) q = q.replace(/^[a-z][a-z\d+.-]*:\/\//, '').replace(/^www\./, '');
    return q.split(/\s+/).filter(Boolean);
  }

  // The address as shown and matched: without http(s)://, the final "/" of
  // a bare host, escapes decoded where they are text ("%C3%A9" -> "é").
  function displayUrl(url) {
    let s = String(url ?? '').replace(/^https?:\/\//i, '');
    if (/^[^/]+\/$/.test(s)) s = s.slice(0, -1);
    try { return decodeURI(s); } catch { return s; }
  }

  // The host of an address without "www.", '' if not an http(s) address.
  function hostOf(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.host.replace(/^www\./, '') : '';
    } catch { return ''; }
  }

  // How well a candidate { url, title } matches the words: null if one of
  // them is in neither its title nor its address; otherwise 0 when its
  // host starts with the query, 1 when every word starts a word of the
  // title or a part of the address, 2 otherwise (lower is better).
  function matchTier(candidate, words) {
    if (!words.length) return null;
    const title = (candidate.title ?? '').toLowerCase();
    const address = displayUrl(candidate.url).toLowerCase();
    const text = `${title} ${address}`;
    if (!words.every((w) => text.includes(w))) return null;
    if (words.length === 1 && hostOf(candidate.url).startsWith(words[0])) return 0;
    const starts = (w) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(w)}`, 'u').test(text);
    return words.every(starts) ? 1 : 2;
  }

  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // The parts of `text` to highlight: [start, end) of each occurrence of the
  // words, case ignored, merged and sorted.
  function highlights(text, words) {
    const lower = String(text ?? '').toLowerCase();
    const ranges = [];
    for (const w of words) {
      for (let i = lower.indexOf(w); i >= 0 && w; i = lower.indexOf(w, i + w.length)) ranges.push([i, i + w.length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    return merged;
  }

  // How often and how lately a history entry was visited: its visits, each
  // worth less the older the last visit.
  function frecency(entry, now) {
    const age = (now - entry.lastVisit) / DAY;
    const weight = age < 4 ? 1 : age < 14 ? 0.7 : age < 31 ? 0.5 : age < 90 ? 0.3 : 0.1;
    return entry.visits * weight;
  }

  // The history entries matching `query`, the best first (match, then
  // frecency, then the most recent), at most `limit`: { url, title }.
  function searchHistory(entries, query, { now = Date.now(), limit = HISTORY_MAX * 3 } = {}) {
    const words = queryWords(query);
    if (!words.length) return [];
    const found = [];
    for (const e of entries) {
      const tier = matchTier(e, words);
      if (tier !== null) found.push({ e, tier, score: frecency(e, now) });
    }
    found.sort((a, b) => a.tier - b.tier || b.score - a.score || b.e.lastVisit - a.e.lastVisit);
    return found.slice(0, limit).map(({ e }) => ({ url: e.url, title: e.title }));
  }

  // The suggestions for `query`, by group:
  // - `sites`: [{ url, title, icon, ... }] of the current list first, then of
  //   the other lists (as given: in their order), each with `current`
  //   true for those of the current list; the best matches first, the
  //   order of the lists otherwise; at most SITES_MAX.
  // - `history`: [{ url, title }] as searchHistory gives them; those whose
  //   page is already a suggested site are left out, as the same page
  //   twice (pageKey, as pageMatch sees it); at most HISTORY_MAX.
  // - `hide`: addresses whose pages are not suggested at all.
  // Returns { sites, history }: the items are the candidates given.
  function suggest(query, { sites = [], history = [], hide = [] } = {}) {
    const words = queryWords(query);
    if (!words.length) return { sites: [], history: [] };
    const seen = new Set(hide.map((url) => urls.pageKey(url) ?? url));
    const fresh = (url) => {
      const key = urls.pageKey(url) ?? url;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    };
    const matched = [];
    sites.forEach((s, i) => {
      const tier = matchTier(s, words);
      if (tier !== null) matched.push({ s, tier, rank: (s.current ? 0 : 1), i });
    });
    matched.sort((a, b) => a.rank - b.rank || a.tier - b.tier || a.i - b.i);
    const siteItems = matched.map(({ s }) => s).filter((s) => fresh(s.url)).slice(0, SITES_MAX);
    const historyItems = history.filter((h) => matchTier(h, words) !== null && fresh(h.url)).slice(0, HISTORY_MAX);
    return { sites: siteItems, history: historyItems };
  }

  // Inline completion: when `typed` (no spaces) is the start of the host of
  // one of `candidates` (addresses, the first that fits), ignoring the
  // scheme and "www.", the rest of that host; otherwise ''. The case of
  // what was typed is kept by appending only the rest.
  function inlineCompletion(typed, candidates) {
    const text = (typed ?? '').toLowerCase();
    if (!text || /\s/.test(text)) return '';
    const q = text.replace(/^[a-z][a-z\d+.-]*:\/\//, '');
    const part = q.replace(/^www\./, '');
    if (!part) return '';
    for (const url of candidates) {
      const host = hostOf(url);
      if (host.length > part.length && host.startsWith(part)) return host.slice(part.length);
    }
    return '';
  }

  return { SITES_MAX, HISTORY_MAX, queryWords, displayUrl, hostOf, matchTier, highlights, frecency, searchHistory, suggest, inlineCompletion };
}));

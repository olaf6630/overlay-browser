// Addresses typed or visited, shared by the page (index.html, loaded with
// a <script>: window.OverlayUrls) and the unit tests (require).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OverlayUrls = factory();
}(this, () => {
  // A site's address from what the user typed: https:// added when there is
  // no scheme; null unless http(s) with a valid host.
  function normalizeUrl(raw) {
    let s = raw.trim();
    if (!s) return null;
    if (!/^[a-z][a-z\d+.-]*:\/\//i.test(s)) s = 'https://' + s;
    try {
      const u = new URL(s);
      // Chromium takes spaces and other characters a host cannot have,
      // escaped ("not an address" -> https://not%20an%20address/).
      if (!/^https?:$/.test(u.protocol) || !u.hostname || u.hostname.includes('%')) return null;
      return u.href;
    } catch {
      return null;
    }
  }

  // Text of the free browsing tab's address field: an address when it has a
  // scheme or starts with a host ("example.com", "localhost", an IP, no
  // spaces), otherwise a search with `template` (an address with %s).
  function addressOrSearch(raw, template) {
    const text = raw.trim();
    if (!text) return null;
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) return normalizeUrl(text);
    const host = /^([^\s/?#:]+|\[[\da-f:.]+\])(:\d+)?([/?#]\S*)?$/i.exec(text)?.[1];
    const isHost = host && (host === 'localhost' || host.startsWith('[') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      /^([\p{L}\p{N}-]+\.)+\p{L}[\p{L}\p{N}-]*$/iu.test(host));
    if (isHost) { const url = normalizeUrl(text); if (url) return url; }
    return template.replaceAll('%s', encodeURIComponent(text));
  }

  // Address of a link dropped on the overlay's own pages (index.js), from
  // the drag's text/uri-list (the first address; lines starting with # are
  // comments) or else its text/plain. Only an http(s) address with its
  // scheme: plain text dragged ("example", a sentence) is not taken for a
  // host, and files (file:) and the other schemes (javascript:...) give null.
  function droppedUrl(uriList, text) {
    const first = (uriList ?? '').split(/\r?\n/).map((s) => s.trim()).find((s) => s && !s.startsWith('#'));
    const raw = first || (text ?? '').trim();
    return /^https?:\/\/\S+$/i.test(raw) ? normalizeUrl(raw) : null;
  }

  // Key of a page for telling whether it is a site's address (pageMatch):
  // ignores http/https, "www.", the final "/" of the path and the fragment;
  // `withQuery` false also ignores the query. null if not an address.
  function pageKey(url, withQuery = true) {
    const n = normalizeUrl(url ?? '');
    if (!n) return null;
    const { host, pathname, search } = new URL(n);
    return host.replace(/^www\./, '') + pathname.replace(/\/+$/, '') + (withQuery ? search : '');
  }

  // true if a and b are the same page: same host (ignoring "www.") and path
  // (ignoring the final "/"), whatever the query and the fragment, which the
  // page may change by itself (e.g. Google Docs adds ?tab=...). The site's
  // name and icon follow its page only then.
  function samePage(a, b) {
    const ka = pageKey(a, false);
    return !!ka && ka === pageKey(b, false);
  }

  // Domain whose cookies are removed for a page: its host without "www.",
  // '' for other than http(s); main.js removes the cookies of that domain,
  // of its subdomains and of the parent domains (cookies:clear).
  function cookieDomain(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : '';
    } catch { return ''; }
  }

  // Whether two http(s) addresses are on the same host (with the port),
  // ignoring http/https and "www.": an address typed in a site's tab opens
  // there only then, otherwise in the free browsing tab after a confirmation.
  function sameHost(a, b) {
    const host = (url) => {
      try {
        const u = new URL(url);
        return /^https?:$/.test(u.protocol) ? u.host.replace(/^www\./, '') : '';
      } catch { return ''; }
    };
    const ha = host(a);
    return !!ha && ha === host(b);
  }

  // Address opened in the system browser for a site's tab: `current`, the
  // address of its page when loaded; `last`, the last page visited when it
  // was closed to free memory; otherwise, or when that is not http(s)
  // (about:blank...), the site's own address (null for the Browse tab).
  function tabPageUrl({ current, last, site }) {
    const url = current || last;
    return /^https?:/i.test(url ?? '') ? url : site;
  }

  // Schemes a site page or popup never navigates to (main.js,
  // 'web-contents-created'): local files, the browser's internal pages and
  // the overlay's own (app:, overlay-page.js).
  // A list of the refused schemes, not of the allowed ones: the links to
  // other applications (steam:, mailto:...) must reach their confirmation
  // (permissions.js), and some sites show documents from blob: addresses.
  const LOCAL_SCHEMES = ['app', 'file', 'filesystem', 'view-source', 'chrome', 'chrome-untrusted',
    'chrome-extension', 'chrome-search', 'devtools'];

  function isLocalUrl(url) {
    const m = /^([a-z][a-z\d+.-]*):/i.exec(typeof url === 'string' ? url.trim() : '');
    return !!m && LOCAL_SCHEMES.includes(m[1].toLowerCase());
  }

  // Title of a site popup (main.js, 'site popups'): the origin of its page,
  // which the page cannot change, in place of the page's title, which could
  // imitate another site's address. Host and port, internationalized names
  // in their xn-- form (a look-alike of a known name stays visible);
  // `notSecure` appended for http. Without an origin (data:...) the scheme,
  // about:blank as it is.
  function popupTitle(url, notSecure) {
    let u;
    try { u = new URL(url); } catch { return ''; }
    if (u.protocol === 'about:') return `about:${u.pathname}`;
    if (u.origin && u.origin !== 'null') {
      const origin = new URL(u.origin);
      return origin.protocol === 'https:' ? origin.host : `${origin.host} — ${notSecure}`;
    }
    return u.protocol;
  }

  return { normalizeUrl, addressOrSearch, droppedUrl, pageKey, samePage, sameHost, cookieDomain, tabPageUrl, isLocalUrl, popupTitle };
}));

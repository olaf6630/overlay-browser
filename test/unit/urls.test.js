const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUrl, addressOrSearch, droppedUrl, pageKey, samePage, sameHost, cookieDomain, tabPageUrl, isLocalUrl, popupTitle } = require('../../urls');

// Node's URL parser refuses spaces in a host, Chromium's takes them
// (escaped): the case of "not an address" in the page is in the UI tests
// (sites.spec.js).
test('normalizeUrl: https added, only http(s) with a valid host', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('  http://Example.com/a b  '), 'http://example.com/a%20b');
  assert.equal(normalizeUrl('localhost:8080/x'), 'https://localhost:8080/x');
  assert.equal(normalizeUrl('wiki.example.com/page?q=1#top'), 'https://wiki.example.com/page?q=1#top');
  assert.equal(normalizeUrl('münchen.de'), 'https://xn--mnchen-3ya.de/');
  for (const bad of ['', '   ', 'ftp://example.com', 'javascript:alert(1)', 'file:///etc/passwd',
    'not an address', 'two words.com', 'https://a b/', 'http://']) {
    assert.equal(normalizeUrl(bad), null, bad);
  }
});

test('addressOrSearch: addresses opened, other text searched', () => {
  const tpl = 'https://search.example/?q=%s';
  assert.equal(addressOrSearch('example.com', tpl), 'https://example.com/');
  assert.equal(addressOrSearch('http://localhost:3000', tpl), 'http://localhost:3000/');
  assert.equal(addressOrSearch('localhost:3000/x', tpl), 'https://localhost:3000/x');
  assert.equal(addressOrSearch('192.168.1.1', tpl), 'https://192.168.1.1/');
  assert.equal(addressOrSearch('[::1]:8080', tpl), 'https://[::1]:8080/');
  assert.equal(addressOrSearch('wiki of my game', tpl), 'https://search.example/?q=wiki%20of%20my%20game');
  assert.equal(addressOrSearch('starcitizen', tpl), 'https://search.example/?q=starcitizen');
  assert.equal(addressOrSearch('c++ & rust?', tpl), 'https://search.example/?q=c%2B%2B%20%26%20rust%3F');
  assert.equal(addressOrSearch('example.com and more', tpl), 'https://search.example/?q=example.com%20and%20more');
  assert.equal(addressOrSearch('   ', tpl), null);
  assert.equal(addressOrSearch('ftp://example.com', tpl), null);
  // %s more than once
  assert.equal(addressOrSearch('a b', 'https://s.example/%s?x=%s'), 'https://s.example/a%20b?x=a%20b');
});

test('droppedUrl: the first http(s) address of the drag, nothing else', () => {
  assert.equal(droppedUrl('https://example.com/a\r\nhttps://other.example/', ''), 'https://example.com/a');
  assert.equal(droppedUrl('# comment\nhttp://example.com', 'ignored'), 'http://example.com/');
  // No uri-list (dragged text): the text, if it is an address.
  assert.equal(droppedUrl('', '  https://example.com/x  '), 'https://example.com/x');
  assert.equal(droppedUrl(undefined, 'HTTPS://Example.com'), 'https://example.com/');
  // Plain text, even a host, is not taken for an address.
  assert.equal(droppedUrl('', 'example.com'), null);
  assert.equal(droppedUrl('', 'wiki of my game'), null);
  assert.equal(droppedUrl('', 'https://example.com and more'), null);
  // Files and other schemes.
  assert.equal(droppedUrl('file:///C:/Users/me/page.html', ''), null);
  assert.equal(droppedUrl('', 'javascript:alert(1)'), null);
  assert.equal(droppedUrl('ftp://example.com/', 'https://example.com/'), null);
  assert.equal(droppedUrl('', ''), null);
});

test('pageKey / samePage: http(s), www., final / and fragment ignored', () => {
  assert.equal(pageKey('http://www.example.com/a/'), pageKey('https://example.com/a#x'));
  assert.notEqual(pageKey('https://example.com/a?x=1'), pageKey('https://example.com/a'));
  assert.equal(pageKey('https://example.com/a?x=1', false), pageKey('https://example.com/a', false));
  assert.notEqual(pageKey('https://example.com/a'), pageKey('https://sub.example.com/a'));
  assert.equal(pageKey(''), null);
  assert.equal(pageKey(undefined), null);
  assert.equal(pageKey('about:blank'), null);

  assert.equal(samePage('https://docs.example.com/d/1/edit?tab=t.0', 'https://docs.example.com/d/1/edit'), true);
  assert.equal(samePage('https://www.example.com/', 'http://example.com'), true);
  assert.equal(samePage('https://example.com/a', 'https://example.com/b'), false);
  assert.equal(samePage('', ''), false);
});

test('sameHost: same host and port, ignoring http/https and www.', () => {
  assert.equal(sameHost('https://www.example.com/a?x=1', 'http://example.com/b'), true);
  assert.equal(sameHost('https://EXAMPLE.com/', 'https://example.com/x'), true);
  assert.equal(sameHost('https://wiki.example.com/', 'https://example.com/'), false);
  assert.equal(sameHost('http://localhost:8080/', 'http://localhost:9090/'), false);
  assert.equal(sameHost('about:blank', 'about:blank'), false);
  assert.equal(sameHost('', 'https://example.com/'), false);
});

test('cookieDomain: host without www., empty for other schemes', () => {
  assert.equal(cookieDomain('https://www.example.com/x'), 'example.com');
  assert.equal(cookieDomain('http://sub.example.com'), 'sub.example.com');
  assert.equal(cookieDomain('https://www2.example.com'), 'www2.example.com');
  assert.equal(cookieDomain('about:blank'), '');
  assert.equal(cookieDomain('file:///x'), '');
  assert.equal(cookieDomain('garbage'), '');
});

test('tabPageUrl: the current page, the last visited if closed, otherwise the site', () => {
  const site = 'https://a.com/', current = 'https://a.com/now', last = 'http://a.com/last';
  assert.equal(tabPageUrl({ current, last, site }), current);
  assert.equal(tabPageUrl({ current: null, last, site }), last);
  assert.equal(tabPageUrl({ current: '', last: undefined, site }), site);
  assert.equal(tabPageUrl({ site }), site);
  // The Browse tab has no address of its own.
  assert.equal(tabPageUrl({ current, site: null }), current);
  assert.equal(tabPageUrl({ current: 'about:blank', site: null }), null);
  // Not http(s): the site's address.
  for (const url of ['about:blank', 'blob:https://a.com/id', 'data:text/plain,x', 'file:///x']) {
    assert.equal(tabPageUrl({ current: url, site }), site, url);
  }
});

test('isLocalUrl: local files and internal pages, not the web nor other applications', () => {
  for (const url of ['file:///etc/passwd', 'FILE:///C:/x.html', ' file://host/share', 'view-source:https://a.com',
    'chrome://gpu', 'devtools://devtools/x', 'filesystem:https://a.com/x', 'chrome-extension://id/x']) {
    assert.equal(isLocalUrl(url), true, url);
  }
  for (const url of ['https://a.com', 'http://a.com/file:', 'about:blank', 'blob:https://a.com/id', 'data:text/plain,x',
    'steam://run/1', 'mailto:a@b.c', 'filex:y', '', 'nothing', undefined, null]) {
    assert.equal(isLocalUrl(url), false, String(url));
  }
});

test('popupTitle: the origin of the page, never its title', () => {
  const ns = 'Not secure';
  assert.equal(popupTitle('https://accounts.google.com/signin?x=1#y', ns), 'accounts.google.com');
  assert.equal(popupTitle('https://example.com:8443/a', ns), 'example.com:8443');
  assert.equal(popupTitle('http://127.0.0.1:3000/login', ns), '127.0.0.1:3000 — Not secure');
  // A look-alike name (Cyrillic "о") shows in its xn-- form.
  assert.equal(popupTitle('https://gооgle.com/', ns), 'xn--ggle-55da.com');
  // User and password are not shown.
  assert.equal(popupTitle('https://accounts.google.com@evil.example/', ns), 'evil.example');
  assert.equal(popupTitle('blob:https://example.com/0b1c', ns), 'example.com');
  assert.equal(popupTitle('about:blank', ns), 'about:blank');
  assert.equal(popupTitle('data:text/html,<title>accounts.google.com</title>', ns), 'data:');
  assert.equal(popupTitle('not a url', ns), '');
});

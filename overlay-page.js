// The overlay page's address and files (main.js, 'overlay page'): served
// from a protocol of the app's own in place of file://, whose pages have
// privileges the app does not need (fuse grantFileProtocolExtraPrivileges).
const PAGE_SCHEME = 'app';
const PAGE_ORIGIN = `${PAGE_SCHEME}://overlay`;
const PAGE_URL = `${PAGE_ORIGIN}/index.html`;

// The only files served, with their type: those index.html loads. A list
// rather than a folder: no address, however written, reaches another file.
const PAGE_FILES = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['index.css', 'text/css; charset=utf-8'],
  ['index.js', 'text/javascript; charset=utf-8'],
  ['urls.js', 'text/javascript; charset=utf-8'],
  ['suggest.js', 'text/javascript; charset=utf-8'],
  ['accelerator.js', 'text/javascript; charset=utf-8'],
  ['downloads.js', 'text/javascript; charset=utf-8'],
  ['history.js', 'text/javascript; charset=utf-8'],
  ['assets/logo.png', 'image/png'],
  ['assets/welcome-lists.png', 'image/png'],
]);

// The file an address asks for, { file, type } with `file` relative to the
// app's folder, or null if it is not one of the page's.
function pageFile(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== `${PAGE_SCHEME}:` || u.host !== 'overlay') return null;
  const file = u.pathname.slice(1);
  const type = PAGE_FILES.get(file);
  return type ? { file, type } : null;
}

module.exports = { PAGE_SCHEME, PAGE_URL, PAGE_FILES, pageFile };

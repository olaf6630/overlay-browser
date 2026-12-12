// Permissions asked by the site pages and their popups (see 'permissions'
// in main.js). Without a handler Electron grants every request: here only
// what an overlay for wikis and calculators needs is granted, the links to
// other applications (steam:, mailto:...) are confirmed by the user each
// time, everything else is denied.

// Granted without asking: fullscreen (videos) and writing text to the
// clipboard (the "copy" buttons of the sites).
const ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write']);

// Link schemes never handed to the system, even if the user would confirm:
// local files, network shares (on Windows they can send the user's network
// credentials to the server), Windows handlers used to run code from a
// page ("Follina"), the schemes the overlay opens itself and the one of its
// own page (overlay-page.js).
const BLOCKED_SCHEMES = new Set([
  'file', 'smb', 'cifs', 'nfs', 'afp', 'webdav',
  'ms-msdt', 'search-ms', 'search', 'ms-officecmd',
  'http', 'https', 'javascript', 'data', 'blob', 'about', 'app',
]);

// Scheme of an address, lowercase and without ":", or null.
function linkScheme(url) {
  const m = /^([a-z][a-z\d+.-]*):/i.exec(typeof url === 'string' ? url : '');
  return m ? m[1].toLowerCase() : null;
}

// What to do with a permission request: 'allow', 'deny' or 'ask' (a link
// to another application, `details.externalURL`, to be confirmed by the user).
function permissionDecision(permission, details = {}) {
  if (ALLOWED.has(permission)) return 'allow';
  if (permission === 'openExternal') {
    const scheme = linkScheme(details?.externalURL);
    return scheme && !BLOCKED_SCHEMES.has(scheme) ? 'ask' : 'deny';
  }
  return 'deny';
}

// The answer to the synchronous checks (e.g. navigator.permissions.query):
// granted only what is granted without asking.
const permissionGranted = (permission) => ALLOWED.has(permission);

// Host of the page asking, for the confirmation ('' if it has none).
function requestingHost(url) {
  try { return new URL(url).host; } catch { return ''; }
}

module.exports = { permissionDecision, permissionGranted, linkScheme, requestingHost };

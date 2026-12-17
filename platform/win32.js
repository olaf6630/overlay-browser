// Windows platform: focus and edge snapping through the Win32 API (koffi).
// See index.js for the interface.

const { app, screen, shell } = require('electron');
const generic = require('./generic');
const { isRuntime, hostedApp } = require('./hosted');
const {
  LOGIN_ITEM_NAME, STARTUP_TASK_ID, windowsExecutable, windowsEntryMoved, startupTaskLoginItem,
} = require('./login-item');
const { startupTask } = require('./startup-task');

// ---------- Win32 API ----------
//
// Windows prevents a background app from taking focus, and Electron cannot
// give it back to another app's window. Native APIs are needed:
// - when showing, remember the foreground window (e.g. the game) and
//   temporarily attach to its input (AttachThreadInput), a condition
//   Windows requires before granting SetForegroundWindow;
// - when hiding, give focus back to that window BEFORE hiding: Windows
//   allows it as long as the overlay is in the foreground.
// The same window tells which application the overlay was opened over:
// executable from its process (QueryFullProcessImageNameW, allowed with
// the limited query right even for elevated processes), the application's
// name from the executable's version information, and the window title.

const win32 = (() => {
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const version = koffi.load('version.dll');
    const ntdll = koffi.load('ntdll.dll');
    koffi.pointer('HWND', koffi.opaque());
    koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
    return {
      koffi,
      GetWindowRect: user32.func('bool __stdcall GetWindowRect(HWND, _Out_ RECT *)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(HWND, _Out_ uint8_t *, int)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(HWND, _Out_ uint8_t *, int)'),
      GetForegroundWindow: user32.func('HWND __stdcall GetForegroundWindow()'),
      SetForegroundWindow: user32.func('bool __stdcall SetForegroundWindow(HWND)'),
      BringWindowToTop: user32.func('bool __stdcall BringWindowToTop(HWND)'),
      IsWindow: user32.func('bool __stdcall IsWindow(HWND)'),
      GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(HWND, _Out_ uint32_t *)'),
      AttachThreadInput: user32.func('bool __stdcall AttachThreadInput(uint32_t, uint32_t, bool)'),
      GetCurrentThreadId: kernel32.func('uint32_t __stdcall GetCurrentThreadId()'),
      OpenProcess: kernel32.func('void * __stdcall OpenProcess(uint32_t, bool, uint32_t)'),
      QueryFullProcessImageNameW: kernel32.func('bool __stdcall QueryFullProcessImageNameW(void *, uint32_t, _Out_ uint8_t *, _Inout_ uint32_t *)'),
      CloseHandle: kernel32.func('bool __stdcall CloseHandle(void *)'),
      NtQueryInformationProcess: ntdll.func('int32_t __stdcall NtQueryInformationProcess(void *, int, _Out_ uint8_t *, uint32_t, _Out_ uint32_t *)'),
      GetFileVersionInfoSizeW: version.func('uint32_t __stdcall GetFileVersionInfoSizeW(str16, _Out_ uint32_t *)'),
      GetFileVersionInfoW: version.func('bool __stdcall GetFileVersionInfoW(str16, uint32_t, uint32_t, _Out_ uint8_t *)'),
      VerQueryValueW: version.func('bool __stdcall VerQueryValueW(const uint8_t *, str16, _Out_ void **, _Out_ uint32_t *)'),
    };
  } catch (err) {
    console.error('Win32 API not available, using simplified focus handling:', err);
    return null;
  }
})();

let previousForeground = null;   // window that had focus before the overlay

// Windows of the shell (desktop, taskbar, notification area): they cover
// the screen without hiding the taskbar, and are not an application the
// overlay was opened over (e.g. when opened from the notification area icon).
const SHELL_CLASSES = ['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'NotifyIconOverflowWindow'];

function classNameOf(hwnd) {
  const buf = Buffer.alloc(512);
  const n = win32.GetClassNameW(hwnd, buf, 256);
  return buf.toString('utf16le', 0, n * 2);
}

const hwndOf = (w) => win32.koffi.decode(w.getNativeWindowHandle(), 'HWND');
const sameHwnd = (a, b) => a && b && win32.koffi.address(a) === win32.koffi.address(b);
function processOf(hwnd) {
  const pid = [0];
  win32.GetWindowThreadProcessId(hwnd, pid);
  return pid[0];
}

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

// Full path of a process's executable, null if not accessible
// (e.g. processes protected by an anti-cheat).
function imagePathOf(pid) {
  const handle = win32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;
  try {
    const size = [32768];
    const buf = Buffer.alloc(size[0] * 2);
    return win32.QueryFullProcessImageNameW(handle, 0, buf, size) ? buf.toString('utf16le', 0, size[0] * 2) : null;
  } finally {
    win32.CloseHandle(handle);
  }
}

// Command line of a process (Windows 8.1 and later: allowed with the limited
// query right), null if not accessible. The result is a UNICODE_STRING
// (length in bytes, maximum length, pointer: two pointers' size) followed by
// the text it points to.
const PROCESS_COMMAND_LINE_INFORMATION = 60;
function commandLineOf(pid) {
  const handle = win32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;
  try {
    const header = 2 * win32.koffi.sizeof('void *');
    const buf = Buffer.alloc(header + 65536);   // command lines: at most 32767 characters
    if (win32.NtQueryInformationProcess(handle, PROCESS_COMMAND_LINE_INFORMATION, buf, buf.length, [0]) !== 0) return null;
    return buf.toString('utf16le', header, header + buf.readUInt16LE(0));
  } finally {
    win32.CloseHandle(handle);
  }
}

// Splits a command line into arguments as the C runtime does (the rules of
// CommandLineToArgvW): spaces and tabs separate arguments outside quotes;
// 2n backslashes before a quote give n backslashes and the quote toggles
// quoting, 2n+1 give n backslashes and a literal quote; "" inside quotes is
// a literal quote; other backslashes are literal. (The program name, first,
// follows simpler rules, the same for a path without quotes inside.)
function splitCommandLine(line) {
  const args = [];
  let arg = '', inArg = false, quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\') {
      let n = 0;
      while (line[i] === '\\') { n++; i++; }
      if (line[i] === '"') {
        arg += '\\'.repeat(n >> 1);
        if (n % 2) arg += '"'; else i--;   // even: the quote is read next, as a quote
      } else {
        arg += '\\'.repeat(n);
        i--;
      }
      inArg = true;
    } else if (c === '"') {
      if (quoted && line[i + 1] === '"') { arg += '"'; i++; } else quoted = !quoted;
      inArg = true;
    } else if ((c === ' ' || c === '\t') && !quoted) {
      if (inArg) args.push(arg);
      arg = ''; inArg = false;
    } else {
      arg += c; inArg = true;
    }
  }
  if (inArg) args.push(arg);
  return args;
}

// Strings of an executable's version information ({ ProductName, ... }), in
// the file's first language, else in US English; {} if it has none.
function versionStringsOf(path, keys) {
  const size = win32.GetFileVersionInfoSizeW(path, [0]);
  if (!size) return {};
  const block = Buffer.alloc(size);
  if (!win32.GetFileVersionInfoW(path, 0, size, block)) return {};
  const query = (sub) => {
    const ptr = [null], len = [0];
    return win32.VerQueryValueW(block, sub, ptr, len) && len[0] ? { ptr: ptr[0], len: len[0] } : null;
  };
  // Languages: pairs of 16-bit words (language, code page) -> '040904b0'.
  const langs = [];
  const translation = query('\\VarFileInfo\\Translation');
  if (translation) {
    const words = win32.koffi.decode(translation.ptr, 'uint16_t', translation.len / 2);
    for (let i = 0; i + 1 < words.length; i += 2) {
      langs.push(words[i].toString(16).padStart(4, '0') + words[i + 1].toString(16).padStart(4, '0'));
    }
  }
  langs.push('040904b0', '040904e4');
  const strings = {};
  for (const key of keys) {
    for (const lang of langs) {
      const value = query(`\\StringFileInfo\\${lang}\\${key}`);
      const text = value && win32.koffi.decode(value.ptr, 'char16_t', value.len).replace(/\0[\s\S]*$/, '').trim();
      if (text) { strings[key] = text; break; }
    }
  }
  return strings;
}

// Name of the application of an executable (e.g. "IntelliJ IDEA" for
// idea64.exe, whose window title is the project's), null if unknown. The
// product name, except for the programs of Windows (product "Microsoft®
// Windows® Operating System", localized), named by their description
// ("Notepad"). Cached: the version information does not change while running.
const appNames = new Map();
function appNameOf(path) {
  if (!appNames.has(path)) {
    let name = null;
    try {
      const { ProductName: product, FileDescription: description } =
        versionStringsOf(path, ['ProductName', 'FileDescription']);
      name = (product && !/Windows®/.test(product) ? product : description) || null;
    } catch (err) {
      console.error('version information not readable:', err);
    }
    appNames.set(path, name);
  }
  return appNames.get(path);
}

function windowTextOf(hwnd) {
  const buf = Buffer.alloc(1024);
  const n = win32.GetWindowTextW(hwnd, buf, 512);
  return buf.toString('utf16le', 0, n * 2);
}

function forceForeground(hwnd) {
  const fg = win32.GetForegroundWindow();
  const fgThread = fg ? win32.GetWindowThreadProcessId(fg, null) : 0;
  const ourThread = win32.GetCurrentThreadId();
  const attach = fgThread && fgThread !== ourThread;
  if (attach) win32.AttachThreadInput(ourThread, fgThread, true);
  try {
    win32.BringWindowToTop(hwnd);
    win32.SetForegroundWindow(hwnd);
  } finally {
    if (attach) win32.AttachThreadInput(ourThread, fgThread, false);
  }
}

function beforeShow() {
  const fg = win32.GetForegroundWindow();
  // Only remember a window belonging to another application.
  if (fg && processOf(fg) !== process.pid) previousForeground = fg;
}

// Errors are thrown to main.js, which logs them; the focus is set anyway.
function afterShow(win) {
  try { forceForeground(hwndOf(win)); } finally { win.focus(); }
}

function beforeHide(win) {
  // Give focus back only if the overlay had it: if the user has meanwhile
  // switched to another window, they must not be disturbed. "The overlay"
  // includes its site popups: any window of our process.
  if (ownsForeground() && previousForeground && win32.IsWindow(previousForeground) &&
      !sameHwnd(previousForeground, hwndOf(win))) {
    win32.SetForegroundWindow(previousForeground);   // errors logged by main.js
  }
}

function foregroundApp() {
  const hwnd = previousForeground;
  if (!hwnd || !win32.IsWindow(hwnd) || SHELL_CLASSES.includes(classNameOf(hwnd))) return null;
  const pid = processOf(hwnd);
  const path = imagePathOf(pid);
  const exe = path ? path.slice(path.lastIndexOf('\\') + 1) : null;
  const title = windowTextOf(hwnd) || null;
  // A runtime (Java): the application from its command line, read only then.
  let hosted = null;
  if (isRuntime(exe)) {
    const line = commandLineOf(pid);
    hosted = hostedApp(exe, line ? splitCommandLine(line) : null, title);
  }
  return {
    pid,
    exe: hosted?.exe ?? exe,
    path,
    name: hosted ? hosted.name : path ? appNameOf(path) : null,
    title,
    steamAppId: null,   // not readable from another process on Windows
  };
}

// true if the foreground window belongs to the overlay's process. While
// the foreground changes there may be no foreground window: false.
function ownsForeground() {
  const hwnd = win32.GetForegroundWindow();
  return !!hwnd && processOf(hwnd) === process.pid;
}

// ---------- edge snapping with the taskbar hidden ----------
//
// Side snapping (Aero Snap) and maximizing use the monitor's work area, which
// always excludes the taskbar. If however the overlay was opened over a window
// covering the whole monitor (fullscreen or borderless game), the taskbar is
// not visible: in that case the snapped/maximized window is extended to the
// whole screen.

let win;   // the overlay window, set by init()

// true if the window the overlay was opened from covers the whole monitor.
function fullscreenAppBelow(display) {
  if (!previousForeground || !win32.IsWindow(previousForeground)) return false;
  // The desktop covers the whole screen but does not hide the taskbar.
  if (SHELL_CLASSES.includes(classNameOf(previousForeground))) return false;
  const r = {};
  if (!win32.GetWindowRect(previousForeground, r)) return false;
  // GetWindowRect is in physical pixels, Electron displays in DIP.
  const dip = screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top });
  const b = display.bounds;
  return dip.x <= b.x + 1 && dip.y <= b.y + 1 &&
    dip.x + dip.width >= b.x + b.width - 1 && dip.y + dip.height >= b.y + b.height - 1;
}

const near = (a, b, tol = 4) => Math.abs(a - b) <= tol;
const sameRect = (a, b) => a && b && near(a.x, b.x, 1) && near(a.y, b.y, 1) &&
  near(a.width, b.width, 1) && near(a.height, b.height, 1);

// Recognizes Windows snap positions: halves, thirds, quarters.
function isSnapped(bounds, wa) {
  const fracs = [1, 1 / 2, 1 / 3, 2 / 3];
  const wOk = fracs.some((f) => near(bounds.width, wa.width * f));
  const hOk = [1, 1 / 2].some((f) => near(bounds.height, wa.height * f));
  const inside = bounds.x >= wa.x - 4 && bounds.y >= wa.y - 4 &&
    bounds.x + bounds.width <= wa.x + wa.width + 4 && bounds.y + bounds.height <= wa.y + wa.height + 4;
  const edges = [
    near(bounds.x, wa.x), near(bounds.y, wa.y),
    near(bounds.x + bounds.width, wa.x + wa.width), near(bounds.y + bounds.height, wa.y + wa.height),
  ].filter(Boolean).length;
  return wOk && hOk && inside && edges >= 2;
}

let expandedBounds = null;   // last resize done by us (avoids repeating it)
let restoreBounds = null;    // size to restore when leaving the extended state
let lastFreeBounds = null;   // last "free" size, i.e. neither snapped nor extended
// When dragging upwards, Windows reports the maximize BEFORE the drag ends:
// that 'moved' event arrives right after, with the intermediate size, and
// must be ignored so as not to undo the state just set.
let ignoreMovedUntil = 0;

// Brings a rectangle back inside the screen (when dragging upwards to
// maximize, the "normal" size may stay partly outside).
function clampToDisplay(r, b) {
  const width = Math.min(r.width, b.width), height = Math.min(r.height, b.height);
  return {
    x: Math.min(Math.max(r.x, b.x), b.x + b.width - width),
    y: Math.min(Math.max(r.y, b.y), b.y + b.height - height),
    width, height,
  };
}

function expandSnapToFullScreen() {
  if (win.isDestroyed() || !win.isVisible() || win.isMinimized() || win.isMaximized()) return;
  const bounds = win.getBounds();
  if (sameRect(bounds, expandedBounds)) return;
  const display = screen.getDisplayMatching(bounds);
  const wa = display.workArea, b = display.bounds;
  if (!isSnapped(bounds, wa)) {
    // Extended window being dragged: not a "free" size.
    if (expandedBounds && near(bounds.width, expandedBounds.width, 1) &&
        near(bounds.height, expandedBounds.height, 1)) return;
    expandedBounds = null;
    restoreBounds = null;
    lastFreeBounds = bounds;
    return;
  }
  if (sameRect(wa, b) || !fullscreenAppBelow(display)) return;
  // Linear mapping from the work area to the whole screen: halves and
  // quarters stay so, but also take up the taskbar's space.
  const mapX = (x) => b.x + Math.round((x - wa.x) * b.width / wa.width);
  const mapY = (y) => b.y + Math.round((y - wa.y) * b.height / wa.height);
  const x = mapX(bounds.x), y = mapY(bounds.y);
  // Moving from one snap to another keeps the original size.
  if (!restoreBounds) restoreBounds = lastFreeBounds;
  expandedBounds = {
    x, y,
    width: mapX(bounds.x + bounds.width) - x,
    height: mapY(bounds.y + bounds.height) - y,
  };
  win.setBounds(expandedBounds);
}

// Maximizing is replaced by a resize to the whole screen; doing it again
// (e.g. double-click on the bar) goes back to the previous size.
function onMaximize() {
  const normal = win.getNormalBounds();
  const display = screen.getDisplayMatching(normal);
  const b = display.bounds;
  if (sameRect(display.workArea, b) || !fullscreenAppBelow(display)) return;

  let target;
  if (restoreBounds && sameRect(normal, b)) {
    target = clampToDisplay(restoreBounds, b);   // was already fullscreen: restore
    expandedBounds = null;
    restoreBounds = null;
  } else {
    // If it was already extended (e.g. half screen) keep the original size.
    if (!restoreBounds) restoreBounds = clampToDisplay(normal, b);
    target = { ...b };
    expandedBounds = target;
  }
  // unmaximize() is asynchronous: Windows restores the normal size after the
  // call and would overwrite an immediate setBounds. So the size is applied
  // once the restore has happened, checking again shortly after.
  const apply = () => {
    if (win.isDestroyed() || win.isMaximized()) return;
    if (!sameRect(win.getBounds(), target)) win.setBounds(target);
  };
  ignoreMovedUntil = Date.now() + 500;
  win.once('unmaximize', () => setTimeout(apply, 0));
  win.unmaximize();
  setTimeout(apply, 100);
  setTimeout(apply, 300);
}

// Unsnap at the start of the drag, as Windows does with maximized windows.
// On the first move from an extended state the window goes back to its
// previous size under the cursor; from then on the app positions it following
// the cursor, because Windows' drag loop would keep computing the position
// for the large window. Edge snapping is still left to Windows (it depends on
// the cursor position).
let unsnapDrag = null;   // { width, height, anchorX, anchorY } while unsnapping

function onWillMove(e) {
  const cursor = screen.getCursorScreenPoint();
  if (!unsnapDrag) {
    if (!expandedBounds || !restoreBounds || Date.now() < ignoreMovedUntil) return;
    const cur = win.getBounds();
    if (!sameRect(cur, expandedBounds)) return;
    const restore = restoreBounds;
    const fx = (cursor.x - cur.x) / cur.width;
    unsnapDrag = {
      width: restore.width,
      height: restore.height,
      anchorX: Math.round(fx * restore.width),
      anchorY: Math.min(cursor.y - cur.y, restore.height - 10),
    };
    // A possible new snap at the end of the drag will remember this size.
    lastFreeBounds = { ...restore };
    expandedBounds = null;
    restoreBounds = null;
  }
  // If the event is cancelled, Electron hands Windows the window's current
  // position: the one set just below.
  e.preventDefault();
  win.setBounds({
    x: cursor.x - unsnapDrag.anchorX,
    y: cursor.y - unsnapDrag.anchorY,
    width: unsnapDrag.width,
    height: unsnapDrag.height,
  });
}

// Fallback, if the unsnap at the start did not happen:
// when dragging the window away from an extended state (fullscreen or snap),
// Windows does not shrink it because to Windows it is a normal window: it is
// done at the end of the drag, going back to the pre-snap size and keeping
// the cursor at the same relative point of the bar.
function onMoved() {
  if (unsnapDrag) {        // unsnap already handled during the drag
    unsnapDrag = null;
    return;
  }
  if (!expandedBounds || Date.now() < ignoreMovedUntil) return;
  const cur = win.getBounds();
  const sameSize = near(cur.width, expandedBounds.width, 1) && near(cur.height, expandedBounds.height, 1);
  // Size changed (e.g. dragged into another snap): handled by
  // expandSnapToFullScreen, which keeps restoreBounds if still snapped.
  if (!sameSize) {
    expandedBounds = null;
    return;
  }
  if (near(cur.x, expandedBounds.x, 1) && near(cur.y, expandedBounds.y, 1)) return;

  const restore = restoreBounds;
  expandedBounds = null;
  restoreBounds = null;
  if (!restore) return;
  const cursor = screen.getCursorScreenPoint();
  const fx = (cursor.x - cur.x) / cur.width;
  const offY = Math.min(cursor.y - cur.y, restore.height - 10);
  const target = {
    x: Math.round(cursor.x - fx * restore.width),
    y: Math.round(cursor.y - offY),
    width: restore.width,
    height: restore.height,
  };
  const final = clampToDisplay(target, screen.getDisplayNearestPoint(cursor).bounds);
  // After Windows' drag loop has ended, which could otherwise undo the resize.
  setTimeout(() => { if (!win.isDestroyed()) win.setBounds(final); }, 0);
}

function trackSnap() {
  let timer = null;
  // Wait for the snap animation to finish before correcting.
  const schedule = () => { clearTimeout(timer); timer = setTimeout(expandSnapToFullScreen, 300); };
  win.on('move', schedule);
  win.on('resize', schedule);
  win.on('maximize', onMaximize);
  win.on('will-move', onWillMove);
  win.on('moved', onMoved);
}

// ---------- memory ----------

// Private bytes, as Electron reports them on Windows (in kilobytes); the
// working set if they are missing.
function memoryUsage(metrics) {
  if (!metrics.every((m) => Number.isFinite(m.memory.privateBytes))) return generic.memoryUsage(metrics);
  return { kind: 'private', bytes: new Map(metrics.map((m) => [m.pid, m.memory.privateBytes * 1024])) };
}

// ---------- browsers ----------

// Data folders of the browsers, for the bookmark import, with their
// programs, for the log when the data folder is missing. Microsoft Store
// (MSIX) packages see %APPDATA% virtualized: what they write there is kept
// in their own folder under %LOCALAPPDATA%\Packages, named after the
// publisher (see expandDir in bookmarks.js for the "*"). Chrome and its
// Beta, Dev and Canary ("SxS") channels are installed for all users under
// Program Files or for one user under %LOCALAPPDATA%.
function bookmarkStores() {
  const path = require('path');
  const local = process.env.LOCALAPPDATA, roaming = process.env.APPDATA;
  const programDirs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], local].filter(Boolean);
  const exes = (file) => programDirs.map((d) => path.join(d, file));
  const stores = [];
  const add = (browser, engine, base, dir, install, programs = []) => {
    if (base) stores.push({ browser, engine, dir: path.join(base, dir), install, programs });
  };
  add('Chrome', 'chromium', local, 'Google/Chrome/User Data', undefined, exes('Google/Chrome/Application/chrome.exe'));
  add('Chrome Beta', 'chromium', local, 'Google/Chrome Beta/User Data', undefined, exes('Google/Chrome Beta/Application/chrome.exe'));
  add('Chrome Dev', 'chromium', local, 'Google/Chrome Dev/User Data', undefined, exes('Google/Chrome Dev/Application/chrome.exe'));
  add('Chrome Canary', 'chromium', local, 'Google/Chrome SxS/User Data', undefined, exes('Google/Chrome SxS/Application/chrome.exe'));
  add('Edge', 'chromium', local, 'Microsoft/Edge/User Data', undefined, exes('Microsoft/Edge/Application/msedge.exe'));
  add('Brave', 'chromium', local, 'BraveSoftware/Brave-Browser/User Data', undefined, exes('BraveSoftware/Brave-Browser/Application/brave.exe'));
  add('Vivaldi', 'chromium', local, 'Vivaldi/User Data');
  add('Chromium', 'chromium', local, 'Chromium/User Data');
  add('Opera', 'chromium', roaming, 'Opera Software/Opera Stable');
  add('Opera GX', 'chromium', roaming, 'Opera Software/Opera GX Stable');
  add('Firefox', 'firefox', roaming, 'Mozilla/Firefox', undefined, exes('Mozilla Firefox/firefox.exe'));
  add('Firefox', 'firefox', local, 'Packages/Mozilla.Firefox_*/LocalCache/Roaming/Mozilla/Firefox', 'Microsoft Store');
  add('LibreWolf', 'firefox', roaming, 'librewolf');
  add('Zen', 'firefox', roaming, 'zen');
  return stores;
}

// The browsers whose data folder an administrator moved with the
// UserDataDir policy (in the registry, for all users or for this one): the
// bookmark import cannot find it, which the log says. Only whether the
// policy is set, never its value.
function browserPolicies() {
  const { execFileSync } = require('child_process');
  const keys = [['Chrome', 'Google\\Chrome'], ['Edge', 'Microsoft\\Edge'], ['Brave', 'BraveSoftware\\Brave']];
  return keys.filter(([, key]) => ['HKLM', 'HKCU'].some((hive) => {
    try {
      execFileSync('reg', ['query', `${hive}\\SOFTWARE\\Policies\\${key}`, '/v', 'UserDataDir'],
        { stdio: 'ignore', windowsHide: true, timeout: 5000 });
      return true;
    } catch {
      return false;   // not set (reg exits with 1), or reg not available
    }
  })).map(([browser]) => browser);
}

// ---------- start at login ----------
//
// - Installer and portable versions: a value of the `Run` registry key of
//   the user (app.setLoginItemSettings) with a fixed name, removed by the
//   uninstaller (build/installer.nsh). The real state is
//   executableWillLaunchAtLogin: the user can turn the entry off in Task
//   Manager or in Windows Settings; turning it on again from the app turns
//   it back on there too (`enabled`, the StartupApproved key). The portable
//   version names its file, not the temporary folder it runs from, and
//   writes the entry again at startup if the file was moved.
// - Microsoft Store version: the `Run` key does not work in a package. The
//   package declares a startup task, off (build/appx-extensions.xml), read
//   and changed through the WinRT API (startup-task.js); asynchronous, so
//   are get and set. Where the app cannot change it (turned off by the user
//   in Windows Settings, a policy: startupTaskLoginItem) or the API fails,
//   the page offers a link to Windows Settings → Apps → Startup.
// - Run from the sources (npm start): not offered.
function loginItem() {
  if (process.windowsStore) {
    const openSettings = () => { shell.openExternal('ms-settings:startupapps'); };
    const task = startupTask(STARTUP_TASK_ID);
    if (!task) return { get: () => ({ manual: true }), update() {}, openSettings };
    return {
      get: async () => startupTaskLoginItem(await task.state()),
      async set(enabled) {
        if (enabled) await task.enable();
        else await task.disable();
      },
      update() {},
      openSettings,
    };
  }
  if (!app.isPackaged) return null;
  const executable = windowsExecutable(process.env, process.execPath);
  const settings = () => app.getLoginItemSettings({ path: executable });
  const set = (enabled) => app.setLoginItemSettings(enabled
    ? { openAtLogin: true, enabled: true, name: LOGIN_ITEM_NAME, path: executable }
    : { openAtLogin: false, name: LOGIN_ITEM_NAME, path: executable });
  return {
    get: () => ({ enabled: settings().executableWillLaunchAtLogin }),
    set,
    update() {
      if (process.env.PORTABLE_EXECUTABLE_FILE && windowsEntryMoved(settings().launchItems, executable)) set(true);
    },
  };
}

// ---------- module ----------

module.exports = win32 ? {
  ...generic,
  id: 'win32',
  features: { keyboardHook: true, focusRestore: true, edgeSnap: true, appDetect: true },
  opacity: 'native',
  init(w) {
    generic.init(w);
    win = w;
    trackSnap();
  },
  beforeShow,
  afterShow,
  beforeHide,
  foregroundApp,
  ownsForeground,
  memoryUsage,
  bookmarkStores,
  browserPolicies,
  loginItem,
} : {
  // Without the native API only the parts that do not need it remain.
  ...generic,
  id: 'win32-basic',
  features: { ...generic.features, keyboardHook: true },
  opacity: 'native',
  memoryUsage,
  bookmarkStores,
  browserPolicies,
  loginItem,
};

// The files the site pages download, shared by main.js ('downloads'), the
// page (index.html, loaded with a <script>: window.OverlayDownloads) and the
// unit tests (require): the name shown in the save dialog and in the
// downloads, the kinds of file that can start a program, and the download
// history kept in downloads.json.
//
// A download: { id, name, path, size, time, state, site, list }.
// - `name`: the file's name as shown (shownFileName), `path`: where it is
//   saved (never sent to the page).
// - `size`: bytes (the total while in progress, 0 if not known).
// - `time`: when it started (ms).
// - `state`: 'progressing' (in memory only), 'completed', 'cancelled',
//   'failed'. "File missing" is not a state: it is found by checking the
//   file (`missing`, see 'downloads:check' in main.js).
// - `site`: the host of the page that asked (never its address).
// - `list`: the list the download started from, by the key of the list as
//   in prefs.lists (its `match`: { exe }, { title }, or null for the
//   general list); undefined until the page tells it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OverlayDownloads = factory();
}(this, () => {
  // Characters that change how a name reads without being seen: control
  // characters and the bidirectional marks and overrides ("photo‮gpj.exe"
  // would read "photoexe.jpg").
  const HIDDEN = /[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g;
  const MAX_NAME = 100;

  // The file's name as shown (save dialog, downloads): without hidden characters,
  // at most MAX_NAME characters with its extension kept.
  function shownFileName(name) {
    const clean = String(name ?? '').replace(HIDDEN, '').trim() || 'download';
    if (clean.length <= MAX_NAME) return clean;
    const ext = extension(clean);
    const keep = ext ? `.${ext}` : '';
    return `${clean.slice(0, MAX_NAME - keep.length - 1)}…${keep}`;
  }

  // Programs, scripts, installers and shortcuts on Windows, macOS and Linux.
  const RUNNABLE = new Set([
    // Windows
    'exe', 'com', 'scr', 'pif', 'msi', 'msp', 'msix', 'msixbundle', 'appx', 'appxbundle', 'bat', 'cmd',
    'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'cpl', 'msc', 'lnk', 'url', 'reg',
    'inf', 'scf', 'application', 'appref-ms', 'jar', 'dll', 'sys', 'iso', 'img', 'vhd', 'vhdx',
    // macOS
    'app', 'dmg', 'pkg', 'mpkg', 'command', 'tool', 'terminal', 'workflow', 'scpt', 'applescript',
    // Linux and Unix
    'sh', 'bash', 'zsh', 'csh', 'run', 'bin', 'appimage', 'deb', 'rpm', 'desktop', 'flatpakref', 'snap',
    // Interpreted
    'py', 'pyw', 'pl', 'rb', 'php',
  ]);

  // Last extension, lower case; Windows ignores the dots and spaces at the
  // end of a name ("setup.exe." runs as setup.exe).
  function extension(name) {
    const trimmed = String(name ?? '').replace(HIDDEN, '').replace(/[. ]+$/, '');
    const dot = trimmed.lastIndexOf('.');
    return dot > 0 ? trimmed.slice(dot + 1).toLowerCase() : '';
  }

  const isRunnableFile = (name) => RUNNABLE.has(extension(name));

  // Whether a download is saved after the save dialog, by
  // settings.downloadConfirm: 'all' (every file), 'runnable' (only those
  // that can start an application), 'none' (saved in the download folder
  // without asking).
  const DOWNLOAD_CONFIRM = ['all', 'runnable', 'none'];
  const asksWhereToSave = (mode, name) => mode === 'all' || (mode !== 'none' && isRunnableFile(name));

  // The name a file is saved with when the user is not asked: the shown
  // name (shownFileName) without the characters that are not allowed in a
  // file name on any of the systems, nor the dots and spaces at its end,
  // and never a device name of Windows ("con.txt" -> "_con.txt").
  function savedFileName(name) {
    let clean = shownFileName(name).replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '');
    if (!clean || /^\.+$/.test(clean)) clean = 'download';
    if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(clean)) clean = `_${clean}`;
    return clean;
  }

  // The `n`th other name of a file whose name is taken: "map (1).zip".
  function numberedName(name, n) {
    if (!n) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
  }

  // ---------- history ----------

  const DOWNLOADS_VERSION = 1;   // format of downloads.json, saved in it as `version`
  const MAX_DOWNLOADS = 200;     // the oldest beyond it are dropped
  const DOWNLOAD_DAYS = 90;      // older downloads are dropped
  const PANEL_MAX = 10;          // finished downloads shown in the panel
  const STATES = ['completed', 'cancelled', 'failed'];
  const DAY = 86400000;

  // The key of a list as recorded ({ exe }, { title } or null), or undefined
  // if `match` is not one (as listMatch in history.js).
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

  // The downloads within the limits, the most recent first: those in
  // progress always, the others started in the last `days` days, at most
  // `max` in all. Returns a new array.
  function pruneDownloads(entries, { now, days = DOWNLOAD_DAYS, max = MAX_DOWNLOADS }) {
    const since = now - days * DAY;
    return entries.filter((e) => e.state === 'progressing' || e.time >= since)
      .sort((a, b) => b.time - a.time)
      .slice(0, max);
  }

  // The downloads of downloads.json (its parsed content), valid ones only,
  // within the limits.
  function loadDownloads(data, limits) {
    const raw = data && typeof data === 'object' && Array.isArray(data.entries) ? data.entries : [];
    const seen = new Set();
    const valid = [];
    for (const e of raw) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id || seen.has(e.id)) continue;
      if (typeof e.path !== 'string' || !e.path || !Number.isFinite(e.time) || e.time <= 0) continue;
      if (!STATES.includes(e.state)) continue;
      const list = listMatch(e.list);
      seen.add(e.id);
      valid.push({
        id: e.id,
        name: shownFileName(e.name),
        path: e.path,
        size: Number.isFinite(e.size) && e.size > 0 ? e.size : 0,
        time: e.time,
        state: e.state,
        site: typeof e.site === 'string' ? e.site : '',
        ...(list !== undefined && { list }),
      });
    }
    return pruneDownloads(valid, limits);
  }

  // The content of downloads.json: what is kept of each download (the one
  // still in progress, saved at quit, counts as failed).
  const downloadsFile = (entries) => ({
    version: DOWNLOADS_VERSION,
    entries: entries.map(({ id, name, path, size, time, state, site, list }) => ({
      id, name, path, size, time, state: state === 'progressing' ? 'failed' : state, site,
      ...(list !== undefined && { list }),
    })),
  });

  // The downloads of the panel: those in progress, then the finished ones of
  // the session (`panelIds`) up to PANEL_MAX, the most recent first.
  function panelEntries(entries, panelIds, max = PANEL_MAX) {
    const shown = entries.filter((e) => panelIds.has(e.id)).sort((a, b) => b.time - a.time);
    const progressing = shown.filter((e) => e.state === 'progressing');
    return [...progressing, ...shown.filter((e) => e.state !== 'progressing').slice(0, max)]
      .sort((a, b) => b.time - a.time);
  }

  // The downloads whose name contains `query` (case ignored) and, if `list`
  // is given (not undefined), that started from that list.
  function filterDownloads(entries, { query = '', list } = {}) {
    const q = query.trim().toLocaleLowerCase();
    return entries.filter((e) => (!q || e.name.toLocaleLowerCase().includes(q)) &&
      (list === undefined || (e.list !== undefined && sameList(e.list, list))));
  }

  // The lists the downloads started from, each once, in order of the most
  // recent download.
  function downloadLists(entries) {
    const lists = [];
    for (const e of [...entries].sort((a, b) => b.time - a.time)) {
      if (e.list !== undefined && !lists.some((l) => sameList(l, e.list))) lists.push(e.list);
    }
    return lists;
  }

  // Start of the local day of `time`.
  const dayStart = (time) => { const d = new Date(time); d.setHours(0, 0, 0, 0); return d.getTime(); };

  // The downloads grouped by local day, the most recent first:
  // [{ day: 'today' | 'yesterday' | 'date', date, entries }], `date` the
  // start of the day.
  function groupByDay(entries, now) {
    const today = dayStart(now);
    const yesterday = dayStart(today - 1);
    const groups = [];
    for (const e of [...entries].sort((a, b) => b.time - a.time)) {
      const date = dayStart(e.time);
      let group = groups[groups.length - 1];
      if (group?.date !== date) {
        group = { day: date === today ? 'today' : date === yesterday ? 'yesterday' : 'date', date, entries: [] };
        groups.push(group);
      }
      group.entries.push(e);
    }
    return groups;
  }

  // A size for the user: "512 B", "1.5 KB", "12 MB", "1.25 GB" in `locale`.
  function formatSize(bytes, locale) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = Math.max(0, Number(bytes) || 0);
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
    const text = value.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: digits });
    return `${text} ${units[unit]}`;
  }

  return {
    shownFileName, isRunnableFile, DOWNLOAD_CONFIRM, asksWhereToSave, savedFileName, numberedName,
    DOWNLOADS_VERSION, MAX_DOWNLOADS, DOWNLOAD_DAYS, PANEL_MAX, listMatch, sameList,
    pruneDownloads, loadDownloads, downloadsFile, panelEntries, filterDownloads, downloadLists,
    groupByDay, formatSize,
  };
}));

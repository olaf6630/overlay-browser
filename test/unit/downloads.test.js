const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  shownFileName, isRunnableFile, asksWhereToSave, savedFileName, numberedName, MAX_DOWNLOADS, PANEL_MAX, loadDownloads, pruneDownloads, downloadsFile,
  panelEntries, filterDownloads, downloadLists, groupByDay, formatSize,
} = require('../../downloads');

test('shownFileName: without hidden characters, long names cut keeping the extension', () => {
  assert.equal(shownFileName('map.zip'), 'map.zip');
  // A right-to-left override would show "photoexe.jpg".
  assert.equal(shownFileName('photo‮gpj.exe'), 'photogpj.exe');
  assert.equal(shownFileName('a\u0000b​c.pdf'), 'abc.pdf');
  assert.equal(shownFileName(''), 'download');
  assert.equal(shownFileName(undefined), 'download');
  const long = shownFileName(`${'x'.repeat(300)}.exe`);
  assert.equal(long.length, 100);
  assert.ok(long.endsWith('….exe'));
});

test('isRunnableFile: programs, scripts, installers and shortcuts', () => {
  for (const name of ['setup.exe', 'SETUP.EXE', 'run.bat', 'x.ps1', 'a.lnk', 'b.hta', 'c.js', 'd.msi',
    'e.dmg', 'f.pkg', 'g.command', 'h.app', 'i.sh', 'j.AppImage', 'k.deb', 'l.desktop', 'm.jar',
    'setup.exe.', 'setup.exe ', 'photo‮gpj.exe', 'map.zip.exe']) {
    assert.equal(isRunnableFile(name), true, name);
  }
  for (const name of ['map.zip', 'guide.pdf', 'save.dat', 'image.png', 'notes.txt', 'exe', '.exe', 'data.json',
    'setup.exe.zip']) {
    assert.equal(isRunnableFile(name), false, name);
  }
});

const DAY = 86400000;
const NOW = new Date(2026, 11, 15, 15, 0).getTime();
const entry = (id, extra = {}) => ({
  id, name: `${id}.zip`, path: `/d/${id}.zip`, size: 10, time: NOW, state: 'completed', site: 'example.com', ...extra,
});

test('loadDownloads: valid entries only, the most recent first, within 90 days and 200 entries', () => {
  const data = {
    version: 1,
    entries: [
      entry('a', { time: NOW - 2 * DAY, list: { exe: 'game' } }),
      entry('b', { time: NOW - DAY, list: null }),
      entry('old', { time: NOW - 91 * DAY }),
      entry('progressing', { state: 'progressing' }),   // only in memory
      entry('bad-state', { state: 'done' }),
      entry('no-path', { path: '' }),
      entry('no-time', { time: 'x' }),
      entry('a'),                                        // same id
      { ...entry('c'), name: 'x\u202egpj.exe', size: -1, site: 5, list: { exe: 'g', title: 't' } },
      null, 'x',
    ],
  };
  const loaded = loadDownloads(data, { now: NOW });
  assert.deepEqual(loaded.map((e) => e.id), ['c', 'b', 'a']);
  assert.deepEqual(loaded[0], { id: 'c', name: 'xgpj.exe', path: '/d/c.zip', size: 0, time: NOW, state: 'completed', site: '' });
  assert.deepEqual(loaded[1].list, null);
  assert.deepEqual(loaded[2].list, { exe: 'game' });
  assert.deepEqual(loadDownloads(null, { now: NOW }), []);
  assert.deepEqual(loadDownloads({ entries: 'x' }, { now: NOW }), []);
  const many = { entries: Array.from({ length: MAX_DOWNLOADS + 5 }, (_, i) => entry(`e${i}`, { time: NOW - i })) };
  const kept = loadDownloads(many, { now: NOW });
  assert.equal(kept.length, MAX_DOWNLOADS);
  assert.equal(kept.at(-1).id, `e${MAX_DOWNLOADS - 1}`);
});

test('pruneDownloads: those in progress are always kept', () => {
  const entries = [entry('old', { time: NOW - 100 * DAY, state: 'progressing' }), entry('older', { time: NOW - 100 * DAY })];
  assert.deepEqual(pruneDownloads(entries, { now: NOW }).map((e) => e.id), ['old']);
});

test('downloadsFile: what is kept, one still in progress as failed, never the progress', () => {
  const file = downloadsFile([
    { ...entry('a', { state: 'progressing', list: { exe: 'game' } }), received: 5, missing: true },
    entry('b'),
  ]);
  assert.equal(file.version, 1);
  assert.deepEqual(file.entries[0], {
    id: 'a', name: 'a.zip', path: '/d/a.zip', size: 10, time: NOW, state: 'failed', site: 'example.com', list: { exe: 'game' },
  });
  assert.equal('list' in file.entries[1], false);
  assert.deepEqual(loadDownloads(file, { now: NOW }).map((e) => e.state), ['failed', 'completed']);
});

test('panelEntries: those in progress, then the session ones up to the limit', () => {
  const entries = Array.from({ length: PANEL_MAX + 3 }, (_, i) => entry(`e${i}`, { time: NOW - i * 1000 }));
  entries.push(entry('running', { time: NOW - DAY, state: 'progressing' }), entry('not-in-panel'));
  const ids = new Set(entries.filter((e) => e.id !== 'not-in-panel').map((e) => e.id));
  const shown = panelEntries(entries, ids).map((e) => e.id);
  assert.equal(shown.length, PANEL_MAX + 1);
  assert.equal(shown[0], 'e0');
  assert.equal(shown.at(-1), 'running');
  assert.ok(!shown.includes('not-in-panel'));
});

test('filterDownloads and downloadLists: by name and by list', () => {
  const entries = [
    entry('Map', { list: { exe: 'game' }, time: NOW - 2 }),
    entry('guide', { list: null, time: NOW - 1 }),
    entry('map-old', { list: { exe: 'game' }, time: NOW - 3 }),
    entry('unknown', { time: NOW }),
  ];
  assert.deepEqual(filterDownloads(entries, { query: ' MAP ' }).map((e) => e.id), ['Map', 'map-old']);
  assert.deepEqual(filterDownloads(entries, { list: null }).map((e) => e.id), ['guide']);
  assert.deepEqual(filterDownloads(entries, { list: { exe: 'game' }, query: 'old' }).map((e) => e.id), ['map-old']);
  assert.equal(filterDownloads(entries).length, 4);
  assert.deepEqual(downloadLists(entries), [null, { exe: 'game' }]);
});

test('groupByDay: today, yesterday, then the dates, local days', () => {
  const today = new Date(2026, 11, 15, 0, 5).getTime();
  const yesterday = new Date(2026, 11, 14, 23, 55).getTime();
  const older = new Date(2026, 11, 10, 12, 0).getTime();
  const groups = groupByDay([entry('o', { time: older }), entry('t', { time: today }), entry('y', { time: yesterday }),
    entry('t2', { time: NOW })], NOW);
  assert.deepEqual(groups.map((g) => [g.day, g.entries.map((e) => e.id)]),
    [['today', ['t2', 't']], ['yesterday', ['y']], ['date', ['o']]]);
  assert.equal(groups[2].date, new Date(2026, 11, 10).getTime());
});

test('formatSize: bytes to the unit that fits', () => {
  assert.equal(formatSize(0, 'en'), '0 B');
  assert.equal(formatSize(512, 'en'), '512 B');
  assert.equal(formatSize(1536, 'en'), '1.5 KB');
  assert.equal(formatSize(12.5 * 1048576, 'en'), '12.5 MB');
  assert.equal(formatSize(150 * 1048576, 'en'), '150 MB');
  assert.equal(formatSize(1.25 * 1073741824, 'en'), '1.25 GB');
  assert.equal(formatSize(1536, 'it'), '1,5 KB');
  assert.equal(formatSize(undefined, 'en'), '0 B');
});

test('asksWhereToSave: every file, only programs and scripts, or none', () => {
  assert.equal(asksWhereToSave('all', 'map.zip'), true);
  assert.equal(asksWhereToSave('all', 'setup.exe'), true);
  assert.equal(asksWhereToSave('runnable', 'map.zip'), false);
  assert.equal(asksWhereToSave('runnable', 'setup.exe'), true);
  assert.equal(asksWhereToSave('none', 'setup.exe'), false);
});

test('savedFileName: a name every system accepts', () => {
  assert.equal(savedFileName('map.zip'), 'map.zip');
  assert.equal(savedFileName('a/b\\c:d*e?f"g<h>i|j.txt'), 'a_b_c_d_e_f_g_h_i_j.txt');
  assert.equal(savedFileName('photo\u202egpj.exe'), 'photogpj.exe');
  assert.equal(savedFileName('setup.exe. '), 'setup.exe');
  assert.equal(savedFileName('...'), 'download');
  assert.equal(savedFileName(''), 'download');
  assert.equal(savedFileName('CON'), '_CON');
  assert.equal(savedFileName('lpt1.txt'), '_lpt1.txt');
  assert.equal(savedFileName('console.txt'), 'console.txt');
});

test('numberedName: the number before the extension', () => {
  assert.equal(numberedName('map.zip', 0), 'map.zip');
  assert.equal(numberedName('map.zip', 1), 'map (1).zip');
  assert.equal(numberedName('map.tar.gz', 2), 'map.tar (2).gz');
  assert.equal(numberedName('README', 1), 'README (1)');
  assert.equal(numberedName('.bashrc', 1), '.bashrc (1)');
});

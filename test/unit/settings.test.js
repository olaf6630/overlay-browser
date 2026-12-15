const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SETTINGS, isValidSetting, loadSettings } = require('../../settings');

test('defaults are valid', () => {
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) assert.equal(isValidSetting(k, v), true, k);
});

test('isValidSetting: types, ranges and lists', () => {
  const ok = [['opacity', 0.3], ['opacity', 1], ['unloadAfter', 5], ['unloadAfter', 60], ['accent', 'blue'],
    ['fixedTabs', 'icons'], ['searchEngine', 'custom'], ['browseStart', 'https://a.example/'],
    ['searchCustom', 'https://s.example/?q=%s'], ['searchCustom', ''], ['hideOnBlur', false], ['keepPages', true], ['historyDays', 7], ['historyDays', 365]];
  const bad = [['opacity', 0.29], ['opacity', 1.01], ['opacity', NaN], ['opacity', '0.5'],
    ['unloadAfter', 4], ['unloadAfter', 61], ['unloadAfter', 10.5], ['accent', 'black'],
    ['fixedTabs', 'none'], ['searchEngine', 'yahoo'], ['browseStart', 'ftp://a.example/'],
    ['browseStart', 'example.com'], ['searchCustom', 'https://s.example/?q='], ['searchCustom', 'javascript:%s'],
    ['hideOnBlur', 'yes'], ['keepPages', 1], ['historyDays', 14], ['historyDays', '90'], ['unknown', 1], ['__proto__', {}], ['toString', 'x']];
  for (const [k, v] of ok) assert.equal(isValidSetting(k, v), true, `${k}=${v}`);
  for (const [k, v] of bad) assert.equal(isValidSetting(k, v), false, `${k}=${v}`);
});

test('isValidSetting: language checked by the caller', () => {
  const isLanguage = (c) => c === 'system' || c === 'it';
  assert.equal(isValidSetting('language', 'it', isLanguage), true);
  assert.equal(isValidSetting('language', 'xx', isLanguage), false);
});

test('the overlay does not hide when it loses focus unless asked; a saved choice is kept', () => {
  assert.equal(DEFAULT_SETTINGS.hideOnBlur, false);
  assert.equal(loadSettings({}).hideOnBlur, false);
  assert.equal(loadSettings({ hideOnBlur: true }).hideOnBlur, true);
});

test('the pages not in use are closed unless asked; the delay is kept while they are kept', () => {
  assert.equal(DEFAULT_SETTINGS.keepPages, false);
  assert.equal(loadSettings({}).keepPages, false);
  assert.deepEqual(loadSettings({ keepPages: true, unloadAfter: 10 }), { ...DEFAULT_SETTINGS, keepPages: true, unloadAfter: 10 });
});

test('loadSettings: invalid values and unknown keys replaced by the defaults', () => {
  assert.deepEqual(loadSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(loadSettings('garbage'), DEFAULT_SETTINGS);
  const s = loadSettings({ accent: 'nope', opacity: 0.5, extra: 1, language: 'xx' });
  assert.equal(s.accent, 'amber');
  assert.equal(s.opacity, 0.5);
  assert.equal('extra' in s, false);
  // A language no longer available is kept.
  assert.equal(s.language, 'xx');
});

test('loadSettings: the old unloadCurrentAfter becomes unloadAfter', () => {
  assert.equal(loadSettings({ unloadCurrentAfter: 10, unloadAfter: 50 }).unloadAfter, 10);
});

test('the history is kept 90 days unless chosen otherwise', () => {
  assert.equal(DEFAULT_SETTINGS.historyDays, 90);
  assert.equal(loadSettings({ historyDays: 30 }).historyDays, 30);
  assert.equal(loadSettings({ historyDays: 1000 }).historyDays, 90);
});

test('the download history is kept unless turned off', () => {
  assert.equal(DEFAULT_SETTINGS.keepDownloads, true);
  assert.equal(loadSettings({ keepDownloads: false }).keepDownloads, false);
  assert.equal(loadSettings({ keepDownloads: 'no' }).keepDownloads, true);
});

test('the download folder: the system one by default, otherwise an absolute path', () => {
  const abs = process.platform === 'win32' ? 'D:\\Games\\Downloads' : '/home/me/Games';
  assert.equal(DEFAULT_SETTINGS.downloadDir, '');
  assert.equal(isValidSetting('downloadDir', ''), true);
  assert.equal(isValidSetting('downloadDir', abs), true);
  assert.equal(isValidSetting('downloadDir', 'relative/dir'), false);
  assert.equal(isValidSetting('downloadDir', `${abs}\0x`), false);
  assert.equal(loadSettings({ downloadDir: abs }).downloadDir, abs);
  assert.equal(loadSettings({ downloadDir: 'relative' }).downloadDir, '');
});

test('the save dialog is asked for programs and scripts unless chosen otherwise', () => {
  assert.equal(DEFAULT_SETTINGS.downloadConfirm, 'runnable');
  for (const v of ['all', 'runnable', 'none']) assert.equal(loadSettings({ downloadConfirm: v }).downloadConfirm, v);
  assert.equal(loadSettings({ downloadConfirm: 'sometimes' }).downloadConfirm, 'runnable');
});

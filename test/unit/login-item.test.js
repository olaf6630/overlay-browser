const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  LOGIN_ITEM_NAME, windowsExecutable, sameWindowsPath, windowsEntryMoved,
  STARTUP_TASK_STATE, startupTaskLoginItem,
  autostartDir, autostartEntry, autostartEnabled,
} = require('../../platform/login-item');

test('windowsExecutable: the portable file, not the folder it runs from', () => {
  const execPath = 'C:\\Users\\me\\AppData\\Local\\Temp\\2abc\\Overlay Browser.exe';
  assert.equal(windowsExecutable({}, execPath), execPath);
  assert.equal(windowsExecutable({ PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\Overlay Browser.exe' }, execPath), 'D:\\Tools\\Overlay Browser.exe');
});

test('startupTaskLoginItem: a checkbox only where the app can change the task', () => {
  assert.deepEqual(startupTaskLoginItem(STARTUP_TASK_STATE.disabled), { enabled: false });
  assert.deepEqual(startupTaskLoginItem(STARTUP_TASK_STATE.enabled), { enabled: true });
  // Turned off by the user, or decided by a policy: Windows Settings only.
  assert.deepEqual(startupTaskLoginItem(STARTUP_TASK_STATE.disabledByUser), { manual: true });
  assert.deepEqual(startupTaskLoginItem(STARTUP_TASK_STATE.disabledByPolicy), { manual: true });
  assert.deepEqual(startupTaskLoginItem(STARTUP_TASK_STATE.enabledByPolicy), { manual: true });
  assert.deepEqual(startupTaskLoginItem(undefined), { manual: true });
});

test('sameWindowsPath: letter case does not matter', () => {
  assert.equal(sameWindowsPath('C:\\A\\b.exe', 'c:\\a\\B.EXE'), true);
  assert.equal(sameWindowsPath('C:\\A\\b.exe', 'C:\\A\\c.exe'), false);
  assert.equal(sameWindowsPath(undefined, 'C:\\A\\b.exe'), false);
});

test('windowsEntryMoved: our entry, on, pointing elsewhere', () => {
  const exe = 'D:\\Tools\\Overlay Browser.exe';
  const item = (extra) => ({ name: LOGIN_ITEM_NAME, path: 'E:\\Old\\Overlay Browser.exe', args: [], scope: 'user', enabled: true, ...extra });
  assert.equal(windowsEntryMoved([item()], exe), true);
  assert.equal(windowsEntryMoved([item({ path: 'd:\\tools\\overlay browser.exe' })], exe), false);
  assert.equal(windowsEntryMoved([item({ enabled: false })], exe), false);   // turned off by the user
  assert.equal(windowsEntryMoved([item({ name: 'Other' })], exe), false);
  assert.equal(windowsEntryMoved([item({ scope: 'machine' })], exe), false);
  assert.equal(windowsEntryMoved([], exe), false);
  assert.equal(windowsEntryMoved(undefined, exe), false);
});

test('autostartDir: XDG_CONFIG_HOME if absolute, else ~/.config', () => {
  assert.equal(autostartDir({}, '/home/me'), '/home/me/.config/autostart');
  assert.equal(autostartDir({ XDG_CONFIG_HOME: '/data/conf' }, '/home/me'), '/data/conf/autostart');
  assert.equal(autostartDir({ XDG_CONFIG_HOME: 'conf' }, '/home/me'), '/home/me/.config/autostart');
});

test('autostartEntry: a desktop entry that runs the AppImage', () => {
  assert.equal(autostartEntry('/home/me/Apps/Overlay Browser-1.1.0-x86_64.AppImage'), [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Overlay Browser',
    'Exec="/home/me/Apps/Overlay Browser-1.1.0-x86_64.AppImage"',
    'Terminal=false',
    '',
  ].join('\n'));
});

test('autostartEntry: the path escaped as the specification asks', () => {
  const exec = (p) => autostartEntry(p).match(/^Exec=(.*)$/m)[1];
  assert.equal(exec('/a/"b".AppImage'), String.raw`"/a/\\"b\\".AppImage"`);
  assert.equal(exec('/a/$b`c`.AppImage'), String.raw`"/a/\\$b\\` + '`c' + String.raw`\\` + '`.AppImage"');
  assert.equal(exec('/a/b\\c.AppImage'), String.raw`"/a/b\\\\c.AppImage"`);
  assert.equal(exec('/a/100%.AppImage'), '"/a/100%%.AppImage"');
  // Not writable in a desktop entry, or nothing to run.
  assert.equal(autostartEntry('/a/b\nc'), null);
  assert.equal(autostartEntry(undefined), null);
  assert.equal(autostartEntry(''), null);
});

test('autostartEnabled: present and not turned off by the desktop', () => {
  const entry = autostartEntry('/a/b.AppImage');
  assert.equal(autostartEnabled(entry), true);
  assert.equal(autostartEnabled(null), false);
  assert.equal(autostartEnabled(`${entry}Hidden=true\n`), false);
  assert.equal(autostartEnabled(`${entry}Hidden=false\n`), true);
  assert.equal(autostartEnabled(`${entry}X-GNOME-Autostart-enabled=false\n`), false);
  assert.equal(autostartEnabled(`${entry}X-GNOME-Autostart-enabled=true\n`), true);
});

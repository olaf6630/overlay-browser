// Starting the app at login: the parts of the platform modules' loginItem
// (see platform/index.js) that are pure logic, unit tested.

// Name of the entry in the system's startup settings where the system asks
// for one (the `Run` registry value on Windows, also removed by the NSIS
// uninstaller: see build/installer.nsh). Fixed: the app's id.
const LOGIN_ITEM_NAME = 'it.fdg.overlay-browser';

// Windows: the executable to start at login. The portable version runs from
// a temporary folder where it extracts itself (execPath): the one to start
// is the portable file, which electron-builder gives in
// PORTABLE_EXECUTABLE_FILE.
function windowsExecutable(env, execPath) {
  return env.PORTABLE_EXECUTABLE_FILE || execPath;
}

// Two Windows paths name the same file (letter case does not matter).
const sameWindowsPath = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

// Windows: whether the entry must be written again because the executable
// was moved (the portable file, whose path can change between two starts):
// the entry with our name among the `launchItems` of
// app.getLoginItemSettings, if it is on and points elsewhere.
function windowsEntryMoved(launchItems, executable) {
  const item = (launchItems ?? []).find((i) => i.name === LOGIN_ITEM_NAME && i.scope === 'user');
  return !!item && item.enabled && !sameWindowsPath(item.path, executable);
}

// Microsoft Store version: the package's startup task (StartupTask of the
// WinRT API, see platform/startup-task.js), with this TaskId in the
// manifest (build/appx-extensions.xml).
const STARTUP_TASK_ID = 'OverlayBrowserStartup';

// Its state is a StartupTaskState. The app turns it on and off only from
// Disabled and Enabled; turned off by the user in Windows Settings
// (DisabledByUser), the app can no longer turn it on (only the user, there),
// and a policy decides for both (DisabledByPolicy, EnabledByPolicy): the
// page offers the link to Windows Settings instead of the checkbox
// ({ manual: true }).
const STARTUP_TASK_STATE = { disabled: 0, disabledByUser: 1, enabled: 2, disabledByPolicy: 3, enabledByPolicy: 4 };

function startupTaskLoginItem(state) {
  if (state === STARTUP_TASK_STATE.disabled) return { enabled: false };
  if (state === STARTUP_TASK_STATE.enabled) return { enabled: true };
  return { manual: true };
}

// Linux: the file of the XDG Autostart specification that starts the app at
// login (in $XDG_CONFIG_HOME/autostart, ~/.config/autostart by default).
const AUTOSTART_FILE = 'overlay-browser.desktop';

function autostartDir(env, home) {
  const config = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.startsWith('/') ? env.XDG_CONFIG_HOME : `${home}/.config`;
  return `${config}/autostart`;
}

// One argument of the Exec key of a desktop entry, quoted: inside the quotes
// ", `, $ and \ are escaped with a backslash, then, Exec being a string,
// every backslash is escaped again; % starts a field code and is doubled.
function execArgument(arg) {
  const quoted = `"${arg.replace(/["`$\\]/g, (c) => `\\${c}`)}"`;
  return quoted.replace(/\\/g, '\\\\').replace(/%/g, '%%');
}

// The content of the autostart file that runs `executable` (the AppImage),
// or null if the path cannot be written in a desktop entry (a line break).
function autostartEntry(executable, name = 'Overlay Browser') {
  if (!executable || /[\r\n]/.test(executable)) return null;
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${name}`,
    `Exec=${execArgument(executable)}`,
    'Terminal=false',
    '',
  ].join('\n');
}

// Whether an autostart file starts the app: the desktop environments turn it
// off without deleting it (Hidden=true, or GNOME's
// X-GNOME-Autostart-enabled=false).
function autostartEnabled(text) {
  if (typeof text !== 'string') return false;
  return !/^Hidden\s*=\s*true\s*$/m.test(text) && !/^X-GNOME-Autostart-enabled\s*=\s*false\s*$/m.test(text);
}

module.exports = {
  LOGIN_ITEM_NAME, AUTOSTART_FILE,
  windowsExecutable, sameWindowsPath, windowsEntryMoved,
  STARTUP_TASK_ID, STARTUP_TASK_STATE, startupTaskLoginItem,
  autostartDir, autostartEntry, autostartEnabled,
};

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FuseV1Options } = require('@electron/fuses');
const { FuseState } = require('@electron/fuses/dist/constants');
const { fuseMismatches } = require('../check-fuses');
const pkg = require('../../package.json');

const wire = (fuses) => Object.fromEntries(Object.entries(fuses).map(([name, on]) => [FuseV1Options[name], on ? FuseState.ENABLE : FuseState.DISABLE]));

test('package.json sets the fuses decided, all known to @electron/fuses', () => {
  assert.deepEqual(pkg.build.electronFuses, {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableCookieEncryption: true,
    grantFileProtocolExtraPrivileges: false,
  });
  const allOff = wire({ RunAsNode: false, EnableNodeOptionsEnvironmentVariable: false, EnableNodeCliInspectArguments: false,
    EnableCookieEncryption: true, GrantFileProtocolExtraPrivileges: false });
  assert.deepEqual(fuseMismatches(pkg.build.electronFuses, allOff, FuseV1Options, FuseState), []);
});

test('a fuse left as Electron sets it, or a fuse name unknown, is reported', () => {
  const config = { runAsNode: false, enableCookieEncryption: true, enableSomethingNew: true };
  const defaults = wire({ RunAsNode: true, EnableCookieEncryption: false });
  assert.deepEqual(fuseMismatches(config, defaults, FuseV1Options, FuseState), [
    { fuse: 'runAsNode', expected: false, actual: true },
    { fuse: 'enableCookieEncryption', expected: true, actual: false },
    { fuse: 'enableSomethingNew', expected: true, actual: 'unknown fuse' },
  ]);
  assert.deepEqual(fuseMismatches({ runAsNode: false }, {}, FuseV1Options, FuseState), [
    { fuse: 'runAsNode', expected: false, actual: 'not set' },
  ]);
});

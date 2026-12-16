const { test } = require('node:test');
const assert = require('node:assert/strict');
const en = require('../../locales/en.json');
const {
  MAX_POSITIONS, sameBounds, isValidBounds, loadPositions, addPosition, removePosition,
  screenNames, screenPreview, zoomMenuState,
} = require('../../window-zoom');

const MIN = { width: 480, height: 320 };
const B = (x, y, width = 800, height = 600) => ({ x, y, width, height });
const D = (id, x, y, width = 1920, height = 1080, label = '') => ({ id, label, bounds: { x, y, width, height } });
// The names as text: 'right', 'right (2)'...
const named = (displays, primaryId) => Object.fromEntries([...screenNames(displays, primaryId)]
  .map(([id, { key, n }]) => [id, n > 1 ? `${key} (${n})` : key]));

test('sameBounds and isValidBounds', () => {
  assert.ok(sameBounds(B(1, 2), { ...B(1, 2), extra: true }));
  assert.ok(!sameBounds(B(1, 2), B(1, 3)));
  assert.ok(!sameBounds(B(1, 2), null));
  assert.ok(isValidBounds(B(-1920, 0, 480, 320), MIN));
  assert.ok(!isValidBounds(B(0, 0, 479, 320), MIN), 'smaller than the window can be');
  assert.ok(!isValidBounds(B(0.5, 0), MIN), 'not whole');
  assert.ok(!isValidBounds({ x: 0, y: 0, width: 800 }, MIN));
  assert.ok(!isValidBounds(null, MIN));
});

test('loadPositions: the valid ones, at most MAX_POSITIONS, only their bounds', () => {
  assert.deepEqual(loadPositions(undefined, MIN), []);
  assert.deepEqual(loadPositions('x', MIN), []);
  assert.deepEqual(loadPositions([B(0, 0), null, B(0, 0, 10, 10), { ...B(5, 5), name: 'x' }], MIN), [B(0, 0), B(5, 5)]);
  const many = Array.from({ length: MAX_POSITIONS + 5 }, (_, i) => B(i, 0));
  assert.equal(loadPositions(many, MIN).length, MAX_POSITIONS);
});

test('addPosition: at the end, not twice, the oldest dropped beyond the limit', () => {
  const list = [B(0, 0)];
  assert.deepEqual(addPosition(list, { ...B(10, 10), extra: 1 }), [B(0, 0), B(10, 10)]);
  assert.equal(addPosition(list, B(0, 0)), list);
  const full = Array.from({ length: MAX_POSITIONS }, (_, i) => B(i, 0));
  const added = addPosition(full, B(100, 100));
  assert.equal(added.length, MAX_POSITIONS);
  assert.deepEqual(added[0], B(1, 0));
  assert.deepEqual(added.at(-1), B(100, 100));
});

test('removePosition', () => {
  assert.deepEqual(removePosition([B(0, 0), B(1, 1), B(2, 2)], 1), [B(0, 0), B(2, 2)]);
  assert.deepEqual(removePosition([B(0, 0)], 5), [B(0, 0)]);
});

test('screenNames: by the direction from the primary screen, from the edges', () => {
  assert.deepEqual(named([D(1, 0, 0)], 1), { 1: 'primary' });
  // Side by side but higher or lower: only beside it.
  assert.deepEqual(named([D(1, 0, 0), D(2, 1920, -300), D(3, -1920, 500), D(4, 200, 1080), D(5, -300, -1080)], 1),
    { 1: 'primary', 2: 'right', 3: 'left', 4: 'below', 5: 'above' });
  // Apart along both axes: a corner.
  assert.deepEqual(named([D(1, 0, 0), D(2, 1920, -1080), D(3, -1920, -1080), D(4, 1920, 1080), D(5, -1920, 1080)], 1),
    { 1: 'primary', 2: 'aboveRight', 3: 'aboveLeft', 4: 'belowRight', 5: 'belowLeft' });
  // The primary screen need not be the first nor at 0, 0.
  assert.deepEqual(named([D(1, 0, 0), D(2, 1920, 0)], 2), { 1: 'left', 2: 'primary' });
});

test('screenNames: more in a direction numbered from the closest', () => {
  assert.deepEqual(named([D(3, 3840, 0), D(1, 0, 0), D(2, 1920, 0), D(4, 5760, 0)], 1),
    { 1: 'primary', 2: 'right', 3: 'right (2)', 4: 'right (3)' });
  // At the same distance: from left to right, from top to bottom.
  assert.deepEqual(named([D(1, 0, 0), D(4, 960, 1080, 960), D(2, 0, 1080, 960)], 1),
    { 1: 'primary', 2: 'below', 4: 'below (2)' });
  assert.deepEqual(named([D(1, 0, 0), D(3, 1920, 540), D(2, 1920, -540)], 1),
    { 1: 'primary', 2: 'right', 3: 'right (2)' });
});

test('screenNames: overlapping the primary one, by the centers; no screens', () => {
  assert.deepEqual(named([D(1, 0, 0), D(2, 1000, 100)], 1), { 1: 'primary', 2: 'right' });
  assert.deepEqual(named([D(1, 0, 0), D(2, 100, 500)], 1), { 1: 'primary', 2: 'below' });
  assert.deepEqual(named([], 1), {});
  // An unknown primary id: the first screen.
  assert.deepEqual(named([D(1, 0, 0), D(2, 1920, 0)], 9), { 1: 'primary', 2: 'right' });
});

test('screenNames: every name has its text', () => {
  const keys = new Set(['primary']);
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      if (x || y) keys.add(screenNames([D(1, 0, 0), D(2, x * 1920, y * 1080)], 1).get(2).key);
    }
  }
  assert.equal(keys.size, 9);
  for (const key of keys) assert.ok(`screen.${key}` in en, key);
  assert.ok('screen.numbered' in en);
});

test('screenPreview: proportions and the window as fractions of its screen', () => {
  const display = D(7, -1920, 0, 1920, 1080, ' DELL U2720Q ');
  assert.deepEqual(screenPreview(display, B(-1440, 270, 960, 540), { key: 'left', n: 1 }), {
    name: { key: 'left', n: 1 },
    model: 'DELL U2720Q',
    aspect: 1920 / 1080,
    window: { left: 0.25, top: 0.25, width: 0.5, height: 0.5 },
  });
  // Overflowing the screen: beyond 0–1; no label: no model.
  const p = screenPreview(D(1, 0, 0, 1000, 1000), B(-100, 900, 500, 500));
  assert.deepEqual(p.window, { left: -0.1, top: 0.9, width: 0.5, height: 0.5 });
  assert.equal(p.model, '');
  assert.deepEqual(p.name, { key: 'primary', n: 1 });
});

test('zoomMenuState', () => {
  const primary = D(1, 0, 0), right = D(2, 1920, 0);
  const displayOf = (b) => (b.x >= 1920 ? right : primary);
  const positions = [B(0, 0), B(2000, 100), B(9000, 0)];
  const base = { positions, visible: (b) => b.x < 3840, displayOf, displays: [primary, right], primaryId: 1 };

  const state = zoomMenuState({ ...base, zoomed: false, current: B(2000, 100) });
  assert.equal(state.zoomed, false);
  assert.deepEqual(state.positions.map((p) => [p.current, p.visible, p.preview.name.key]),
    [[false, true, 'primary'], [true, true, 'right'], [false, false, 'right']]);
  assert.deepEqual(state.positions[0].preview.window, { left: 0, top: 0, width: 800 / 1920, height: 600 / 1080 });
  assert.equal(state.canSave, false, 'already saved');

  assert.equal(zoomMenuState({ ...base, zoomed: false, current: B(10, 10) }).canSave, true);
  assert.equal(zoomMenuState({ ...base, zoomed: true, current: B(10, 10) }).canSave, false, 'maximized');
  assert.deepEqual(zoomMenuState({ ...base, positions: [], zoomed: false, current: B(10, 10) }).positions, []);
});

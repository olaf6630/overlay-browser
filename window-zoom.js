// The custom positions of the window, saved from the zoom button's menu
// (see 'window zoom' in main.js).

const MAX_POSITIONS = 20;

const BOUNDS_KEYS = ['x', 'y', 'width', 'height'];

function sameBounds(a, b) {
  return !!a && !!b && BOUNDS_KEYS.every((k) => a[k] === b[k]);
}

// Whole numbers, at least the window's minimum size.
function isValidBounds(b, min) {
  return !!b && BOUNDS_KEYS.every((k) => Number.isInteger(b[k])) &&
    b.width >= min.width && b.height >= min.height;
}

const pickBounds = (b) => ({ x: b.x, y: b.y, width: b.width, height: b.height });

// The saved positions of prefs.json that are valid, at most MAX_POSITIONS.
function loadPositions(list, min) {
  if (!Array.isArray(list)) return [];
  return list.filter((b) => isValidBounds(b, min)).map(pickBounds).slice(0, MAX_POSITIONS);
}

// The list with `bounds` added at the end; unchanged if already there. The
// oldest is dropped beyond MAX_POSITIONS.
function addPosition(list, bounds) {
  if (list.some((b) => sameBounds(b, bounds))) return list;
  return [...list, pickBounds(bounds)].slice(-MAX_POSITIONS);
}

// The list without the position at `index`.
function removePosition(list, index) {
  return list.filter((_b, i) => i !== index);
}

// What the button's menu shows: whether the window is zoomed (the first
// item zooms or restores), the positions (`current` the one the window has,
// `visible` false for those off every screen) and whether the current one
// can be saved (not maximized, not already there); each position's
// `preview`: its screen and the window in it (screenPreview).
// `visible(bounds)`: whether bounds lie on a screen; `displayOf(bounds)`:
// the screen of bounds ({ id, label, bounds }), the closest one if on none;
// `displays`, `primaryId`: all the screens and the primary one's id (screenNames).
function zoomMenuState({ zoomed, positions, current, visible, displayOf, displays, primaryId }) {
  const names = screenNames(displays, primaryId);
  const preview = (b) => {
    const display = displayOf(b);
    return screenPreview(display, b, names.get(display.id));
  };
  return {
    zoomed,
    positions: positions.map((b) => ({
      ...pickBounds(b), current: sameBounds(b, current), visible: visible(b), preview: preview(b),
    })),
    // Not while maximized: applied, the position would not be maximized.
    canSave: !zoomed && !positions.some((b) => sameBounds(b, current)),
  };
}

// Where a range [a1, a2) lies compared with [b1, b2): -1 before it, 1
// after it, 0 if they overlap; `gap` the space between them (0 if they overlap).
function side(a1, a2, b1, b2) {
  if (a1 >= b2) return { dir: 1, gap: a1 - b2 };
  if (a2 <= b1) return { dir: -1, gap: b1 - a2 };
  return { dir: 0, gap: 0 };
}

const DIRECTIONS = {
  '-1,-1': 'aboveLeft', '0,-1': 'above', '1,-1': 'aboveRight',
  '-1,0': 'left', '1,0': 'right',
  '-1,1': 'belowLeft', '0,1': 'below', '1,1': 'belowRight',
};

// A name for each screen, by where it is compared with the primary one, as
// the system numbers them differently and does not tell how: Map id ->
// { key, n }. `key`: 'primary', or the direction ('right', 'aboveLeft'...),
// from the edges: a screen overlapping the primary one along an axis is
// only beside it along the other one (side by side but higher is 'right').
// `n`: 1 for the closest screen in a direction, 2 for the next one...
// `displays`: [{ id, bounds }].
function screenNames(displays, primaryId) {
  const names = new Map();
  const primary = displays.find((d) => d.id === primaryId) ?? displays[0];
  if (!primary) return names;
  const p = primary.bounds;
  const byKey = new Map();
  for (const d of displays) {
    if (d === primary) { names.set(d.id, { key: 'primary', n: 1 }); continue; }
    const b = d.bounds;
    const h = side(b.x, b.x + b.width, p.x, p.x + p.width);
    const v = side(b.y, b.y + b.height, p.y, p.y + p.height);
    let dir = [h.dir, v.dir];
    // Overlapping the primary one (it should not happen): by the centers.
    if (!h.dir && !v.dir) {
      const dx = (b.x + b.width / 2) - (p.x + p.width / 2), dy = (b.y + b.height / 2) - (p.y + p.height / 2);
      dir = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy)];
    }
    const key = DIRECTIONS[dir.join()];
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ d, distance: Math.hypot(h.gap, v.gap) });
  }
  for (const [key, list] of byKey) {
    // The closest first; at the same distance, from left to right, from top to bottom.
    list.sort((a, b) => a.distance - b.distance || a.d.bounds.x - b.d.bounds.x || a.d.bounds.y - b.d.bounds.y);
    list.forEach(({ d }, i) => names.set(d.id, { key, n: i + 1 }));
  }
  return names;
}

// The drawing of the screen with the window in it: the screen's name
// (screenNames) and its model (its label, empty on some systems), its
// proportions (`aspect`, width / height) and the window's rectangle as
// fractions of the screen (0–1 inside it; beyond where the window overflows
// the screen). `display`: { id, label, bounds }.
function screenPreview({ label, bounds: s }, window, name = { key: 'primary', n: 1 }) {
  return {
    name,
    model: label?.trim() || '',
    aspect: s.width / s.height,
    window: {
      left: (window.x - s.x) / s.width,
      top: (window.y - s.y) / s.height,
      width: window.width / s.width,
      height: window.height / s.height,
    },
  };
}

module.exports = { MAX_POSITIONS, sameBounds, isValidBounds, loadPositions, addPosition, removePosition, screenNames, screenPreview, zoomMenuState };

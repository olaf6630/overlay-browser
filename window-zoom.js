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
// can be saved (not maximized, not already there). `visible(bounds)`: whether bounds lie
// on a screen.
function zoomMenuState({ zoomed, positions, current, visible }) {
  return {
    zoomed,
    positions: positions.map((b) => ({ ...pickBounds(b), current: sameBounds(b, current), visible: visible(b) })),
    // Not while maximized: applied, the position would not be maximized.
    canSave: !zoomed && !positions.some((b) => sameBounds(b, current)),
  };
}

module.exports = { MAX_POSITIONS, sameBounds, isValidBounds, loadPositions, addPosition, removePosition, zoomMenuState };

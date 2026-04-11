/**
 * Item shape definitions for the DPPt mining minigame.
 * Each shape is a 2D boolean array (rows × cols) representing grid cells occupied.
 * Iron shapes are separate and cannot be dug through.
 */

// --- Item Shapes ---
// Shapes sourced from the DPPt mining minigame originals.
// Each is [row][col] with true = occupied.

export const ITEM_SHAPES = [
  { name: "sphere-small",   shape: [[true]] },
  { name: "sphere-medium",  shape: [[true, true], [true, true]] },
  { name: "sphere-large",   shape: [[false, true, false], [true, true, true], [false, true, false]] },
  { name: "sphere-xl",      shape: [[false, true, true, false], [true, true, true, true], [true, true, true, true], [false, true, true, false]] },
  { name: "fossil-skull",   shape: [[true, true, true], [true, true, true], [false, true, false]] },
  { name: "fossil-armor",   shape: [[false, true, false], [true, true, true], [true, true, true]] },
  { name: "fossil-claw",    shape: [[true, false], [true, true], [true, true]] },
  { name: "fossil-root",    shape: [[true, true], [true, true], [false, true]] },
  { name: "fossil-helix",   shape: [[true, true], [true, true], [true, false]] },
  { name: "fossil-dome",    shape: [[false, true], [true, true], [true, true]] },
  { name: "heart-scale",    shape: [[false, true, false], [true, true, true]] },
  { name: "revive",         shape: [[false, true, false], [true, true, true], [false, true, false]] },
  { name: "star-piece",     shape: [[false, true, false], [true, true, true], [false, true, false]] },
  { name: "shard",          shape: [[true, true], [true, false]] },
  { name: "evolution-stone", shape: [[true, true], [true, true]] },
  { name: "plate",          shape: [[true, true, true, true], [true, true, true, true]] },
  { name: "ever-stone",     shape: [[true, true], [true, true]] },
  { name: "odd-keystone",   shape: [[true, true, true], [true, true, true], [true, true, true]] },
  { name: "held-item",      shape: [[true, true], [true, false]] },
];

// --- Iron Shapes ---
export const IRON_SHAPES = [
  { name: "iron-bar-h",    shape: [[true, true, true]] },
  { name: "iron-bar-v",    shape: [[true], [true], [true]] },
  { name: "iron-L",        shape: [[true, false], [true, false], [true, true]] },
  { name: "iron-L-rev",    shape: [[false, true], [false, true], [true, true]] },
  { name: "iron-T",        shape: [[true, true, true], [false, true, false]] },
  { name: "iron-square",   shape: [[true, true], [true, true]] },
  { name: "iron-big-L",    shape: [[true, false, false], [true, false, false], [true, true, true]] },
  { name: "iron-S",        shape: [[false, true], [true, true], [true, false]] },
  { name: "iron-Z",        shape: [[true, false], [true, true], [false, true]] },
  { name: "iron-long-h",   shape: [[true, true, true, true]] },
  { name: "iron-long-v",   shape: [[true], [true], [true], [true]] },
];

/**
 * Rotate a shape 90° clockwise by `times` rotations (0-3).
 * @param {boolean[][]} shape
 * @param {number} times 0=none, 1=90°CW, 2=180°, 3=270°CW
 * @returns {boolean[][]}
 */
export function rotateShape(shape, times = 0) {
  times = ((times % 4) + 4) % 4;
  let s = shape;
  for (let i = 0; i < times; i++) {
    const rows = s.length;
    const cols = s[0].length;
    const rotated = Array.from({ length: cols }, (_, c) =>
      Array.from({ length: rows }, (_, r) => s[rows - 1 - r][c])
    );
    s = rotated;
  }
  return s;
}

/**
 * Pick `count` random item shapes (with replacement allowed for different shapes).
 * Returns shape definitions paired with the caller's UUIDs.
 * @param {string[]} uuids Foundry Item UUIDs (determines count)
 * @returns {{ uuid: string, shape: boolean[][], name: string }[]}
 */
export function assignShapesToItems(uuids) {
  return uuids.map(uuid => {
    const def = ITEM_SHAPES[Math.floor(Math.random() * ITEM_SHAPES.length)];
    const rotation = Math.floor(Math.random() * 4);
    return {
      uuid,
      shape: rotateShape(def.shape, rotation),
      name: def.name,
    };
  });
}

/**
 * Pick `count` random iron shapes.
 * @param {number} count
 * @returns {{ shape: boolean[][], name: string }[]}
 */
export function pickIronShapes(count) {
  const result = [];
  for (let i = 0; i < count; i++) {
    const def = IRON_SHAPES[Math.floor(Math.random() * IRON_SHAPES.length)];
    const rotation = Math.floor(Math.random() * 4);
    result.push({
      shape: rotateShape(def.shape, rotation),
      name: def.name,
    });
  }
  return result;
}

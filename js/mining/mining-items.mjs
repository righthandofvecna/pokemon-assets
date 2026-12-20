/**
 * Item shape definitions for the DPPt mining minigame.
 * Shapes are derived dynamically from each item's image by analyzing opacity.
 * Iron shapes are predefined and cannot be dug through.
 */

/**
 * Load an image and return its pixel data.
 * @param {string} src image URL/path
 * @returns {Promise<{width: number, height: number, data: Uint8ClampedArray}>}
 */
function loadImageData(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      resolve({ width: canvas.width, height: canvas.height, data: imageData.data });
    };
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

/**
 * Derive a boolean grid shape from image opacity data.
 * Tries grid divisions of 2×2, 3×3, and 4×4 and picks the one with the fewest
 * "awkward" cells (partially filled but <15% opaque).
 * @param {{width: number, height: number, data: Uint8ClampedArray}} imageData
 * @returns {boolean[][]}
 */
function deriveShapeFromImage(imageData) {
  const { width, height, data } = imageData;
  const ALPHA_THRESHOLD = 10; // pixel counts as opaque above this alpha

  /**
   * For a given grid size, compute cell fill fractions and count awkward cells.
   * @param {number} gridSize number of cells per axis
   */
  function evaluateGrid(gridSize) {
    const cellW = width / gridSize;
    const cellH = height / gridSize;
    const fills = [];
    let awkwardCount = 0;

    for (let gy = 0; gy < gridSize; gy++) {
      const row = [];
      for (let gx = 0; gx < gridSize; gx++) {
        const x0 = Math.floor(gx * cellW);
        const y0 = Math.floor(gy * cellH);
        const x1 = Math.floor((gx + 1) * cellW);
        const y1 = Math.floor((gy + 1) * cellH);
        let opaque = 0;
        let total = 0;
        for (let py = y0; py < y1; py++) {
          for (let px = x0; px < x1; px++) {
            total++;
            if (data[(py * width + px) * 4 + 3] > ALPHA_THRESHOLD) opaque++;
          }
        }
        const fraction = total > 0 ? opaque / total : 0;
        row.push(fraction);
        if (fraction > 0 && fraction < 0.15) awkwardCount++;
      }
      fills.push(row);
    }
    return { gridSize, fills, awkwardCount };
  }

  const candidates = [2, 3, 4].map(evaluateGrid);
  // Pick the grid with fewest awkward cells; tie-break by smaller grid
  candidates.sort((a, b) => a.awkwardCount - b.awkwardCount || a.gridSize - b.gridSize);
  const best = candidates[0];

  // Convert fill fractions to booleans: ≥15% filled = true
  return best.fills.map(row => row.map(f => f >= 0.15));
}

/**
 * Fallback shape when an item has no image or it fails to load.
 */
const FALLBACK_SHAPES = [
  [[true]],
  [[true, true], [true, true]],
  [[false, true, false], [true, true, true], [false, true, false]],
  [[true, true], [true, false]],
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
 * Load item images and derive grid shapes from their opacity.
 * Falls back to predefined shapes if image loading fails.
 * @param {string[]} uuids Foundry Item UUIDs (determines count)
 * @returns {Promise<{ uuid: string, shape: boolean[][], rotation: number, name: string, img: string|null }[]>}
 */
export async function assignShapesToItems(uuids) {
  const results = await Promise.all(uuids.map(async (uuid) => {
    let item;
    try { item = await fromUuid(uuid); } catch { item = null; }
    const name = item?.name ?? uuid;
    const img = item?.img ?? null;

    let shape;
    if (img) {
      try {
        const imageData = await loadImageData(img);
        shape = deriveShapeFromImage(imageData);
        // Ensure at least one cell is filled
        if (!shape.some(row => row.some(Boolean))) {
          shape = FALLBACK_SHAPES[Math.floor(Math.random() * FALLBACK_SHAPES.length)];
        }
      } catch {
        shape = FALLBACK_SHAPES[Math.floor(Math.random() * FALLBACK_SHAPES.length)];
      }
    } else {
      shape = FALLBACK_SHAPES[Math.floor(Math.random() * FALLBACK_SHAPES.length)];
    }

    const rotation = Math.floor(Math.random() * 4);
    return {
      uuid,
      shape: rotateShape(shape, rotation),
      rotation,
      name,
      img,
    };
  }));
  return results;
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

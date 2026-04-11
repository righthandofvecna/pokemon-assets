/**
 * Core game logic for the DPPt mining minigame.
 * Pure data model — no rendering, no DOM, no PIXI.
 */

import { assignShapesToItems, pickIronShapes } from "./mining-items.mjs";

/** @enum {string} */
export const Tool = Object.freeze({ PICK: "pick", HAMMER: "hammer" });

/**
 * @typedef {Object} Cell
 * @property {number} depth 0-6 (0 = excavated)
 * @property {number|null} itemIndex index into this.items, or null
 * @property {boolean} iron
 */

/**
 * @typedef {Object} PlacedItem
 * @property {string} uuid Foundry Item UUID
 * @property {string} name shape name / item name
 * @property {string|null} img item image path
 * @property {boolean[][]} shape rotated shape
 * @property {number} originX grid X of top-left cell
 * @property {number} originY grid Y of top-left cell
 * @property {boolean} found whether fully uncovered
 */

/**
 * @typedef {Object} PlacedIron
 * @property {string} name
 * @property {boolean[][]} shape
 * @property {number} originX
 * @property {number} originY
 */

/**
 * @typedef {Object} HitResult
 * @property {{ x: number, y: number, oldDepth: number, newDepth: number }[]} damaged
 * @property {{ x: number, y: number }[]} revealed cells newly reaching depth 0
 * @property {PlacedItem[]} foundItems items fully uncovered by this hit
 * @property {boolean} ironHit whether iron was struck or revealed
 * @property {number} stress current stress after hit
 * @property {boolean} collapsed whether wall collapsed
 */

export class MiningGrid {
  /**
   * @param {Object} opts
   * @param {number} [opts.width=12]
   * @param {number} [opts.height=10]
   * @param {string[]} [opts.itemUuids=[]]
   * @param {number} [opts.ironCount=3]
   * @param {number} [opts.stressMax=50]
   * @param {number} [opts.pickCost=1]
   * @param {number} [opts.hammerCost=4]
   */
  constructor({
    width = 12,
    height = 10,
    itemUuids = [],
    ironCount = 3,
    stressMax = 50,
    pickCost = 1,
    hammerCost = 4,
  } = {}) {
    this.width = width;
    this.height = height;
    this.stressMax = stressMax;
    this.pickCost = pickCost;
    this.hammerCost = hammerCost;
    this.stress = 0;
    this.collapsed = false;
    this.gameOver = false;

    /** @type {PlacedItem[]} */
    this.items = [];
    /** @type {PlacedIron[]} */
    this.irons = [];

    // Initialize cells with random depths
    /** @type {Cell[][]} */
    this.cells = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => ({
        depth: this.#randomDepth(x, y),
        itemIndex: null,
        iron: false,
      }))
    );

    // Iron is placed synchronously
    this.#placeIron(ironCount);

    // Items require async image loading — call init() after construction
    this._itemUuids = itemUuids;
  }

  /**
   * Async initialization — loads item images and places them on the grid.
   * Must be called after construction before the game starts.
   */
  async init() {
    await this.#placeItems(this._itemUuids);
    delete this._itemUuids;
  }

  /**
   * Random depth 1-6, biased deeper toward center.
   */
  #randomDepth(x, y) {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const maxDist = Math.sqrt(cx * cx + cy * cy);
    const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
    const centerWeight = 1 - dist / maxDist; // 0 at edges, 1 at center
    const base = Math.random() * 6 + 1; // 1-7
    const biased = base + centerWeight * 1.5;
    return Math.max(1, Math.min(6, Math.round(biased)));
  }

  async #placeItems(uuids) {
    if (!uuids.length) return;
    const shapeDefs = await assignShapesToItems(uuids);
    for (const def of shapeDefs) {
      const placed = this.#tryPlace(def.shape, 100);
      if (!placed) continue; // skip if can't place after retries
      const item = {
        uuid: def.uuid,
        name: def.name,
        img: def.img ?? null,
        shape: def.shape,
        originX: placed.x,
        originY: placed.y,
        found: false,
      };
      const idx = this.items.length;
      this.items.push(item);
      this.#markCells(placed.x, placed.y, def.shape, (cell) => {
        cell.itemIndex = idx;
      });
    }
  }

  #placeIron(count) {
    const ironShapes = pickIronShapes(count);
    for (const def of ironShapes) {
      const placed = this.#tryPlace(def.shape, 100);
      if (!placed) continue;
      this.irons.push({
        name: def.name,
        shape: def.shape,
        originX: placed.x,
        originY: placed.y,
      });
      this.#markCells(placed.x, placed.y, def.shape, (cell) => {
        cell.iron = true;
      });
    }
  }

  /**
   * Try to place a shape randomly, returning { x, y } or null.
   */
  #tryPlace(shape, maxAttempts) {
    const shapeH = shape.length;
    const shapeW = shape[0].length;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const x = Math.floor(Math.random() * (this.width - shapeW + 1));
      const y = Math.floor(Math.random() * (this.height - shapeH + 1));
      if (this.#canPlace(x, y, shape)) return { x, y };
    }
    return null;
  }

  #canPlace(ox, oy, shape) {
    for (let sy = 0; sy < shape.length; sy++) {
      for (let sx = 0; sx < shape[sy].length; sx++) {
        if (!shape[sy][sx]) continue;
        const cell = this.cells[oy + sy]?.[ox + sx];
        if (!cell) return false;
        if (cell.itemIndex !== null || cell.iron) return false;
      }
    }
    return true;
  }

  #markCells(ox, oy, shape, fn) {
    for (let sy = 0; sy < shape.length; sy++) {
      for (let sx = 0; sx < shape[sy].length; sx++) {
        if (!shape[sy][sx]) continue;
        fn(this.cells[oy + sy][ox + sx]);
      }
    }
  }

  /**
   * Get the cell at (x, y), or null if out of bounds.
   */
  getCell(x, y) {
    return this.cells[y]?.[x] ?? null;
  }

  /**
   * Perform a hit at (x, y) with the given tool.
   * @param {number} x
   * @param {number} y
   * @param {Tool} tool
   * @returns {HitResult|null} null if game is already over
   */
  hit(x, y, tool) {
    if (this.gameOver) return null;

    const cost = tool === Tool.HAMMER ? this.hammerCost : this.pickCost;

    // Build damage map: { "x,y": depthReduction }
    const damageMap = new Map();
    const addDamage = (cx, cy, amount) => {
      const key = `${cx},${cy}`;
      damageMap.set(key, Math.max(damageMap.get(key) ?? 0, amount));
    };

    if (tool === Tool.PICK) {
      addDamage(x, y, 2);
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        addDamage(x + dx, y + dy, 1);
      }
    } else {
      addDamage(x, y, 2);
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        addDamage(x + dx, y + dy, 2);
      }
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addDamage(x + dx, y + dy, 1);
      }
    }

    // Check for iron in directly-hit or revealed cells to block adjacent damage
    const ironHit = this.#resolveIronBlocking(x, y, damageMap);

    // Apply damage
    const damaged = [];
    const revealed = [];
    for (const [key, reduction] of damageMap) {
      const [cx, cy] = key.split(",").map(Number);
      const cell = this.getCell(cx, cy);
      if (!cell || cell.depth <= 0) continue;

      const oldDepth = cell.depth;
      cell.depth = Math.max(0, cell.depth - reduction);
      if (cell.depth !== oldDepth) {
        damaged.push({ x: cx, y: cy, oldDepth, newDepth: cell.depth });
        if (cell.depth === 0) {
          revealed.push({ x: cx, y: cy });
        }
      }
    }

    // Increment stress
    this.stress += cost;
    const collapsed = this.stress >= this.stressMax;
    if (collapsed) {
      this.collapsed = true;
      this.gameOver = true;
    }

    // Check for newly found items
    const foundItems = this.#checkFoundItems();

    // Check win condition: all items found
    if (this.items.length > 0 && this.items.every(it => it.found)) {
      this.gameOver = true;
    }

    return { damaged, revealed, foundItems, ironHit, stress: this.stress, collapsed };
  }

  /**
   * Assist hit from a nearby player — pick-like damage, no stress cost.
   * @param {number} x
   * @param {number} y
   * @returns {HitResult|null}
   */
  assistHit(x, y) {
    if (this.gameOver) return null;

    const damageMap = new Map();
    const addDamage = (cx, cy, amount) => {
      const key = `${cx},${cy}`;
      damageMap.set(key, Math.max(damageMap.get(key) ?? 0, amount));
    };

    addDamage(x, y, 2);
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      addDamage(x + dx, y + dy, 1);
    }

    const ironHit = this.#resolveIronBlocking(x, y, damageMap);

    const damaged = [];
    const revealed = [];
    for (const [key, reduction] of damageMap) {
      const [cx, cy] = key.split(",").map(Number);
      const cell = this.getCell(cx, cy);
      if (!cell || cell.depth <= 0) continue;

      const oldDepth = cell.depth;
      cell.depth = Math.max(0, cell.depth - reduction);
      if (cell.depth !== oldDepth) {
        damaged.push({ x: cx, y: cy, oldDepth, newDepth: cell.depth });
        if (cell.depth === 0) {
          revealed.push({ x: cx, y: cy });
        }
      }
    }

    const foundItems = this.#checkFoundItems();

    if (this.items.length > 0 && this.items.every(it => it.found)) {
      this.gameOver = true;
    }

    return { damaged, revealed, foundItems, ironHit, stress: this.stress, collapsed: false };
  }

  /**
   * Check if iron is in or adjacent to the hit center, and remove damage
   * to cells adjacent to iron that was directly hit or newly revealed.
   * @returns {boolean} whether iron was struck
   */
  #resolveIronBlocking(hitX, hitY, damageMap) {
    const hitCell = this.getCell(hitX, hitY);
    let ironHit = false;

    // Check if the center cell is exposed iron (depth 0)
    if (hitCell?.iron && hitCell.depth <= 0) {
      ironHit = true;
      // Exposed iron blocks all splash damage to adjacent cells
      for (const key of [...damageMap.keys()]) {
        const [cx, cy] = key.split(",").map(Number);
        if (cx === hitX && cy === hitY) continue;
        damageMap.delete(key);
      }
      return ironHit;
    }

    // Check if any cell being damaged would reveal iron (depth going to 0)
    for (const [key, reduction] of [...damageMap.entries()]) {
      const [cx, cy] = key.split(",").map(Number);
      const cell = this.getCell(cx, cy);
      if (!cell) continue;
      if (cell.iron && cell.depth > 0 && cell.depth - reduction <= 0) {
        ironHit = true;
        // Block damage to cells adjacent to this iron piece
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const adjKey = `${cx + dx},${cy + dy}`;
          if (adjKey !== `${hitX},${hitY}`) {
            damageMap.delete(adjKey);
          }
        }
      }
    }

    return ironHit;
  }

  /**
   * Check all items and mark any that are fully uncovered.
   * @returns {PlacedItem[]} newly found items
   */
  #checkFoundItems() {
    const newlyFound = [];
    for (const item of this.items) {
      if (item.found) continue;
      let allExcavated = true;
      for (let sy = 0; sy < item.shape.length; sy++) {
        for (let sx = 0; sx < item.shape[sy].length; sx++) {
          if (!item.shape[sy][sx]) continue;
          const cell = this.getCell(item.originX + sx, item.originY + sy);
          if (!cell || cell.depth > 0) {
            allExcavated = false;
            break;
          }
        }
        if (!allExcavated) break;
      }
      if (allExcavated) {
        item.found = true;
        newlyFound.push(item);
      }
    }
    return newlyFound;
  }

  /**
   * Get iron adjacency info for rendering borders.
   * For an iron cell at (x,y), returns which sides connect to other iron cells.
   * @param {number} x
   * @param {number} y
   * @returns {{ top: boolean, bottom: boolean, left: boolean, right: boolean }}
   */
  getIronConnections(x, y) {
    return {
      top: !!this.getCell(x, y - 1)?.iron,
      bottom: !!this.getCell(x, y + 1)?.iron,
      left: !!this.getCell(x - 1, y)?.iron,
      right: !!this.getCell(x + 1, y)?.iron,
    };
  }

  toJSON() {
    return {
      width: this.width,
      height: this.height,
      stressMax: this.stressMax,
      pickCost: this.pickCost,
      hammerCost: this.hammerCost,
      stress: this.stress,
      collapsed: this.collapsed,
      gameOver: this.gameOver,
      cells: this.cells,
      items: this.items,
      irons: this.irons,
    };
  }
}

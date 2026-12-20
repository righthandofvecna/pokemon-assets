/**
 * PIXI-based renderer for the DPPt mining minigame.
 * Renders the crack bar, grid, rotated items, connected iron plates, hover preview,
 * tool strike animations, debris particles, and end-of-game banner.
 */

import { Tool } from "./mining-model.mjs";
import { MODULENAME } from "../utils.mjs";

export const CELL_SIZE = 32; // pixels per grid cell
export const STRESS_BAR_HEIGHT = 28; // top crack bar height

const IMG_BASE = `modules/${MODULENAME}/img/mining`;

// Depth mapping: 1 = lightest (dirt_crack), 6 = heaviest (rock_pebble_3)
const WALL_TILE_PATHS = {
  1: `${IMG_BASE}/dirt_crack.png`,
  2: `${IMG_BASE}/dirt_pebble.png`,
  3: `${IMG_BASE}/rock_crack.png`,
  4: `${IMG_BASE}/rock_pebble_1.png`,
  5: `${IMG_BASE}/rock_pebble_2.png`,
  6: `${IMG_BASE}/rock_pebble_3.png`,
};

const BG_TILE_PATH = `${IMG_BASE}/background_tile.png`;
const PICK_IDLE_PATH = `${IMG_BASE}/pickaxe_idle.png`;
const PICK_STRIKE_PATH = `${IMG_BASE}/pickaxe_strike.png`;
const HAMMER_IDLE_PATH = `${IMG_BASE}/hammer_idle.png`;
const HAMMER_STRIKE_PATH = `${IMG_BASE}/hammer_strike.png`;

// Deterministic pseudo-random helper for consistent iron/wall speckles
function cellHash(x, y, salt = 0) {
  let n = Math.imul(x + 17, 374761393) + Math.imul(y + 31, 668265263) + Math.imul(salt + 7, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff;
}

export class MiningRenderer {
  /**
   * @param {HTMLElement} container DOM element to attach the PIXI canvas to
   * @param {import("./mining-model.mjs").MiningGrid} model
   * @param {Object} [opts={}]
   * @param {Function} [opts.onHit] callback(x, y, tool) when the player clicks a cell
   */
  constructor(container, model, { onHit } = {}) {
    this.container = container;
    this.model = model;
    this.onHit = onHit;
    this.currentTool = Tool.PICK;
    this.destroyed = false;

    this.app = null;
    /** @type {Object<string, PIXI.Texture>} */
    this.wallTextures = {};
    /** @type {PIXI.Texture|null} */
    this.bgTexture = null;
    /** @type {{ idle: PIXI.Texture|null, strike: PIXI.Texture|null }} */
    this.pickTextures = { idle: null, strike: null };
    /** @type {{ idle: PIXI.Texture|null, strike: PIXI.Texture|null }} */
    this.hammerTextures = { idle: null, strike: null };

    // Layers
    this.boardContainer = null;
    this.bgLayer = null;
    this.itemLayer = null;
    this.gridLayer = null;
    this.effectLayer = null;
    this.uiLayer = null;

    // Grid sprite refs [y][x]
    this.cellSprites = [];

    // Crack bar
    this.crackGraphics = null;
    this.stressDangerOverlay = null;

    // Cursor highlight
    this.cursorHighlight = null;
    this.hoveredCell = null;
  }

  /**
   * Switch active tool and refresh cursor preview if hovering.
   * @param {Tool} tool
   */
  setTool(tool) {
    if (tool !== Tool.PICK && tool !== Tool.HAMMER) return;
    this.currentTool = tool;
    if (this.hoveredCell && this.cursorHighlight && !this.model.gameOver) {
      this.#drawCursorHighlight(this.hoveredCell.x, this.hoveredCell.y);
    }
  }

  /**
   * Initialize and render the mining board.
   */
  async init() {
    const gridW = this.model.width * CELL_SIZE;
    const gridH = this.model.height * CELL_SIZE;
    const totalW = gridW;
    const totalH = STRESS_BAR_HEIGHT + gridH;

    this.app = new PIXI.Application({
      width: totalW,
      height: totalH,
      backgroundColor: 0x3b2f26,
      resolution: 1,
      antialias: false,
      roundPixels: true,
    });
    this.container.appendChild(this.app.view);

    const loadTex = async (path) => {
      const tex = await PIXI.Assets.load(path);
      const base = tex instanceof PIXI.Texture ? tex.baseTexture : tex;
      base.scaleMode = PIXI.SCALE_MODES.NEAREST;
      return tex instanceof PIXI.Texture ? tex : new PIXI.Texture(base);
    };

    const loadPromises = [];
    for (const [depth, path] of Object.entries(WALL_TILE_PATHS)) {
      loadPromises.push(loadTex(path).then((t) => { this.wallTextures[depth] = t; }));
    }
    loadPromises.push(loadTex(BG_TILE_PATH).then((t) => { this.bgTexture = t; }));
    loadPromises.push(loadTex(PICK_IDLE_PATH).then((t) => { this.pickTextures.idle = t; }));
    loadPromises.push(loadTex(PICK_STRIKE_PATH).then((t) => { this.pickTextures.strike = t; }));
    loadPromises.push(loadTex(HAMMER_IDLE_PATH).then((t) => { this.hammerTextures.idle = t; }));
    loadPromises.push(loadTex(HAMMER_STRIKE_PATH).then((t) => { this.hammerTextures.strike = t; }));
    await Promise.all(loadPromises);

    if (this.destroyed || !this.app) return;

    // Board container shifted below the crack bar so shakes affect the whole wall cleanly
    this.boardContainer = new PIXI.Container();
    this.boardContainer.y = STRESS_BAR_HEIGHT;

    this.bgLayer = new PIXI.Container();
    this.itemLayer = new PIXI.Container();
    this.gridLayer = new PIXI.Container();
    this.effectLayer = new PIXI.Container();
    this.uiLayer = new PIXI.Container();

    this.boardContainer.addChild(this.bgLayer);
    this.boardContainer.addChild(this.itemLayer);
    this.boardContainer.addChild(this.gridLayer);
    this.boardContainer.addChild(this.effectLayer);

    this.app.stage.addChild(this.boardContainer);
    this.app.stage.addChild(this.uiLayer);

    this.#renderBackground();
    await this.#renderItems();
    if (this.destroyed || !this.app) return;

    this.#renderGrid();
    this.#renderCrackBar(gridW);
    this.#setupInteraction(gridW, gridH);
  }

  #renderBackground() {
    for (let y = 0; y < this.model.height; y++) {
      for (let x = 0; x < this.model.width; x++) {
        const sprite = new PIXI.Sprite(this.bgTexture);
        sprite.x = x * CELL_SIZE;
        sprite.y = y * CELL_SIZE;
        sprite.width = CELL_SIZE;
        sprite.height = CELL_SIZE;
        this.bgLayer.addChild(sprite);
      }
    }
  }

  async #renderItems() {
    // Render buried items aligned to their rotation and bounding box
    for (const item of this.model.items) {
      const shapeW = item.shape[0].length;
      const shapeH = item.shape.length;
      const rot = ((item.rotation ?? 0) % 4 + 4) % 4;
      const oddRot = rot % 2 === 1;

      if (item.img) {
        try {
          const tex = await PIXI.Assets.load(item.img);
          if (this.destroyed || !this.app) return;
          const baseTex = tex instanceof PIXI.Texture ? tex.baseTexture : tex;
          baseTex.scaleMode = PIXI.SCALE_MODES.NEAREST;
          const itemTex = tex instanceof PIXI.Texture ? tex : new PIXI.Texture(baseTex);

          const sprite = new PIXI.Sprite(itemTex);
          sprite.anchor.set(0.5, 0.5);
          sprite.x = (item.originX + shapeW / 2) * CELL_SIZE;
          sprite.y = (item.originY + shapeH / 2) * CELL_SIZE;
          sprite.width = (oddRot ? shapeH : shapeW) * CELL_SIZE;
          sprite.height = (oddRot ? shapeW : shapeH) * CELL_SIZE;
          sprite.rotation = rot * (Math.PI / 2);
          this.itemLayer.addChild(sprite);
          continue;
        } catch {
          // Fall through to placeholder
        }
      }

      // Fallback placeholder matching exact shape cells
      for (let sy = 0; sy < shapeH; sy++) {
        for (let sx = 0; sx < shapeW; sx++) {
          if (!item.shape[sy][sx]) continue;
          const g = new PIXI.Graphics();
          g.beginFill(0xdd8844);
          g.drawRoundedRect(
            (item.originX + sx) * CELL_SIZE + 2,
            (item.originY + sy) * CELL_SIZE + 2,
            CELL_SIZE - 4,
            CELL_SIZE - 4,
            4
          );
          g.endFill();
          g.lineStyle(1, 0xffe0aa, 0.6);
          g.drawRoundedRect(
            (item.originX + sx) * CELL_SIZE + 3,
            (item.originY + sy) * CELL_SIZE + 3,
            CELL_SIZE - 6,
            CELL_SIZE - 6,
            3
          );
          this.itemLayer.addChild(g);
        }
      }
    }

    // Connected iron plates using model.getIronConnections(x, y)
    for (const iron of this.model.irons) {
      for (let sy = 0; sy < iron.shape.length; sy++) {
        for (let sx = 0; sx < iron.shape[sy].length; sx++) {
          if (!iron.shape[sy][sx]) continue;
          const gx = iron.originX + sx;
          const gy = iron.originY + sy;
          const px = gx * CELL_SIZE;
          const py = gy * CELL_SIZE;
          const conn = this.model.getIronConnections(gx, gy);

          const g = new PIXI.Graphics();

          // Base metallic slab
          g.beginFill(0x7c7b78);
          g.drawRect(px, py, CELL_SIZE, CELL_SIZE);
          g.endFill();

          // Subtle pixel speckles
          for (let i = 0; i < 6; i++) {
            const h1 = cellHash(gx, gy, i * 2);
            const h2 = cellHash(gx, gy, i * 2 + 1);
            const sxPos = px + 4 + Math.floor(h1 * (CELL_SIZE - 10));
            const syPos = py + 4 + Math.floor(h2 * (CELL_SIZE - 10));
            const light = i % 2 === 0;
            g.beginFill(light ? 0xa3a19b : 0x5c5b58, 0.8);
            g.drawRect(sxPos, syPos, 2, 2);
            g.endFill();
          }

          // Top/left highlight bevel on exposed edges
          g.beginFill(0xb0aea8);
          if (!conn.top) g.drawRect(px, py + 2, CELL_SIZE, 2);
          if (!conn.left) g.drawRect(px + 2, py, 2, CELL_SIZE);
          g.endFill();

          // Bottom/right shadow bevel on exposed edges
          g.beginFill(0x52504c);
          if (!conn.bottom) g.drawRect(px, py + CELL_SIZE - 4, CELL_SIZE, 2);
          if (!conn.right) g.drawRect(px + CELL_SIZE - 4, py, 2, CELL_SIZE);
          g.endFill();

          // Dark outer outline on exposed edges
          g.beginFill(0x2f2d2a);
          if (!conn.top) g.drawRect(px, py, CELL_SIZE, 2);
          if (!conn.bottom) g.drawRect(px, py + CELL_SIZE - 2, CELL_SIZE, 2);
          if (!conn.left) g.drawRect(px, py, 2, CELL_SIZE);
          if (!conn.right) g.drawRect(px + CELL_SIZE - 2, py, 2, CELL_SIZE);
          g.endFill();

          this.itemLayer.addChild(g);
        }
      }
    }
  }

  #renderGrid() {
    this.cellSprites = [];
    for (let y = 0; y < this.model.height; y++) {
      this.cellSprites[y] = [];
      for (let x = 0; x < this.model.width; x++) {
        const cell = this.model.getCell(x, y);
        const sprite = new PIXI.Sprite(this.#getWallTexture(cell.depth));
        sprite.x = x * CELL_SIZE;
        sprite.y = y * CELL_SIZE;
        sprite.width = CELL_SIZE;
        sprite.height = CELL_SIZE;
        this.gridLayer.addChild(sprite);
        this.cellSprites[y][x] = sprite;
      }
    }

    // Subtle crisp grid lines so cells read clearly
    const gridLines = new PIXI.Graphics();
    gridLines.lineStyle(1, 0x2a1f16, 0.22);
    const gridW = this.model.width * CELL_SIZE;
    const gridH = this.model.height * CELL_SIZE;
    for (let x = 1; x < this.model.width; x++) {
      gridLines.moveTo(x * CELL_SIZE, 0);
      gridLines.lineTo(x * CELL_SIZE, gridH);
    }
    for (let y = 1; y < this.model.height; y++) {
      gridLines.moveTo(0, y * CELL_SIZE);
      gridLines.lineTo(gridW, y * CELL_SIZE);
    }
    this.gridLayer.addChild(gridLines);
  }

  #getWallTexture(depth) {
    if (depth <= 0) return PIXI.Texture.EMPTY;
    return this.wallTextures[depth] ?? this.wallTextures[6] ?? PIXI.Texture.EMPTY;
  }

  #renderCrackBar(barWidth) {
    // Rock-colored top bar background
    const bg = new PIXI.Graphics();
    bg.beginFill(0xa68e67);
    bg.drawRect(0, 0, barWidth, STRESS_BAR_HEIGHT - 2);
    bg.endFill();

    // Subtle top bevel & bottom ledge
    bg.beginFill(0xc2aa82);
    bg.drawRect(0, 0, barWidth, 3);
    bg.endFill();
    bg.beginFill(0x6e5b3f);
    bg.drawRect(0, STRESS_BAR_HEIGHT - 5, barWidth, 3);
    bg.endFill();
    bg.beginFill(0x2a1f16);
    bg.drawRect(0, STRESS_BAR_HEIGHT - 2, barWidth, 2);
    bg.endFill();

    // Decorative rock speckles across the crack bar
    const speckCount = Math.floor(barWidth / 14);
    for (let i = 0; i < speckCount; i++) {
      const sx = 6 + Math.floor(cellHash(i, 3, 11) * (barWidth - 12));
      const sy = 5 + Math.floor(cellHash(i, 5, 19) * (STRESS_BAR_HEIGHT - 12));
      bg.beginFill(i % 2 === 0 ? 0x8d7652 : 0xbba37a, 0.7);
      bg.drawRect(sx, sy, 3, 2);
      bg.endFill();
    }

    this.uiLayer.addChild(bg);

    this.stressDangerOverlay = new PIXI.Graphics();
    this.stressDangerOverlay.beginFill(0xff3b2f, 0.18);
    this.stressDangerOverlay.drawRect(0, 0, barWidth, STRESS_BAR_HEIGHT - 2);
    this.stressDangerOverlay.endFill();
    this.stressDangerOverlay.visible = false;
    this.uiLayer.addChild(this.stressDangerOverlay);

    this.crackGraphics = new PIXI.Graphics();
    this.uiLayer.addChild(this.crackGraphics);
    this.#updateCrackBar(0);
  }

  #updateCrackBar(stress) {
    if (!this.crackGraphics) return;
    const g = this.crackGraphics;
    g.clear();

    const barWidth = this.model.width * CELL_SIZE;
    const ratio = Math.max(0, Math.min(1, stress / Math.max(1, this.model.stressMax)));
    this.stressDangerOverlay.visible = ratio >= 0.75;

    if (ratio <= 0) return;

    // Jagged zig-zag crack advancing from right to left (DPPt style)
    const step = 12;
    const midY = Math.floor((STRESS_BAR_HEIGHT - 2) / 2);
    const crackLength = Math.max(step, ratio * barWidth);
    const startX = barWidth;
    const endX = Math.max(0, barWidth - crackLength);

    const points = [];
    let x = startX;
    let idx = 0;
    while (x > endX) {
      const yOffset = idx === 0 ? 0 : (idx % 2 === 1 ? -6 : 6);
      points.push({ x, y: midY + yOffset });
      x -= step;
      idx++;
    }
    points.push({ x: endX, y: midY + (idx % 2 === 1 ? -4 : 4) });

    // Light bevel edge below the crack
    g.lineStyle(2, 0xe0cda8, 0.55);
    g.moveTo(points[0].x, points[0].y + 3);
    for (let i = 1; i < points.length; i++) {
      g.lineTo(points[i].x, points[i].y + 3);
    }

    // Dark crack interior
    g.lineStyle(ratio >= 0.75 ? 5 : 4, 0x2b2019, 1);
    g.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      g.lineTo(points[i].x, points[i].y);
    }

    // Deep inner core
    g.lineStyle(2, ratio >= 0.85 ? 0x4b120e : 0x160f0b, 1);
    g.moveTo(points[0].x, points[0].y + 1);
    for (let i = 1; i < points.length; i++) {
      g.lineTo(points[i].x, points[i].y + 1);
    }
  }

  #setupInteraction(gridW, gridH) {
    this.gridLayer.eventMode = "static";
    this.gridLayer.cursor = "crosshair";
    this.gridLayer.hitArea = new PIXI.Rectangle(0, 0, gridW, gridH);

    this.cursorHighlight = new PIXI.Graphics();
    this.cursorHighlight.visible = false;
    this.effectLayer.addChild(this.cursorHighlight);

    this.gridLayer.on("pointermove", (e) => this.#onPointerMove(e));
    this.gridLayer.on("pointerdown", (e) => this.#onPointerDown(e));
    this.gridLayer.on("pointerleave", () => {
      if (this.cursorHighlight) this.cursorHighlight.visible = false;
      this.hoveredCell = null;
    });
  }

  #onPointerMove(e) {
    if (this.model.gameOver) {
      this.cursorHighlight.visible = false;
      this.hoveredCell = null;
      return;
    }

    const pos = e.getLocalPosition(this.gridLayer);
    const gx = Math.floor(pos.x / CELL_SIZE);
    const gy = Math.floor(pos.y / CELL_SIZE);

    if (gx < 0 || gx >= this.model.width || gy < 0 || gy >= this.model.height) {
      this.cursorHighlight.visible = false;
      this.hoveredCell = null;
      return;
    }

    this.hoveredCell = { x: gx, y: gy };
    this.#drawCursorHighlight(gx, gy);
  }

  #drawCursorHighlight(gx, gy) {
    const g = this.cursorHighlight;
    g.clear();
    g.visible = true;

    const isHammer = this.currentTool === Tool.HAMMER;
    const fill = isHammer ? 0xff7744 : 0x55aaff;
    const border = isHammer ? 0xffaa66 : 0xaaddff;

    const affected = this.model.getAffectedCells(gx, gy, this.currentTool);
    for (const { x, y, strength } of affected) {
      if (x < 0 || x >= this.model.width || y < 0 || y >= this.model.height) continue;
      const isCenter = x === gx && y === gy;
      const alpha = isCenter ? 0.34 : strength === 2 ? 0.24 : 0.14;
      g.beginFill(fill, alpha);
      g.drawRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      g.endFill();
      if (isCenter) {
        g.lineStyle(2, border, 0.85);
        g.drawRect(x * CELL_SIZE + 1, y * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
        g.lineStyle(0);
      }
    }
  }

  #onPointerDown(e) {
    if (this.model.gameOver) return;
    const pos = e.getLocalPosition(this.gridLayer);
    const gx = Math.floor(pos.x / CELL_SIZE);
    const gy = Math.floor(pos.y / CELL_SIZE);

    if (gx < 0 || gx >= this.model.width || gy < 0 || gy >= this.model.height) return;
    this.onHit?.(gx, gy, this.currentTool);
  }

  /**
   * Apply a hit result from the model and animate it.
   * @param {import("./mining-model.mjs").HitResult} result
   * @param {number} hitX
   * @param {number} hitY
   * @param {Tool} [tool=this.currentTool]
   */
  async applyHitResult(result, hitX, hitY, tool = this.currentTool) {
    if (!result || this.destroyed) return;

    this.#playToolSwing(hitX, hitY, tool, false);
    this.#playHitBurst(hitX, hitY, tool);
    this.#playDebrisParticles(hitX, hitY, tool === Tool.HAMMER ? 8 : 5);
    this.#playMicroShake(tool === Tool.HAMMER ? 5 : 2.5, tool === Tool.HAMMER ? 10 : 6);

    for (const { x, y, newDepth } of result.damaged) {
      const sprite = this.cellSprites[y]?.[x];
      if (!sprite) continue;
      sprite.texture = this.#getWallTexture(newDepth);
    }

    if (result.ironHit) {
      this.#playIronDing(hitX, hitY);
    }

    for (const item of result.foundItems) {
      this.#playItemFoundEffect(item);
    }

    this.#updateCrackBar(result.stress);

    if (this.model.gameOver && this.cursorHighlight) {
      this.cursorHighlight.visible = false;
    }

    if (result.collapsed) {
      await this.#playCollapseAnimation();
    }
  }

  /**
   * Show a nearby player's assist hit.
   * @param {number} x
   * @param {number} y
   * @param {import("./mining-model.mjs").HitResult} result
   */
  async showAssistHit(x, y, result) {
    if (!result || this.destroyed) return;

    this.#playToolSwing(x, y, Tool.PICK, true);
    this.#playHitBurst(x, y, Tool.PICK);
    this.#playDebrisParticles(x, y, 4);

    for (const { x: cx, y: cy, newDepth } of result.damaged) {
      const sprite = this.cellSprites[cy]?.[cx];
      if (!sprite) continue;
      sprite.texture = this.#getWallTexture(newDepth);
    }

    for (const item of result.foundItems) {
      this.#playItemFoundEffect(item);
    }

    if (result.ironHit) {
      this.#playIronDing(x, y);
    }

    if (this.model.gameOver && this.cursorHighlight) {
      this.cursorHighlight.visible = false;
    }
  }

  /**
   * Display a centered win/collapse banner over the mining grid.
   * @param {string} text
   * @param {number} [accentColor=0xffffff]
   */
  showEndBanner(text, accentColor = 0xffffff) {
    if (this.destroyed || !this.effectLayer) return;

    const gridW = this.model.width * CELL_SIZE;
    const gridH = this.model.height * CELL_SIZE;
    const bannerW = Math.min(gridW - 32, 280);
    const bannerH = 54;
    const bx = (gridW - bannerW) / 2;
    const by = (gridH - bannerH) / 2;

    const container = new PIXI.Container();
    const bg = new PIXI.Graphics();
    bg.beginFill(0x1f1928, 0.9);
    bg.lineStyle(2, accentColor, 0.95);
    bg.drawRoundedRect(bx, by, bannerW, bannerH, 8);
    bg.endFill();
    container.addChild(bg);

    const label = new PIXI.Text(text, {
      fontSize: 18,
      fontWeight: "bold",
      fill: accentColor,
      fontFamily: "sans-serif",
      align: "center",
    });
    label.anchor.set(0.5);
    label.x = gridW / 2;
    label.y = gridH / 2;
    container.addChild(label);

    this.effectLayer.addChild(container);
  }

  // --- Animation Effects ---

  #playToolSwing(x, y, tool, isAssist) {
    const texSet = tool === Tool.HAMMER ? this.hammerTextures : this.pickTextures;
    if (!texSet.idle || !texSet.strike || !this.effectLayer) return;

    const sprite = new PIXI.Sprite(texSet.idle);
    sprite.anchor.set(0.5, 0.5);
    const cx = (x + 0.5) * CELL_SIZE + 8;
    const cy = (y + 0.5) * CELL_SIZE - 4;
    sprite.x = cx;
    sprite.y = cy;
    sprite.width = CELL_SIZE + 8;
    sprite.height = CELL_SIZE + 8;
    if (isAssist) {
      sprite.tint = 0x88ccff;
      sprite.alpha = 0.85;
    }
    this.effectLayer.addChild(sprite);

    let frame = 0;
    const total = 14;
    const animate = () => {
      if (this.destroyed || !this.app) return;
      frame++;
      if (frame === 4) {
        sprite.texture = texSet.strike;
        sprite.x = cx - 4;
        sprite.y = cy + 6;
      } else if (frame >= 9) {
        sprite.alpha = (isAssist ? 0.85 : 1) * (1 - (frame - 9) / (total - 9));
      }
      if (frame >= total) {
        sprite.parent?.removeChild(sprite);
        sprite.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playHitBurst(x, y, tool) {
    if (!this.effectLayer) return;
    const cx = (x + 0.5) * CELL_SIZE;
    const cy = (y + 0.5) * CELL_SIZE;
    const isHammer = tool === Tool.HAMMER;
    const color = isHammer ? 0xffaa66 : 0x99ccff;

    const burst = new PIXI.Graphics();
    this.effectLayer.addChild(burst);

    let frame = 0;
    const total = isHammer ? 12 : 10;
    const animate = () => {
      if (this.destroyed || !this.app) return;
      frame++;
      const t = frame / total;
      burst.clear();
      if (isHammer) {
        const radius = 6 + t * 22;
        burst.lineStyle(3 * (1 - t) + 1, color, 1 - t);
        burst.drawCircle(cx, cy, radius);
      } else {
        const len = 4 + t * 14;
        burst.lineStyle(2, color, 1 - t);
        burst.moveTo(cx - len, cy);
        burst.lineTo(cx + len, cy);
        burst.moveTo(cx, cy - len);
        burst.lineTo(cx, cy + len);
      }
      if (frame >= total) {
        burst.parent?.removeChild(burst);
        burst.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playDebrisParticles(x, y, count) {
    if (!this.effectLayer) return;
    const cx = (x + 0.5) * CELL_SIZE;
    const cy = (y + 0.5) * CELL_SIZE;
    const colors = [0xc2a878, 0x8d7652, 0x6e5b3f, 0xd8c39b];

    const particles = Array.from({ length: count }, (_, i) => {
      const g = new PIXI.Graphics();
      const size = 2 + Math.floor(Math.random() * 3);
      g.beginFill(colors[i % colors.length]);
      g.drawRect(0, 0, size, size);
      g.endFill();
      g.x = cx;
      g.y = cy;
      this.effectLayer.addChild(g);
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.4;
      return {
        g,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.8,
      };
    });

    let frame = 0;
    const total = 18;
    const animate = () => {
      if (this.destroyed || !this.app) return;
      frame++;
      const alpha = 1 - frame / total;
      for (const p of particles) {
        p.vy += 0.25;
        p.g.x += p.vx;
        p.g.y += p.vy;
        p.g.alpha = alpha;
      }
      if (frame >= total) {
        for (const p of particles) {
          p.g.parent?.removeChild(p.g);
          p.g.destroy();
        }
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playMicroShake(intensity, frames) {
    if (!this.boardContainer) return;
    let frame = 0;
    const animate = () => {
      if (this.destroyed || !this.app || !this.boardContainer) return;
      frame++;
      const fade = 1 - frame / frames;
      this.boardContainer.x = (Math.random() - 0.5) * intensity * fade;
      this.boardContainer.y = STRESS_BAR_HEIGHT + (Math.random() - 0.5) * intensity * fade;
      if (frame >= frames) {
        this.boardContainer.x = 0;
        this.boardContainer.y = STRESS_BAR_HEIGHT;
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playIronDing(x, y) {
    if (!this.effectLayer) return;
    const cx = (x + 0.5) * CELL_SIZE;
    const cy = (y + 0.5) * CELL_SIZE;

    const flash = new PIXI.Graphics();
    this.effectLayer.addChild(flash);

    let frame = 0;
    const total = 12;
    const animate = () => {
      if (this.destroyed || !this.app) return;
      frame++;
      const t = frame / total;
      flash.clear();
      flash.lineStyle(2, 0xffffff, 1 - t);
      const r = 4 + t * 18;
      flash.drawCircle(cx, cy, r);
      flash.moveTo(cx - r, cy - r * 0.6);
      flash.lineTo(cx + r, cy + r * 0.6);
      if (frame >= total) {
        flash.parent?.removeChild(flash);
        flash.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playItemFoundEffect(item) {
    if (!this.effectLayer) return;
    const cx = (item.originX + item.shape[0].length / 2) * CELL_SIZE;
    const cy = (item.originY + item.shape.length / 2) * CELL_SIZE;
    const sparkle = new PIXI.Graphics();
    this.effectLayer.addChild(sparkle);

    let frame = 0;
    const total = 26;
    const animate = () => {
      if (this.destroyed || !this.app) return;
      frame++;
      const t = frame / total;
      sparkle.clear();
      sparkle.lineStyle(3 * (1 - t) + 1, 0xffee55, 1 - t);
      sparkle.drawCircle(cx, cy, 8 + t * 34);

      // 4 orbiting star points
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2 + t * 2.2;
        const px = cx + Math.cos(angle) * (10 + t * 26);
        const py = cy + Math.sin(angle) * (10 + t * 26);
        sparkle.beginFill(0xffffff, 1 - t);
        sparkle.drawRect(px - 2, py - 2, 4, 4);
        sparkle.endFill();
      }

      if (frame >= total) {
        sparkle.parent?.removeChild(sparkle);
        sparkle.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  async #playCollapseAnimation() {
    if (!this.boardContainer || !this.effectLayer) return;
    let frame = 0;
    return new Promise((resolve) => {
      const shake = () => {
        if (this.destroyed || !this.app || !this.boardContainer) {
          resolve();
          return;
        }
        frame++;
        const intensity = Math.max(0, 10 - frame * 0.25);
        this.boardContainer.x = (Math.random() - 0.5) * intensity;
        this.boardContainer.y = STRESS_BAR_HEIGHT + (Math.random() - 0.5) * intensity;

        if (frame >= 40) {
          this.boardContainer.x = 0;
          this.boardContainer.y = STRESS_BAR_HEIGHT;

          const overlay = new PIXI.Graphics();
          overlay.beginFill(0x000000, 0.55);
          overlay.drawRect(0, 0, this.model.width * CELL_SIZE, this.model.height * CELL_SIZE);
          overlay.endFill();
          this.effectLayer.addChild(overlay);

          resolve();
          return;
        }
        requestAnimationFrame(shake);
      };
      requestAnimationFrame(shake);
    });
  }

  /**
   * Destroy the renderer and clean up.
   */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.app?.destroy(true, { children: true });
    this.app = null;
  }
}

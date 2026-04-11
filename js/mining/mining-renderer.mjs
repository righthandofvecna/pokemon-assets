/**
 * PIXI-based renderer for the DPPt mining minigame.
 * Renders the grid, items, iron, tools, stress bar, and animations.
 */

import { Tool } from "./mining-model.mjs";
import { MODULENAME } from "../utils.mjs";

const CELL_SIZE = 32; // pixels per grid cell
const IMG_BASE = `modules/${MODULENAME}/img/mining`;

// Individual wall tile images (16×16 originals, drawn scaled to CELL_SIZE)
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
const PICK_PATH = `${IMG_BASE}/pickaxe.png`;
const HAMMER_PATH = `${IMG_BASE}/hammer.png`;

export class MiningRenderer {
  /**
   * @param {HTMLElement} container DOM element to attach the PIXI canvas to
   * @param {import("./mining-model.mjs").MiningGrid} model
   * @param {Object} opts
   * @param {Function} opts.onHit callback(x, y, tool) when the player clicks a cell
   * @param {Function} opts.onToolChange callback(tool) when tool switches
   */
  constructor(container, model, { onHit, onToolChange } = {}) {
    this.container = container;
    this.model = model;
    this.onHit = onHit;
    this.onToolChange = onToolChange;
    this.currentTool = Tool.PICK;
    this.destroyed = false;

    // PIXI containers
    this.app = null;
    /** @type {Object<string, PIXI.Texture>} wall depth textures keyed by depth 1-6 */
    this.wallTextures = {};
    /** @type {PIXI.Texture} background tile for excavated cells */
    this.bgTexture = null;
    /** @type {PIXI.Texture} */
    this.pickTexture = null;
    /** @type {PIXI.Texture} */
    this.hammerTexture = null;

    /** @type {PIXI.Container} */
    this.itemLayer = null;
    /** @type {PIXI.Container} */
    this.gridLayer = null;
    /** @type {PIXI.Container} */
    this.effectLayer = null;
    /** @type {PIXI.Container} */
    this.uiLayer = null;

    // Grid sprite references for updates
    this.cellSprites = []; // [y][x]

    // Stress bar
    this.stressBarSprites = [];

    // Cursor
    this.cursorSprite = null;
    this.cursorHighlight = null;
    this.hoveredCell = null;
  }

  /**
   * Initialize and render the mining grid.
   */
  async init() {
    const gridW = this.model.width * CELL_SIZE;
    const gridH = this.model.height * CELL_SIZE;
    const stressBarH = 24;
    const toolBarH = 48;
    const totalW = gridW;
    const totalH = gridH + stressBarH + toolBarH;

    this.app = new PIXI.Application({
      width: totalW,
      height: totalH,
      backgroundColor: 0x3a9e9e,
      resolution: 1,
      antialias: false,
      roundPixels: true,
    });
    this.container.appendChild(this.app.view);

    // Load individual tile textures
    const loadTex = async (path) => {
      const tex = await PIXI.Assets.load(path);
      const base = tex instanceof PIXI.Texture ? tex.baseTexture : tex;
      base.scaleMode = PIXI.SCALE_MODES.NEAREST;
      return tex instanceof PIXI.Texture ? tex : new PIXI.Texture(base);
    };

    const loadPromises = [];
    for (const [depth, path] of Object.entries(WALL_TILE_PATHS)) {
      loadPromises.push(loadTex(path).then(t => { this.wallTextures[depth] = t; }));
    }
    loadPromises.push(loadTex(BG_TILE_PATH).then(t => { this.bgTexture = t; }));
    loadPromises.push(loadTex(PICK_PATH).then(t => { this.pickTexture = t; }));
    loadPromises.push(loadTex(HAMMER_PATH).then(t => { this.hammerTexture = t; }));
    await Promise.all(loadPromises);

    // Build layers — order matters: bg → items → grid → effects → ui
    this.bgLayer = new PIXI.Container();
    this.itemLayer = new PIXI.Container();
    this.gridLayer = new PIXI.Container();
    this.effectLayer = new PIXI.Container();
    this.uiLayer = new PIXI.Container();

    this.app.stage.addChild(this.bgLayer);
    this.app.stage.addChild(this.itemLayer);
    this.app.stage.addChild(this.gridLayer);
    this.app.stage.addChild(this.effectLayer);
    this.app.stage.addChild(this.uiLayer);

    this.#renderBackground(gridW, gridH);
    await this.#renderItems();
    this.#renderGrid();
    this.#renderStressBar(gridH);
    this.#renderToolBar(gridH + stressBarH);
    this.#setupInteraction();
  }

  #renderBackground(gridW, gridH) {
    // Tile the background across the entire grid area so excavated cells show it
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
    // Load and render each item's image, stretched to fill its shape bounding box
    for (const item of this.model.items) {
      const shapeW = item.shape[0].length;
      const shapeH = item.shape.length;

      if (item.img) {
        try {
          const tex = await PIXI.Assets.load(item.img);
          const baseTex = tex instanceof PIXI.Texture ? tex.baseTexture : tex;
          baseTex.scaleMode = PIXI.SCALE_MODES.NEAREST;
          const itemTex = tex instanceof PIXI.Texture ? tex : new PIXI.Texture(baseTex);

          const sprite = new PIXI.Sprite(itemTex);
          sprite.x = item.originX * CELL_SIZE;
          sprite.y = item.originY * CELL_SIZE;
          sprite.width = shapeW * CELL_SIZE;
          sprite.height = shapeH * CELL_SIZE;
          this.itemLayer.addChild(sprite);
          continue;
        } catch { /* fall through to placeholder */ }
      }

      // Fallback: colored cells
      const color = 0xdd8844;
      for (let sy = 0; sy < shapeH; sy++) {
        for (let sx = 0; sx < shapeW; sx++) {
          if (!item.shape[sy][sx]) continue;
          const g = new PIXI.Graphics();
          g.beginFill(color);
          g.drawRect(
            (item.originX + sx) * CELL_SIZE + 2,
            (item.originY + sy) * CELL_SIZE + 2,
            CELL_SIZE - 4, CELL_SIZE - 4
          );
          g.endFill();
          this.itemLayer.addChild(g);
        }
      }
    }

    // Iron pieces as dark grey cells
    for (const iron of this.model.irons) {
      for (let sy = 0; sy < iron.shape.length; sy++) {
        for (let sx = 0; sx < iron.shape[sy].length; sx++) {
          if (!iron.shape[sy][sx]) continue;
          const g = new PIXI.Graphics();
          g.beginFill(0x666666);
          g.drawRect(
            (iron.originX + sx) * CELL_SIZE,
            (iron.originY + sy) * CELL_SIZE,
            CELL_SIZE, CELL_SIZE
          );
          g.endFill();
          // Add a metallic highlight
          g.beginFill(0x888888);
          g.drawRect(
            (iron.originX + sx) * CELL_SIZE + 2,
            (iron.originY + sy) * CELL_SIZE + 2,
            CELL_SIZE - 8, CELL_SIZE - 8
          );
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
  }

  #getWallTexture(depth) {
    if (depth <= 0) return PIXI.Texture.EMPTY;
    return this.wallTextures[depth] ?? this.wallTextures[6] ?? PIXI.Texture.EMPTY;
  }

  #renderStressBar(yOffset) {
    this.stressBarY = yOffset;
    const barWidth = this.model.width * CELL_SIZE;
    const segmentCount = this.model.stressMax;
    const segmentW = Math.max(2, barWidth / segmentCount);

    // Background bar
    const bg = new PIXI.Graphics();
    bg.beginFill(0x333333);
    bg.drawRect(0, yOffset, barWidth, 20);
    bg.endFill();
    this.uiLayer.addChild(bg);

    this.stressBarSprites = [];
    for (let i = 0; i < segmentCount; i++) {
      const seg = new PIXI.Graphics();
      const xPos = i * segmentW;
      seg.beginFill(0x44aa44);
      seg.drawRect(xPos + 1, yOffset + 2, segmentW - 2, 16);
      seg.endFill();
      seg.visible = false;
      this.uiLayer.addChild(seg);
      this.stressBarSprites.push(seg);
    }

    // Border
    const border = new PIXI.Graphics();
    border.lineStyle(2, 0xaaaaaa);
    border.drawRect(0, yOffset, barWidth, 20);
    this.uiLayer.addChild(border);
  }

  #renderToolBar(yOffset) {
    const gridW = this.model.width * CELL_SIZE;

    // Pick button
    this.pickBtn = this.#createToolButton(
      this.pickTexture, "Pick (1)", gridW / 2 - 80, yOffset + 4, Tool.PICK
    );

    // Hammer button
    this.hammerBtn = this.#createToolButton(
      this.hammerTexture, "Hammer (4)", gridW / 2 + 16, yOffset + 4, Tool.HAMMER
    );

    this.#updateToolHighlight();
  }

  #createToolButton(texture, label, x, y, tool) {
    const container = new PIXI.Container();
    container.x = x;
    container.y = y;
    container.eventMode = "static";
    container.cursor = "pointer";

    // Background
    const bg = new PIXI.Graphics();
    bg.beginFill(0x555555);
    bg.drawRoundedRect(0, 0, 64, 40, 4);
    bg.endFill();
    container.addChild(bg);

    // Icon
    const icon = new PIXI.Sprite(texture);
    icon.x = 4;
    icon.y = 4;
    icon.width = 32;
    icon.height = 32;
    container.addChild(icon);

    // Cost label
    const text = new PIXI.Text(
      label.split("(")[1]?.replace(")", "") ?? "",
      { fontSize: 12, fill: 0xffffff, fontFamily: "monospace" },
    );
    text.x = 38;
    text.y = 14;
    container.addChild(text);

    container.on("pointerdown", () => {
      this.currentTool = tool;
      this.#updateToolHighlight();
      this.onToolChange?.(tool);
    });

    container.bg = bg;
    this.uiLayer.addChild(container);
    return container;
  }

  #updateToolHighlight() {
    const activeBg = 0x886622;
    const inactiveBg = 0x555555;
    this.pickBtn.bg.clear();
    this.pickBtn.bg.beginFill(this.currentTool === Tool.PICK ? activeBg : inactiveBg);
    this.pickBtn.bg.drawRoundedRect(0, 0, 64, 40, 4);
    this.pickBtn.bg.endFill();

    this.hammerBtn.bg.clear();
    this.hammerBtn.bg.beginFill(this.currentTool === Tool.HAMMER ? activeBg : inactiveBg);
    this.hammerBtn.bg.drawRoundedRect(0, 0, 64, 40, 4);
    this.hammerBtn.bg.endFill();
  }

  #setupInteraction() {
    // Make the grid interactive
    this.gridLayer.eventMode = "static";
    this.gridLayer.hitArea = new PIXI.Rectangle(
      0, 0,
      this.model.width * CELL_SIZE,
      this.model.height * CELL_SIZE
    );

    // Cursor highlight
    this.cursorHighlight = new PIXI.Graphics();
    this.cursorHighlight.visible = false;
    this.effectLayer.addChild(this.cursorHighlight);

    this.gridLayer.on("pointermove", (e) => this.#onPointerMove(e));
    this.gridLayer.on("pointerdown", (e) => this.#onPointerDown(e));
    this.gridLayer.on("pointerleave", () => {
      this.cursorHighlight.visible = false;
      this.hoveredCell = null;
    });
  }

  #onPointerMove(e) {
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

    const affected = this.#getAffectedCells(gx, gy, this.currentTool);
    for (const { x, y, strength } of affected) {
      if (x < 0 || x >= this.model.width || y < 0 || y >= this.model.height) continue;
      const a = strength === 2 ? 0.35 : 0.2;
      g.beginFill(0xffff00, a);
      g.drawRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      g.endFill();
    }
  }

  #getAffectedCells(x, y, tool) {
    const cells = [{ x, y, strength: 2 }];
    const ortho = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    const diag = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

    if (tool === Tool.PICK) {
      for (const [dx, dy] of ortho) cells.push({ x: x + dx, y: y + dy, strength: 1 });
    } else {
      for (const [dx, dy] of ortho) cells.push({ x: x + dx, y: y + dy, strength: 2 });
      for (const [dx, dy] of diag) cells.push({ x: x + dx, y: y + dy, strength: 1 });
    }
    return cells;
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
   */
  async applyHitResult(result, hitX, hitY) {
    if (!result) return;

    // Play crack animation at hit point
    this.#playCrackEffect(hitX, hitY);

    // Update damaged cells
    for (const { x, y, newDepth } of result.damaged) {
      const sprite = this.cellSprites[y]?.[x];
      if (!sprite) continue;
      sprite.texture = this.#getWallTexture(newDepth);
    }

    // Iron hit effect
    if (result.ironHit) {
      this.#playIronDing(hitX, hitY);
    }

    // Item found sparkle
    for (const item of result.foundItems) {
      this.#playItemFoundEffect(item);
    }

    // Update stress bar
    this.#updateStressBar(result.stress);

    // Collapse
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
    // Show assist pickaxe as a tinted sprite
    const pick = new PIXI.Sprite(this.pickTexture ?? PIXI.Texture.EMPTY);
    pick.x = x * CELL_SIZE;
    pick.y = y * CELL_SIZE;
    pick.width = CELL_SIZE;
    pick.height = CELL_SIZE;
    pick.alpha = 0.6;
    pick.tint = 0x88bbff;
    this.effectLayer.addChild(pick);

    // Update cells
    if (result) {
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
    }

    // Fade out assist pickaxe
    let alpha = 0.8;
    const fade = () => {
      alpha -= 0.05;
      if (alpha <= 0) {
        this.effectLayer.removeChild(pick);
        pick.destroy();
        return;
      }
      pick.alpha = alpha;
      requestAnimationFrame(fade);
    };
    requestAnimationFrame(fade);
  }

  // --- Animation Effects ---

  #playCrackEffect(x, y) {
    const crack = new PIXI.Graphics();
    crack.beginFill(0xffffff, 0.7);
    crack.drawRect(x * CELL_SIZE + 4, y * CELL_SIZE + 4, CELL_SIZE - 8, CELL_SIZE - 8);
    crack.endFill();
    this.effectLayer.addChild(crack);

    let frame = 0;
    const animate = () => {
      frame++;
      crack.alpha = 0.7 * (1 - frame / 8);
      if (frame >= 8) {
        this.effectLayer.removeChild(crack);
        crack.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playIronDing(x, y) {
    const flash = new PIXI.Graphics();
    flash.beginFill(0xffffff, 0.6);
    flash.drawRect(x * CELL_SIZE - 2, y * CELL_SIZE - 2, CELL_SIZE + 4, CELL_SIZE + 4);
    flash.endFill();
    this.effectLayer.addChild(flash);

    let frame = 0;
    const animate = () => {
      frame++;
      flash.alpha = 0.6 * (1 - frame / 10);
      if (frame >= 10) {
        this.effectLayer.removeChild(flash);
        flash.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #playItemFoundEffect(item) {
    const cx = (item.originX + item.shape[0].length / 2) * CELL_SIZE;
    const cy = (item.originY + item.shape.length / 2) * CELL_SIZE;

    // Simple expanding ring sparkle
    const sparkle = new PIXI.Graphics();
    this.effectLayer.addChild(sparkle);

    let frame = 0;
    const animate = () => {
      frame++;
      const radius = frame * 2;
      sparkle.clear();
      sparkle.lineStyle(2, 0xffff44, 1 - frame / 20);
      sparkle.drawCircle(cx, cy, radius);
      if (frame >= 20) {
        this.effectLayer.removeChild(sparkle);
        sparkle.destroy();
        return;
      }
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  #updateStressBar(stress) {
    for (let i = 0; i < this.stressBarSprites.length; i++) {
      const seg = this.stressBarSprites[i];
      const filled = i < stress;
      seg.visible = filled;
      if (filled) {
        const t = i / this.model.stressMax;
        const r = Math.min(255, Math.floor(t * 2 * 255));
        const g = Math.min(255, Math.floor((1 - t) * 2 * 255));
        const color = (r << 16) | (g << 8) | 0x22;
        seg.clear();
        const segW = Math.max(2, (this.model.width * CELL_SIZE) / this.model.stressMax);
        seg.beginFill(color);
        seg.drawRect(i * segW + 1, this.stressBarY + 2, segW - 2, 16);
        seg.endFill();
      }
    }
  }

  async #playCollapseAnimation() {
    // Shake the grid
    const origX = this.gridLayer.x;
    const origY = this.gridLayer.y;
    let frame = 0;
    return new Promise(resolve => {
      const shake = () => {
        frame++;
        const intensity = Math.max(0, 8 - frame * 0.2);
        this.gridLayer.x = origX + (Math.random() - 0.5) * intensity;
        this.gridLayer.y = origY + (Math.random() - 0.5) * intensity;
        this.itemLayer.x = this.gridLayer.x;
        this.itemLayer.y = this.gridLayer.y;

        if (frame >= 40) {
          this.gridLayer.x = origX;
          this.gridLayer.y = origY;
          this.itemLayer.x = origX;
          this.itemLayer.y = origY;

          // Darken everything
          const overlay = new PIXI.Graphics();
          overlay.beginFill(0x000000, 0.5);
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

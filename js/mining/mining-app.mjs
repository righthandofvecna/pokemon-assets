/**
 * ApplicationV2 window for the DPPt mining minigame.
 * Hosts the PIXI renderer, manages tool selection, lifecycle, audio, and rewards.
 */

import { MODULENAME, DGANAME } from "../utils.mjs";
import { MiningGrid, Tool } from "./mining-model.mjs";
import { MiningRenderer, CELL_SIZE, STRESS_BAR_HEIGHT } from "./mining-renderer.mjs";
import {
  registerActiveMiner,
  unregisterActiveMiner,
  broadcastHit,
  broadcastStart,
  broadcastEnd,
  completeMiningSpot,
} from "./mining-socket.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const IMG_BASE = `modules/${MODULENAME}/img/mining`;
const SFX = Object.freeze({
  hit: `modules/${MODULENAME}/audio/bgs/hit.mp3`,
  hammer: `modules/${MODULENAME}/audio/bgs/field-move-rock-smash.mp3`,
  iron: `modules/${MODULENAME}/audio/bgs/wall-bump.mp3`,
  found: `modules/${MODULENAME}/audio/bgs/receive-item-bw.mp3`,
});

const TOOLBAR_HEIGHT = 56;
const WINDOW_CHROME_HEIGHT = 36;
const BORDER_PADDING = 8;

function getSfxVolume() {
  return game.modules.get(DGANAME)?.api?.VolumeSettings?.getVolume("sfx") ?? 0.5;
}

function playLocalSound(src) {
  if (!src) return;
  const volume = getSfxVolume();
  if (typeof Sequence === "function") {
    new Sequence({ moduleName: MODULENAME, softFail: true })
      .sound()
        .file(src)
        .locally(true)
        .volume(volume)
      .play();
    return;
  }
  foundry.audio?.AudioHelper?.play?.({ src, volume, autoplay: true, loop: false }, false);
}

export class MiningApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      tag: "div",
      classes: ["pokemon-assets", "mining-app"],
      window: {
        title: "POKEMON-ASSETS.Mining.Title",
        resizable: false,
        minimizable: true,
      },
      actions: {
        selectTool: MiningApp.#onSelectToolAction,
      },
    },
    { inplace: false }
  );

  static PARTS = {
    mining: {
      template: `modules/${MODULENAME}/templates/mining.hbs`,
    },
  };

  /**
   * @param {Object} [opts={}]
   * @param {Actor} [opts.actor] Actor to receive item rewards
   * @param {Token|null} [opts.token] Token for proximity detection (defaults to actor's active token)
   * @param {string[]} [opts.items=[]] Array of Foundry Item UUIDs
   * @param {number} [opts.width=12]
   * @param {number} [opts.height=10]
   * @param {number} [opts.ironCount=3]
   * @param {number} [opts.stressMax=50]
   * @param {number} [opts.pickCost=1]
   * @param {number} [opts.hammerCost=4]
   * @param {number} [opts.nearbyRadius=5]
   */
  constructor(opts = {}) {
    const gridW = (opts.width ?? 12) * CELL_SIZE;
    const gridH = (opts.height ?? 10) * CELL_SIZE;

    super({
      id: `mining-${foundry.utils.randomID()}`,
      position: {
        width: gridW + BORDER_PADDING * 2,
        height: gridH + STRESS_BAR_HEIGHT + TOOLBAR_HEIGHT + WINDOW_CHROME_HEIGHT + BORDER_PADDING * 2,
      },
    });

    this.actor = opts.actor ?? null;
    const token = opts.token ?? this.actor?.getActiveTokens?.(true, true)?.[0] ?? null;
    this.tokenId = token?.id ?? token?.document?.id ?? null;
    this.sceneId = token?.scene?.id ?? canvas.scene?.id ?? null;
    this.tileUuid = opts.tileUuid ?? null;
    this.nearbyRadius = opts.nearbyRadius ?? 5;

    this.gridOpts = {
      width: opts.width ?? 12,
      height: opts.height ?? 10,
      itemUuids: opts.items ?? [],
      ironCount: opts.ironCount ?? 3,
      stressMax: opts.stressMax ?? 50,
      pickCost: opts.pickCost ?? 1,
      hammerCost: opts.hammerCost ?? 4,
    };

    /** @type {MiningGrid|null} */
    this.model = null;
    /** @type {MiningRenderer|null} */
    this.renderer = null;
    /** @type {Tool} */
    this.currentTool = Tool.PICK;
    this._resultsPosted = false;
    this._keyHandler = null;
  }

  static #onSelectToolAction(_event, target) {
    const tool = target?.dataset?.tool;
    if (tool === Tool.PICK || tool === Tool.HAMMER) {
      this.selectTool(tool);
    }
  }

  selectTool(tool) {
    if (tool !== Tool.PICK && tool !== Tool.HAMMER) return;
    this.currentTool = tool;
    this.renderer?.setTool(tool);
    this.#updateToolbarUI();
  }

  async _prepareContext() {
    const pickLabel = game.i18n.localize("POKEMON-ASSETS.Mining.ToolPick");
    const hammerLabel = game.i18n.localize("POKEMON-ASSETS.Mining.ToolHammer");
    return {
      foundLabel: game.i18n.localize("POKEMON-ASSETS.Mining.FoundLabel"),
      foundCount: this.model?.foundCount ?? 0,
      totalItems: this.model?.items.length ?? this.gridOpts.itemUuids.length,
      pickImg: `${IMG_BASE}/pickaxe_idle.png`,
      hammerImg: `${IMG_BASE}/hammer_idle.png`,
      pickLabel,
      hammerLabel,
      pickTitle: `${pickLabel} (1)`,
      hammerTitle: `${hammerLabel} (2)`,
      pickCost: this.gridOpts.pickCost,
      hammerCost: this.gridOpts.hammerCost,
    };
  }

  async _onRender(context, options) {
    super._onRender(context, options);

    const container = this.element.querySelector(".mining-canvas-container");
    if (!container || this.renderer) return;

    // Create game model
    this.model = new MiningGrid(this.gridOpts);
    await this.model.init();

    // Update counter now that items are placed
    this.#updateToolbarUI();

    // Create renderer
    this.renderer = new MiningRenderer(container, this.model, {
      onHit: (x, y, tool) => this.#onPlayerHit(x, y, tool),
    });

    await this.renderer.init();
    this.renderer.setTool(this.currentTool);

    // Keyboard shortcuts: 1 = Pick, 2 = Hammer
    this._keyHandler = (e) => {
      if (this.model?.gameOver) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "1") this.selectTool(Tool.PICK);
      else if (e.key === "2") this.selectTool(Tool.HAMMER);
    };
    window.addEventListener("keydown", this._keyHandler);

    // Register as active miner for socket assist hits
    registerActiveMiner(this);
    broadcastStart(this.sceneId, this.tokenId);
  }

  #updateToolbarUI() {
    if (!this.element) return;

    const pickBtn = this.element.querySelector(".mining-tool-pick");
    const hammerBtn = this.element.querySelector(".mining-tool-hammer");
    pickBtn?.classList.toggle("active", this.currentTool === Tool.PICK);
    hammerBtn?.classList.toggle("active", this.currentTool === Tool.HAMMER);

    const countEl = this.element.querySelector("[data-mining-found]");
    if (countEl && this.model) {
      countEl.textContent = `${this.model.foundCount} / ${this.model.items.length}`;
    }
  }

  async #onPlayerHit(x, y, tool) {
    if (!this.model || this.model.gameOver) return;

    const result = this.model.hit(x, y, tool);
    if (!result) return;

    this.#playHitSounds(result, tool);
    await this.renderer?.applyHitResult(result, x, y, tool);
    this.#updateToolbarUI();

    // Broadcast to nearby players
    broadcastHit(x, y, this.sceneId, this.tokenId);

    if (this.model.gameOver) {
      if (this.model.allFound && !this.model.collapsed) {
        this.renderer?.showEndBanner(game.i18n.localize("POKEMON-ASSETS.Mining.AllFoundBanner"), 0x44ee88);
      } else if (this.model.collapsed) {
        this.renderer?.showEndBanner(game.i18n.localize("POKEMON-ASSETS.Mining.CollapsedBanner"), 0xff6655);
      }
      await this.#finishGame();
    }
  }

  /**
   * Apply an assist hit from a nearby player.
   * @param {number} x
   * @param {number} y
   */
  async handleAssistHit(x, y) {
    if (!this.model || this.model.gameOver) return;

    const result = this.model.assistHit(x, y);
    if (!result) return;

    this.#playHitSounds(result, Tool.PICK);
    await this.renderer?.showAssistHit(x, y, result);
    this.#updateToolbarUI();

    if (this.model.gameOver) {
      if (this.model.allFound && !this.model.collapsed) {
        this.renderer?.showEndBanner(game.i18n.localize("POKEMON-ASSETS.Mining.AllFoundBanner"), 0x44ee88);
      }
      await this.#finishGame();
    }
  }

  #playHitSounds(result, tool) {
    if (result.ironHit) {
      playLocalSound(SFX.iron);
    } else if (tool === Tool.HAMMER) {
      playLocalSound(SFX.hammer);
    } else {
      playLocalSound(SFX.hit);
    }
    if (result.foundItems.length > 0) {
      playLocalSound(SFX.found);
    }
  }

  async #finishGame() {
    if (this._resultsPosted || !this.model) return;
    this._resultsPosted = true;

    const foundItems = this.model.items.filter(it => it.found);
    const resolved = await Promise.all(
      foundItems.map(async (item) => {
        try {
          const doc = await fromUuid(item.uuid);
          return { item, doc };
        } catch (e) {
          console.warn(`${MODULENAME} | Mining: Could not resolve item UUID ${item.uuid}`, e);
          return { item, doc: null };
        }
      })
    );

    await this.#postResults(resolved);
    await this.#createItemRewards(resolved);
    if (this.tileUuid) {
      await completeMiningSpot(this.tileUuid);
      this.tileUuid = null;
    }
  }

  async #postResults(resolved) {
    const playerName = game.user.name;
    const collapsed = this.model.collapsed;
    const totalItems = this.model.items.length;
    const foundCount = resolved.length;

    let content = `<div class="mining-results">`;
    content += `<h3>${game.i18n.localize("POKEMON-ASSETS.Mining.Title")}</h3>`;

    if (collapsed) {
      content += `<p>${game.i18n.format("POKEMON-ASSETS.Mining.Collapsed", { name: playerName })}</p>`;
    } else if (this.model.allFound) {
      content += `<p>${game.i18n.format("POKEMON-ASSETS.Mining.AllFound", { name: playerName })}</p>`;
    }

    content += `<p>${game.i18n.format("POKEMON-ASSETS.Mining.Found", { found: foundCount, total: totalItems })}</p>`;

    if (resolved.length > 0) {
      content += `<ul>`;
      for (const { item, doc } of resolved) {
        if (doc) {
          content += `<li><img src="${doc.img}" width="24" height="24">${doc.name}</li>`;
        } else {
          content += `<li>${item.name ?? item.uuid}</li>`;
        }
      }
      content += `</ul>`;
    } else {
      content += `<p><em>${game.i18n.localize("POKEMON-ASSETS.Mining.NothingFound")}</em></p>`;
    }

    content += `</div>`;

    await ChatMessage.create({
      content,
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
    });
  }

  async #createItemRewards(resolved) {
    if (!this.actor || resolved.length === 0) return;

    const itemsData = resolved
      .filter(({ doc }) => !!doc)
      .map(({ doc }) => {
        const data = doc.toObject();
        delete data._id;
        return data;
      });

    if (itemsData.length > 0) {
      try {
        await this.actor.createEmbeddedDocuments("Item", itemsData);
      } catch (e) {
        console.error(`${MODULENAME} | Mining: Failed to create items on actor`, e);
      }
    }
  }

  async close(options = {}) {
    if (this._keyHandler) {
      window.removeEventListener("keydown", this._keyHandler);
      this._keyHandler = null;
    }

    await this.#finishGame();

    unregisterActiveMiner(this);
    broadcastEnd(this.sceneId, this.tokenId);
    this.renderer?.destroy();
    this.renderer = null;

    return super.close(options);
  }

  /**
   * Static entry point — the public API.
   * @param {Object} opts Same as constructor opts
   * @returns {Promise<MiningApp>}
   */
  static async start(opts = {}) {
    const app = new MiningApp(opts);
    await app.render(true);
    return app;
  }
}

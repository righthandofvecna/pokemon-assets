/**
 * ApplicationV2 window for the DPPt mining minigame.
 * Hosts the PIXI renderer, manages game lifecycle, and handles rewards.
 */

import { MODULENAME } from "../utils.mjs";
import { MiningGrid, Tool } from "./mining-model.mjs";
import { MiningRenderer } from "./mining-renderer.mjs";
import {
  registerActiveMiner,
  unregisterActiveMiner,
  broadcastHit,
  broadcastStart,
  broadcastEnd,
} from "./mining-socket.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class MiningApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {Object} opts
   * @param {Actor} opts.actor Actor to receive item rewards
   * @param {Token|null} opts.token Token for proximity detection
   * @param {string[]} opts.items Array of Foundry Item UUIDs
   * @param {number} [opts.width=12]
   * @param {number} [opts.height=10]
   * @param {number} [opts.ironCount=3]
   * @param {number} [opts.stressMax=50]
   * @param {number} [opts.pickCost=1]
   * @param {number} [opts.hammerCost=4]
   * @param {number} [opts.nearbyRadius=5]
   */
  constructor(opts) {
    const gridW = (opts.width ?? 12) * 32;
    const gridH = (opts.height ?? 10) * 32;

    super({
      id: `mining-${foundry.utils.randomID()}`,
      classes: ["pokemon-assets", "mining-app"],
      window: {
        title: game.i18n.localize("POKEMON-ASSETS.Mining.Title"),
        resizable: false,
        minimizable: true,
      },
      position: {
        width: gridW + 16,
        height: gridH + 24 + 48 + 60, // grid + stress bar + toolbar + window chrome
      },
    });

    this.actor = opts.actor;
    this.tokenId = opts.token?.id ?? opts.token?.document?.id ?? null;
    this.sceneId = opts.token?.scene?.id ?? canvas.scene?.id ?? null;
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

    /** @type {MiningGrid} */
    this.model = null;
    /** @type {MiningRenderer} */
    this.renderer = null;
    this._resultsPosted = false;
  }

  static PARTS = {
    mining: {
      template: `modules/${MODULENAME}/templates/mining.hbs`,
    },
  };

  static DEFAULT_OPTIONS = {
    tag: "div",
    classes: ["pokemon-assets", "mining-app"],
    window: {
      title: "Mining",
      resizable: false,
    },
  };

  async _prepareContext() {
    return {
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

    // Create renderer
    this.renderer = new MiningRenderer(container, this.model, {
      onHit: (x, y, tool) => this.#onPlayerHit(x, y, tool),
      onToolChange: (tool) => {},
    });

    await this.renderer.init();

    // Register as active miner for socket assist hits
    registerActiveMiner(this);
    broadcastStart(this.sceneId, this.tokenId);
  }

  async #onPlayerHit(x, y, tool) {
    if (this.model.gameOver) return;

    const result = this.model.hit(x, y, tool);
    if (!result) return;

    await this.renderer.applyHitResult(result, x, y);

    // Broadcast to nearby players
    broadcastHit(x, y, this.sceneId, this.tokenId);

    // Check for game over
    if (this.model.gameOver) {
      await this.#onGameOver();
    }
  }

  async #onGameOver() {
    if (this._resultsPosted) return;
    this._resultsPosted = true;

    const foundItems = this.model.items.filter(it => it.found);
    await this.#postResults(foundItems);
    await this.#createItemRewards(foundItems);
  }

  async #postResults(foundItems) {
    const playerName = game.user.name;
    const collapsed = this.model.collapsed;
    const totalItems = this.model.items.length;
    const foundCount = foundItems.length;

    let content = `<div class="mining-results">`;
    content += `<h3>${game.i18n.localize("POKEMON-ASSETS.Mining.Title")}</h3>`;

    if (collapsed) {
      content += `<p>${game.i18n.format("POKEMON-ASSETS.Mining.Collapsed", { name: playerName })}</p>`;
    } else {
      content += `<p>${game.i18n.format("POKEMON-ASSETS.Mining.AllFound", { name: playerName })}</p>`;
    }

    content += `<p>${game.i18n.format("POKEMON-ASSETS.Mining.Found", { found: foundCount, total: totalItems })}</p>`;

    if (foundItems.length > 0) {
      content += `<ul>`;
      for (const item of foundItems) {
        try {
          const doc = await fromUuid(item.uuid);
          if (doc) {
            content += `<li><img src="${doc.img}" width="24" height="24" style="vertical-align: middle; margin-right: 4px;">${doc.name}</li>`;
          } else {
            content += `<li>${item.uuid}</li>`;
          }
        } catch {
          content += `<li>${item.uuid}</li>`;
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

  async #createItemRewards(foundItems) {
    if (!this.actor || foundItems.length === 0) return;

    const itemsData = [];
    for (const item of foundItems) {
      try {
        const doc = await fromUuid(item.uuid);
        if (doc) {
          const data = doc.toObject();
          delete data._id;
          itemsData.push(data);
        }
      } catch (e) {
        console.warn(`${MODULENAME} | Mining: Could not resolve item UUID ${item.uuid}`, e);
      }
    }

    if (itemsData.length > 0) {
      try {
        await this.actor.createEmbeddedDocuments("Item", itemsData);
      } catch (e) {
        console.error(`${MODULENAME} | Mining: Failed to create items on actor`, e);
      }
    }
  }

  async close(options = {}) {
    // Post results if game is still in progress (window closed early)
    if (!this._resultsPosted && this.model) {
      const foundItems = this.model.items.filter(it => it.found);
      await this.#postResults(foundItems);
      await this.#createItemRewards(foundItems);
      this._resultsPosted = true;
    }

    // Cleanup
    unregisterActiveMiner(this);
    broadcastEnd(this.sceneId, this.tokenId);
    this.renderer?.destroy();
    this.renderer = null;

    return super.close(options);
  }

  /**
   * Static entry point — the public API.
   * @param {Object} opts Same as constructor opts
   * @returns {MiningApp}
   */
  static async start(opts) {
    const app = new MiningApp(opts);
    await app.render(true);
    return app;
  }
}

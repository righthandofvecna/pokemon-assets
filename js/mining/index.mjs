/**
 * Mining minigame module — registration and API exposure.
 */

import { MODULENAME } from "../utils.mjs";
import { MiningApp } from "./mining-app.mjs";
import * as miningSocket from "./mining-socket.mjs";

export function register() {
  // Register socket handlers
  miningSocket.register();

  // Expose public API
  Hooks.once("ready", () => {
    const module = game.modules.get(MODULENAME);
    module.api ??= {};
    module.api.mining = {
      /**
       * Start a mining minigame.
       * @param {Object} opts
       * @param {Actor} opts.actor Actor to receive item rewards
       * @param {Token} [opts.token] Token for proximity detection (defaults to actor's active token)
       * @param {string[]} opts.items Array of Foundry Item UUIDs to place in the wall
       * @param {number} [opts.width=12] Grid width in cells
       * @param {number} [opts.height=10] Grid height in cells
       * @param {number} [opts.ironCount=3] Number of iron pieces
       * @param {number} [opts.stressMax=50] Max stress before collapse
       * @param {number} [opts.pickCost=1] Stress cost per pick hit
       * @param {number} [opts.hammerCost=4] Stress cost per hammer hit
       * @param {number} [opts.nearbyRadius=5] Grid square radius for nearby player assist
       * @returns {Promise<MiningApp>}
       */
      start: MiningApp.start.bind(MiningApp),
    };
  });
}

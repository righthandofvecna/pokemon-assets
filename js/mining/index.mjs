/**
 * Mining minigame module — registration and API exposure.
 */

import { MODULENAME, DGANAME } from "../utils.mjs";
import { MiningApp } from "./mining-app.mjs";
import { placeTileMiningSpot, interactMiningSpot } from "./mining-place.mjs";
import * as miningSocket from "./mining-socket.mjs";

export function register() {
  miningSocket.register();

  const module = game.modules.get(MODULENAME);
  module.api ??= {};
  module.api.mining = {
    MiningApp,
    /**
     * Start a mining minigame.
     * @param {Object} opts
     * @param {Actor} opts.actor Actor to receive item rewards
     * @param {Token} [opts.token] Token for proximity detection (defaults to actor's active token)
     * @param {string} [opts.tileUuid] Optional Mining Spot Tile UUID to remove when completed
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
    placeTile: placeTileMiningSpot,
  };
}

export function registerAfterDependencies() {
  const DGA = game.modules.get(DGANAME);
  DGA.api ??= {};

  DGA.api.tileTools = {
    ...(DGA.api.tileTools ?? {}),
    "mining-spot": {
      icon: "fa-solid fa-sparkles",
      name: "mining-spot",
      title: "Place Mining Spot",
      requiresConfig: true,
      callback: placeTileMiningSpot,
    },
  };

  DGA.api.tileInteractions ??= {};
  DGA.api.tileInteractions["mining-spot"] = {
    eligible: () => true,
    allowThroughWall: true,
    callback: interactMiningSpot,
  };
}

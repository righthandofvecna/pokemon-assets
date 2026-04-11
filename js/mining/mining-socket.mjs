/**
 * Socket handlers for the mining minigame nearby-player feature.
 * Uses the module's existing registerSocket() pattern from js/socket.mjs.
 */

import { registerSocket, current } from "../socket.mjs";

/** @type {Set<import("./mining-app.mjs").MiningApp>} */
const activeMiners = new Set();

/**
 * Register a MiningApp as actively mining (for receiving assist hits).
 */
export function registerActiveMiner(app) {
  activeMiners.add(app);
}

/**
 * Unregister a MiningApp when mining ends.
 */
export function unregisterActiveMiner(app) {
  activeMiners.delete(app);
}

/**
 * Broadcast a hit to other nearby players.
 * @param {number} x grid X
 * @param {number} y grid Y
 * @param {string} sceneId scene ID for proximity
 * @param {string} tokenId token ID for proximity
 */
export function broadcastHit(x, y, sceneId, tokenId) {
  const socket = current();
  if (!socket) return;
  socket.executeForOthers("miningHit", {
    userId: game.user.id,
    x,
    y,
    sceneId,
    tokenId,
  });
}

/**
 * Broadcast that mining started (for UI indicators, optional).
 */
export function broadcastStart(sceneId, tokenId) {
  const socket = current();
  if (!socket) return;
  socket.executeForOthers("miningStart", {
    userId: game.user.id,
    sceneId,
    tokenId,
  });
}

/**
 * Broadcast that mining ended.
 */
export function broadcastEnd(sceneId, tokenId) {
  const socket = current();
  if (!socket) return;
  socket.executeForOthers("miningEnd", {
    userId: game.user.id,
    sceneId,
    tokenId,
  });
}

/**
 * Check if a sender's token is within radius of the receiver's token.
 * @param {string} senderTokenId
 * @param {string} receiverTokenId
 * @param {string} sceneId
 * @param {number} radius in grid squares
 * @returns {boolean}
 */
function isWithinRadius(senderTokenId, receiverTokenId, sceneId, radius) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return false;
  if (scene.id !== canvas.scene?.id) return false;

  const senderToken = scene.tokens.get(senderTokenId);
  const receiverToken = scene.tokens.get(receiverTokenId);
  if (!senderToken || !receiverToken) return false;

  const grid = scene.grid;
  const dx = Math.abs(senderToken.x - receiverToken.x) / grid.size;
  const dy = Math.abs(senderToken.y - receiverToken.y) / grid.size;
  const dist = Math.sqrt(dx * dx + dy * dy);

  return dist <= radius;
}

// --- Socket Handlers ---

function onMiningHit({ userId, x, y, sceneId, tokenId }) {
  for (const app of activeMiners) {
    if (!app.tokenId || !app.nearbyRadius) continue;

    // Check proximity
    if (!isWithinRadius(tokenId, app.tokenId, sceneId, app.nearbyRadius)) continue;

    // Apply assist hit to the model and renderer
    const result = app.model.assistHit(x, y);
    app.renderer?.showAssistHit(x, y, result);
  }
}

function onMiningStart({ userId, sceneId, tokenId }) {
  // Could display a visual indicator that a nearby player started mining
  // For now, no-op — the assist hits are the main feature
}

function onMiningEnd({ userId, sceneId, tokenId }) {
  // Could remove visual indicator
}

/**
 * Register all mining socket handlers. Called from mining/index.mjs register().
 */
export function register() {
  registerSocket("miningHit", onMiningHit);
  registerSocket("miningStart", onMiningStart);
  registerSocket("miningEnd", onMiningEnd);
}

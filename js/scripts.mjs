
import { isTheGM, MODULENAME, DGANAME, DATNAME, sleep, snapToGrid, tokenScene, centerTokenMovement } from "./utils.mjs";
import * as socket from "./socket.mjs";
import { PokemonSheets } from "./pokemon-sheets.mjs";

/**
 * Run when a Pokemon Center is triggered.
 * nurse: the nurse token
 * doHeal: a function to run to actually heal the pokemon
 */
async function PokemonCenter(nurse, doHeal) {
  const music = game.scenes.active?.playlistSound?.sound;
  let volume = music?.volume ?? 1;

  const { Interact, FooterDialogPrompt, FooterDialogConfirm } = game.modules.get(DGANAME)?.api?.scripts ?? {};
  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};

  const talk = async function(text, ms=1500) {
    Interact();
    await FooterDialogPrompt({
      content: `<p>${game.i18n.localize(text)}</p>`,
    });
  }
  await talk("POKEMON-ASSETS.PokemonCenter.Welcome1");
  await talk("POKEMON-ASSETS.PokemonCenter.Welcome2");

  Interact();
  if (await new Promise((resolve)=>FooterDialogConfirm({
    title: "Pokemon Center Nurse",
    content: game.i18n.localize("POKEMON-ASSETS.PokemonCenter.Question"),
    yes: ()=>resolve(false),
    no: ()=>resolve(true),
  }))) {
    await talk("POKEMON-ASSETS.PokemonCenter.Goodbye");
    return;
  };

  await talk("POKEMON-ASSETS.PokemonCenter.Take");

  // turn the nurse
  if (nurse?.object?.direction) nurse.object.direction = "left";

  let currentTime = 0;
  if (music?.playing) {
    currentTime = music.currentTime;
    volume = music.volume;
    await music.stop({ fade: 500, volume: 0, });
    currentTime = currentTime == undefined ? 0 : currentTime + 0.5;
  }

  const recoverySound = await game.audio.create({
    src: "modules/pokemon-assets/audio/bgs/pokemon-recovery-GBA.mp3",
  });

  const recoverySoundDone = new Promise((resolve)=>{
    recoverySound.addEventListener("stop", ()=>{
      setTimeout(()=>{
        if (isNaN(volume) || !isFinite(volume)) return;
        music?.play({ offset: currentTime, fade: 500, volume: volume });
      }, 500);
      resolve();
    });
  });

  await recoverySound.load();
  await recoverySound.play({ volume: Math.clamp(game.settings.get("core", "globalInterfaceVolume") * VolumeSettings.getRawVolume("heal"), 0, 1) });

  await doHeal();
  await recoverySoundDone;

  // turn the nurse back
  if (nurse?.object?.direction) nurse.object.direction = "down";

  await talk("POKEMON-ASSETS.PokemonCenter.Thank1");
  await talk("POKEMON-ASSETS.PokemonCenter.Thank2");
  await talk("POKEMON-ASSETS.PokemonCenter.Goodbye");
  Interact();
}

/**
 * Run when a Pokemon Computer is triggered
 * @param {*} scene 
 * @param {*} regionDocument 
 * @param {*} regionBehavior 
 * @param {*} event 
 * @returns 
 */
async function PokemonComputer(scene, regionDocument, regionBehavior, event) {
  if (event?.user !== game.user) return;

  const token = event?.data?.token;
  if (!token) return;
  const actor = token.actor;
  if (!actor) return;

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};

  await new Sequence({ moduleName: "pokemon-assets", softFail: true })
  .sound()
    .file(`modules/pokemon-assets/audio/bgs/computeropen.mp3`)
    .locally(true)
    .volume(VolumeSettings.getVolume("pc"))
    .async()
  .play();

  switch (game.system.id) {
    case "ptr2e": return actor?.folder?.renderPartySheet?.();
    case "ptu": return new CONFIG.PTU.ui.party.sheetClass({ actor }).render(true)
  }
}


/**
 * Play a grass flying animation
 * @param {*} scene 
 * @param {*} regionDocument 
 * @param {*} regionBehavior 
 * @param {*} event 
 * @returns 
 */
async function GrassShake(scene, regionDocument, regionBehavior, event) {
  if (event?.user !== game.user) return;

  const destination = (()=>{
    const { sizeX, sizeY } = scene?.grid ?? { sizeX: 100,  sizeY: 100 };
    const { x, y } =  event?.data?.destination ?? { x: 0, y: 0 };
    return canvas.grid.getSnappedPoint(
      { x: x + (sizeX / 2), y: y + (sizeY / 2), },
      { mode: CONST.GRID_SNAPPING_MODES.CENTER }
    );
  })();

  if (!destination) return;

  await new Sequence({ moduleName: "pokemon-assets", softFail: true })
    .effect()
      .file("modules/pokemon-assets/img/animations/grass_frame_0.png", { antialiasing: PIXI.SCALE_MODES.NEAREST })
      .atLocation(destination)
      .size(2, { gridUnits: true })
      .duration(100)
      .waitUntilFinished()
    .effect()
      .file("modules/pokemon-assets/img/animations/grass_frame_1.png", { antialiasing: PIXI.SCALE_MODES.NEAREST })
      .atLocation(destination)
      .size(2, { gridUnits: true })
      .duration(100)
      .waitUntilFinished()
    .effect()
      .file("modules/pokemon-assets/img/animations/grass_frame_2.png", { antialiasing: PIXI.SCALE_MODES.NEAREST })
      .atLocation(destination)
      .size(2, { gridUnits: true })
      .duration(100)
      .fadeOut(50)
    .play();
}


/**
 * Add a reaction icon above an actor and play a noise.
 * @param {*} token 
 * @param {*} reaction 
 * @returns 
 */
async function TokenReact(token, reaction) {
  const destination = (()=>{
    const { x, y } = token;
    const { sizeX, sizeY } = token?.parent?.grid ?? { sizeX: 100,  sizeY: 100 };
    return {
      x: x + (sizeX / 2),
      y: y - (sizeY / 2),
    }
  })();
  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  return new Sequence({ moduleName: "pokemon-assets", softFail: true })
    .sound()
      .file(`modules/pokemon-assets/audio/bgs/reactions/${reaction}.mp3`)
      .locally(false)
      .volume(VolumeSettings.getVolume(`reaction-${reaction}`))
    .effect()
      .file(`modules/pokemon-assets/img/reactions/${reaction}.png`, { antialiasing: PIXI.SCALE_MODES.NEAREST })
      .atLocation(destination)
      .size(2, { gridUnits: true })
      .duration(2000)
      .fadeIn(50)
      .fadeOut(50)
      .async()
    .play();
}


/**
 * When triggered, pause the game, react, and walk the provided token over to the triggering token
 * @deprecated Use DGA's built-in Ambush Region behavior instead. Here for backwards-compatibility only
 * @param {*} token 
 * @param {*} scene 
 * @param {*} regionDocument 
 * @param {*} regionBehavior 
 * @param {*} event 
 * @returns 
 */
async function TrainerEyesMeet(token, scene, regionDocument, regionBehavior, event) {
  if (!game.user.isActiveGM) return; // only do updates as the GM
  if (token === event?.data?.token) return; // the token can't trigger its own vision!
  if (token.disposition === event?.data?.token?.disposition) return; // the token has to be aligned differently

  // pause game!
  game.togglePause(true, { broadcast: true });

  // turn the token toward where the triggering token intersected the region
  const findEntry = game.modules.get(DGANAME)?.api?.scripts?.findRegionEntryPoint;
  const target = findEntry
    ? findEntry(regionDocument, event?.data?.token, event?.data?.movement)
    : centerTokenMovement(token, event?.data?.movement);
  if (!target) return;
  const dx = token.x - target.x;
  const dy = token.y - target.y;
  const rotation = (()=>{
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 0) return 90;
      return 270;
    }
    if (dy > 0) return 180;
    return 0;
  })();
  await token.update({
    rotation,
  });

  // disable region behavior
  await regionBehavior.update({
    disabled: true,
  });

  await TokenReact(token, "surprise");
  const { sizeX, sizeY } = token?.parent?.grid ?? { sizeX: 100,  sizeY: 100 };

  // new target location, just short of colliding with the target
  const nx = target.x + (Math.sign(dx) * sizeX);
  const ny = target.y + (Math.sign(dy) * sizeY);
  if (nx !== token.x || ny !== token.y) {
    await token.update({
      x: nx,
      y: ny,
    });
  }
}

/**
 * 
 * @param {*} newScene 
 * @param {*} position 
 * @param {*} scene
 * @param {*} regionDocument
 * @param {*} regionBehavior
 * @param {object} triggerInfo
 * @param {*} triggerInfo.data
 * @param {*} triggerInfo.name
 * @param {*} triggerInfo.user
 * @returns 
 */
async function SwitchScenes(newScene, newAttributes, ...args) {
  const [scene, regionDocument, regionBehavior, { data: { token }, name: trigger, user }] = args;
  if (!newScene || !scene || !token) return;
  if (!isTheGM()) return;
  
  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  const { getAllFollowing } = game.modules.get(DATNAME)?.api ?? {};

  const tokenData = {
    ...token.toObject(),
    ...newAttributes,
  };

  const tokensToMove = [token];
  if (game.settings.get(DATNAME, "enableFollow")) {
    tokensToMove.push(...getAllFollowing(token));
  }
  const createData = tokensToMove.map(t=>({
    ...t.toObject(),
    ...foundry.utils.deepClone(newAttributes),
  }));

  const createdTokens = await newScene.createEmbeddedDocuments("Token", createData, { teleport: true });
  // update following
  if (game.settings.get(DATNAME, "enableFollow") && tokensToMove.length > 1) {
    const idMap = {};
    createdTokens.forEach((t, idx)=>{
      idMap[tokensToMove[idx].id] = t.id;
    });
    await newScene.updateEmbeddedDocuments("Token", createdTokens.map(t=>({
      _id: t.id,
      [`flags.${MODULENAME}.following.who`]: idMap[t?.getFlag(MODULENAME, "following")?.who] ?? null,
    })));
  }
  
  await scene.deleteEmbeddedDocuments("Token", tokensToMove.map(t=>t.id));

  await new Sequence({ moduleName: "pokemon-assets", softFail: true })
    .sound()
      .file("modules/pokemon-assets/audio/bgs/exit.mp3")
      .volume(VolumeSettings.getVolume("exit"))
      .forUsers([user.id])
      .async()
    .play();
  await game.socket.emit("pullToScene", newScene.id, user.id, {});
}

/**
 * Handles tokens jumping down a one-way ledge.
 * Best used with the "Token Moved In" event
 * called like: game.modules.get("pokemon-assets")?.api?.scripts?.HandleJumps?.(direction, ...arguments);
 * @param {*} direction
 * @returns 
 */
async function HandleJumps() {
  const [direction, scene, regionDocument, regionBehavior, { data: { token, movement }, name: eventName, user }] = arguments;

  if (user !== game.user || !token || !scene) return;

  const { sizeX, sizeY } = scene.grid;

  const renderedToken = token.object;

  const unlock = token.lockMovement();
  // wait until the token has finished animating
  await renderedToken.allAnimationsPromise;
  const startpos = centerTokenMovement(token, movement);
  if (!startpos) {
    unlock();
    return;
  }

  // check if the token is still inside the jump area
  if (!token.regions.has(regionDocument)) {
    unlock();
    return;
  }
  switch (direction) {
    case "down": 
      await token.update({ y: startpos.y + sizeY});
      break;
    case "left":
      await token.update({ x: startpos.x - sizeX});
      break;
    case "right":
      await token.update({ x: startpos.x + sizeX});
      break;
    case "up":
      await token.update({ y: startpos.y - sizeY});
      break;
  }
  unlock();
}

/**
 * Handles tokens sliding on a region of ice.
 * Best used with the "After Token Moved" event
 * called like: game.modules.get("pokemon-assets")?.api?.scripts?.HandleIce?.(...arguments);
 * @param {*} scene
 * @param {*} regionDocument
 * @param {*} regionBehavior
 * @param {*} event
 * @param {*} event.data
 * @param {*} event.data.token
 * @param {*} event.name
 * @param {*} event.user
 * @returns 
 */
async function HandleIce() {
  const DEBUG = game.settings.get(DGANAME, "debug");
  if (DEBUG) console.log("pokemon-assets | HandleIce called with arguments:", arguments);
  const [scene, regionDocument, regionBehavior, { data: { token, movement }, name: eventName, user }] = arguments;

  if (user?.id !== game.user.id || !token || !scene) return;

  if (token._sliding ?? false) return;
  token._sliding = true;
  const unlock = token.lockMovement();
  if (DEBUG) console.log("pokemon-assets | HandleIce: token movement pre stop", token.movement);
  const stopped = token.stopMovement();
  if (DEBUG) console.log("pokemon-assets | HandleIce: movement stopped", token.name, stopped);

  const { sizeX, sizeY } = scene.grid;
  const elevation = token.elevation ?? 0;
  const lastWaypoint = token.movement.passed.waypoints.at(-1);
  const tokenSource = game.canvas.grid.getSnappedPoint({ x: lastWaypoint.x, y: lastWaypoint.y, elevation }, { mode: CONST.GRID_SNAPPING_MODES.CENTER });

  const renderedToken = token.object;

  // wait until the token has finished animating
  // await renderedToken.allAnimationsPromise;

  const { origin: src } = movement;
  const startpos = movement.passed?.waypoints?.at(-1) ?? { x: token.x, y: token.y };
  const dest = movement.passed?.waypoints?.at(-1) ?? movement?.pending?.waypoints?.at(0) ?? origin;

  const dx = Math.sign(dest.x - src.x) * sizeX;
  const dy = Math.sign(dest.y - src.y) * sizeY;

  let count = 1;
  let endpos = foundry.utils.deepClone(tokenSource);
  // check if the token is still inside the slide area
  while (count < 80 && (count == 1 || regionDocument.testPoint(endpos))) {
    // hitscan out!
    const pointSource = new foundry.canvas.sources.PointMovementSource({object: renderedToken});
    pointSource.initialize(renderedToken);
    const nextPos = { x: tokenSource.x + (dx * count), y: tokenSource.y + (dy * count), elevation };
    const stops = (CONFIG.Canvas.polygonBackends.move.testCollision(tokenSource, nextPos, {
      type: "move",
      mode: "all",
      source: pointSource
    }) ?? []);
    if (stops.length) {
      if (DEBUG) console.log("pokemon-assets | HandleIce: collision detected, stopping slide at", endpos, "after", count, "steps", stops);
      break;
    }
    endpos = nextPos;
    count++;
  }
  if (DEBUG) console.log("pokemon-assets | HandleIce: calculated endpos", endpos, "after", count, "steps");
  if (endpos.x != tokenSource.x || endpos.y != tokenSource.y) {
    if (DEBUG) canvas.scene.createEmbeddedDocuments("Drawing", [{strokeColor: "#00ff00", shape:{points:[tokenSource.x, tokenSource.y, endpos.x, endpos.y], height: canvas.dimensions.height, width: canvas.dimensions.width, type: "p"}}]);
    if (DEBUG) console.log(`pokemon-assets | HandleIce: Sliding token ${token.name}`, foundry.utils.deepClone(tokenSource), foundry.utils.deepClone(endpos), dx * count, dy * count);

    if (DEBUG) canvas.scene.createEmbeddedDocuments("Drawing", [{
      strokeColor: "#00ff00",
      shape:{points:[], height: 32, width: 32, type: "e"},
      x: endpos.x - 16,
      y: endpos.y - 16,
    }]);

    endpos.x -= sizeX / 2;
    endpos.y -= sizeY / 2;

    if (DEBUG) canvas.scene.createEmbeddedDocuments("Drawing", [{
      strokeColor: "#ffff00",
      shape:{points:[], height: 32, width: 32, type: "e"},
      x: endpos.x - 16,
      y: endpos.y - 16,
    }]);
    
    // if we moved, update the token's position
    await token.update({
      x: endpos.x,
      y: endpos.y,
    });
  } else {
    if (DEBUG) canvas.scene.createEmbeddedDocuments("Drawing", [{
      strokeColor: "#ff0000",
      shape:{points:[], height: 32, width: 32, type: "e"},
      x: endpos.x - 16,
      y: endpos.y - 16,
    }]);
  }
  await renderedToken.allAnimationsPromise;
  token._sliding = false;
  unlock();
  renderedToken._refreshRotation();
}

/**
 * Return the number of animation frames (columns) and direction rows for a
 * sprite path.  Falls back to {frames:1, rows:1} for non-spritesheet images.
 */
function _evoSheetInfo(src) {
  const settings = PokemonSheets.getSheetSettings(src);
  if (!settings?.animationframes) return { frames: 1, rows: 1 };
  const rows = settings.sheetstyle === "eight" ? 8 : 4;
  return { frames: settings.animationframes, rows };
}

/**
 * Load frame 0 of the "down" direction from a sprite path into an
 * OffscreenCanvas, composited as a solid white silhouette.
 */
async function _evoLoadSilhouette(src) {
  const { frames, rows } = _evoSheetInfo(src);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = src;
  });
  const fw = Math.floor(img.naturalWidth / frames);
  const fh = Math.floor(img.naturalHeight / rows);
  const offscreen = new OffscreenCanvas(fw, fh);
  const ctx = offscreen.getContext("2d");
  ctx.drawImage(img, 0, 0, fw, fh, 0, 0, fw, fh);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, fw, fh);
  ctx.globalCompositeOperation = "source-over";
  return offscreen;
}

/**
 * Convert an OffscreenCanvas to a blob URL (for dialog img tags).
 * Caller must call URL.revokeObjectURL() when done.
 */
async function _evoToObjectURL(offscreen) {
  const blob = await offscreen.convertToBlob({ type: "image/png" });
  return URL.createObjectURL(blob);
}

/**
 * Animate a numeric value from `from` to `to` over `durationMs` using rAF.
 * `onUpdate(value)` is called each frame.
 */
function _evoAnimateValue(onUpdate, from, to, durationMs) {
  return new Promise((resolve) => {
    const start = performance.now();
    function step(now) {
      const t = Math.min((now - start) / durationMs, 1);
      onUpdate(from + (to - from) * t);
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    }
    requestAnimationFrame(step);
  });
}

/**
 * Convert an OffscreenCanvas to a PIXI.Texture via an intermediate canvas element.
 */
function _evoToPixiTexture(offscreen) {
  const cnv = document.createElement("canvas");
  cnv.width = offscreen.width;
  cnv.height = offscreen.height;
  cnv.getContext("2d").drawImage(offscreen, 0, 0);
  return PIXI.Texture.from(cnv);
}

/**
 * Run the evolution flash animation on the scene using PIXI directly.
 * Bypasses Sequencer so blob URLs and sub-texture cropping work reliably.
 * Called directly for local mode, or via socket for global mode.
 */
async function _evolveSceneLocal(beforeSrc, afterSrc, tokenId, sceneId, cycles, startCycleMs, endCycleMs, holdMs) {
  const scene = game.scenes.get(sceneId);
  if (!scene || scene.id !== canvas?.scene?.id) return;
  const token = scene.tokens.get(tokenId);
  if (!token) return;

  const tokenWidth = token?.width ?? 1;
  const targetCenter = token.center ?? {
    x: token.x + (tokenWidth * (scene?.grid?.sizeX ?? 100) / 2),
    y: token.y + (tokenWidth * (scene?.grid?.sizeY ?? 100) / 2),
  };

  let bOffscreen, aOffscreen;
  try {
    [bOffscreen, aOffscreen] = await Promise.all([
      _evoLoadSilhouette(beforeSrc),
      _evoLoadSilhouette(afterSrc),
    ]);
  } catch (err) {
    console.error("pokemon-assets | EvolveAnimation: failed to load sprites", err);
    return;
  }

  const bTex = _evoToPixiTexture(bOffscreen);
  const aTex = _evoToPixiTexture(aOffscreen);

  const sprite = new PIXI.Sprite(bTex);
  sprite.anchor.set(0.5, 0.5);
  const gridSize = (scene.grid.sizeX ?? 100) * tokenWidth;
  const scale = gridSize / Math.max(bTex.width, bTex.height);
  sprite.scale.set(scale);
  sprite.x = targetCenter.x;
  sprite.y = targetCenter.y;

  // Add at end of stage children so it renders above everything
  canvas.stage.addChildAt(sprite, canvas.stage.children.length);
  try {
    // cycles*2+1 transitions: starts on before, ends on after (odd total swaps)
    for (let i = 0; i <= cycles * 2; i++) {
      const t = cycles > 0 ? i / (cycles * 2) : 1;
      const dur = startCycleMs + (endCycleMs - startCycleMs) * t * t;
      const half = dur / 2;
      // shrink current sprite to zero
      await _evoAnimateValue(v => sprite.scale.set(v * scale), 1, 0, half);
      // swap: even iterations → after, odd → before
      sprite.texture = i % 2 === 0 ? aTex : bTex;
      // grow into next sprite
      await _evoAnimateValue(v => sprite.scale.set(v * scale), 0, 1, half);
    }
    // Hold the final "after" sprite
    await sleep(holdMs);
  } finally {
    canvas.stage.removeChild(sprite);
    sprite.destroy();
    bTex.destroy();
    aTex.destroy();
  }
}

/**
 * Dialog that displays the evolution flash animation in a popup window.
 * Uses a <canvas> element so it can display a single cropped frame from a
 * spritesheet and composite it as a white silhouette on the black background.
 */
class EvolveAnimationDialog extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      id: "evolution-animation",
      classes: ["evolution-animation-dialog"],
      window: {
        title: "Evolving!",
        resizable: false,
        minimizable: false,
      },
      position: {
        width: 240,
        height: 268,
      },
    },
    { inplace: false }
  );

  static PARTS = {
    main: {
      template: "modules/pokemon-assets/templates/evolution-animation.hbs",
    },
  };

  #beforeSrc;
  #afterSrc;
  #cycles;
  #startCycleMs;
  #endCycleMs;
  #holdMs;
  #beforeURL = null;
  #afterURL = null;
  #resolve = null;

  constructor({ beforeSrc, afterSrc, cycles = 8, startCycleMs = 800, endCycleMs = 100, holdMs = 6000 } = {}) {
    super();
    this.#beforeSrc = beforeSrc;
    this.#afterSrc = afterSrc;
    this.#cycles = cycles;
    this.#startCycleMs = startCycleMs;
    this.#endCycleMs = endCycleMs;
    this.#holdMs = holdMs;
  }

  async _prepareContext() {
    return {};
  }

  _onRender(context, options) {
    if (this.#beforeURL && this.#afterURL) {
      this.#runAnimation();
    }
  }

  async close(options = {}) {
    URL.revokeObjectURL(this.#beforeURL);
    URL.revokeObjectURL(this.#afterURL);
    this.#beforeURL = null;
    this.#afterURL = null;
    if (this.#resolve) {
      this.#resolve();
      this.#resolve = null;
    }
    return super.close(options);
  }

  async #runAnimation() {
    const img = this.element.querySelector("img.evo-sprite");
    if (!img) return;
    // start with the before sprite fully visible
    img.src = this.#beforeURL;
    img.style.transform = "scale(1)";
    // cycles*2+1 transitions: starts on before, ends on after (odd total swaps)
    for (let i = 0; i <= this.#cycles * 2; i++) {
      const t = this.#cycles > 0 ? i / (this.#cycles * 2) : 1;
      const dur = this.#startCycleMs + (this.#endCycleMs - this.#startCycleMs) * t * t;
      const half = dur / 2;
      // shrink out
      await _evoAnimateValue(v => img.style.transform = `scale(${v})`, 1, 0, half);
      if (!this.rendered) return;
      // swap at zero scale: even → after, odd → before
      img.src = i % 2 === 0 ? this.#afterURL : this.#beforeURL;
      // grow in
      await _evoAnimateValue(v => img.style.transform = `scale(${v})`, 0, 1, half);
      if (!this.rendered) return;
    }
    // Hold the final "after" sprite
    await sleep(this.#holdMs);
    if (!this.rendered) return;
    this.close();
  }

  async play() {
    try {
      [this.#beforeURL, this.#afterURL] = await Promise.all([
        _evoLoadSilhouette(this.#beforeSrc).then(_evoToObjectURL),
        _evoLoadSilhouette(this.#afterSrc).then(_evoToObjectURL),
      ]);
    } catch (err) {
      console.error("pokemon-assets | EvolveAnimation: failed to load sprites", err);
      return;
    }
    return new Promise((resolve) => {
      this.#resolve = resolve;
      this.render({ force: true });
    });
  }
}


/**
 * Play an evolution animation cycling back and forth between silhouetted
 * (white-on-black) versions of the two sprites.
 *
 * @param {TokenDocument} token - The token being evolved (source for the pre-evolution sprite)
 * @param {string} newSrc - Image path of the post-evolution sprite
 * @param {object} [options]
 * @param {"popup"|"sequencer"} [options.mode="popup"] - "popup" shows a pop-up dialog; "sequencer" plays the animation on the scene via Sequencer
 * @param {boolean} [options.locally=true] - Popup: show only for the calling user (true) or all users (false). Sequencer: play locally (true) or broadcast to all users (false).
 * @param {number} [options.cycles=8] - Number of full back-and-forth cycles before the final hold
 * @param {number} [options.startCycleMs=800] - Duration of the first cycle's shrink+grow, in milliseconds
 * @param {number} [options.endCycleMs=100] - Duration of the last cycle's shrink+grow (animation accelerates toward this)
 * @param {number} [options.holdMs=6000] - How long to hold the final evolved sprite before closing
 */
async function EvolveAnimation(token, newSrc, { mode = "popup", locally = true, cycles = 8, startCycleMs = 800, endCycleMs = 100, holdMs = 6000 } = {}) {
  const beforeSrc = token?.texture?.src ?? token?.img;
  if (!beforeSrc || !newSrc) return;

  if (mode === "sequencer") {
    const scene = tokenScene(token);
    const sceneVisible = scene?.id === canvas?.scene?.id;
    if (!sceneVisible) return;

    if (locally) {
      return _evolveSceneLocal(beforeSrc, newSrc, token.id, scene.id, cycles, startCycleMs, endCycleMs, holdMs);
    }
    return socket.current().executeForEveryone("evolveAnimationScene", beforeSrc, newSrc, token.id, scene.id, cycles, startCycleMs, endCycleMs, holdMs);
  }

  // mode === "popup"
  if (!locally) {
    return socket.current().executeForEveryone("evolveAnimationPopup", beforeSrc, newSrc, cycles, startCycleMs, endCycleMs, holdMs);
  }
  return new EvolveAnimationDialog({ beforeSrc, afterSrc: newSrc, cycles, startCycleMs, endCycleMs, holdMs }).play();
}


/**
 * Flash a token momentarily and play the hit noise, indicating it's taken damage
 * @param {*} actor the damaged actor
 * @param {*} token the token to flash
 * @param {boolean} lowHp if below 1/5 hp, we should play the alert
 */
async function IndicateDamage(actor, token, lowHp) {
  const scene = tokenScene(token);
  const sceneVisible = scene?.id === canvas?.scene?.id;
  if (!sceneVisible) return;
  
  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};

  const sequence = new Sequence({ moduleName: "pokemon-assets", softFail: true });
  sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/hit.mp3`)
      .volume(VolumeSettings.getVolume("damage"))
      .locally();
  if (!!token) {
    sequence.localAnimation()
      .on(token)
      .opacity(0.5)
      .duration(125)
      .waitUntilFinished();
    sequence.localAnimation()
      .on(token)
      .opacity(1)
      .duration(125)
      .waitUntilFinished();
    sequence.localAnimation()
      .on(token)
      .opacity(0.5)
      .duration(125)
      .waitUntilFinished();
    sequence.localAnimation()
      .on(token)
      .opacity(1)
      .duration(125)
      .waitUntilFinished();
  }
  
  // check if 1/5 hp or less
  if (lowHp && actor.isOwner) {
    sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/low-hp.mp3`)
      .volume(VolumeSettings.getVolume("low-hp"))
      // .audioChannel("interface")
      .locally();
  }

  sequence.play()
}


/**
 * Throw a Pokeball!
 * @param {*} source the source token
 * @param {*} target the targeted token
 * @param {*} img the image of the pokeball to throw
 * @param {*} hit whether the pokeball hit or not
 * @returns the sequence to play
 */
function ThrowPokeball(source, target, img, hit) {
  const scene = tokenScene(target);
  const sceneVisible = scene?.id == canvas?.scene?.id;
  if (!sceneVisible) return;
  Sequencer.Preloader.preload([
    "modules/pokemon-assets/audio/bgs/pokeball-throw.mp3",
    "modules/pokemon-assets/audio/bgs/pokeball-drop.mp3",
  ]);
  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};

  const targetCenter = target.center ?? {
    x: target.x + (target.width * (scene?.grid?.sizeX ?? 100) / 2),
    y: target.y + (target.height * (scene?.grid?.sizeY ?? 100) / 2)
  };

  const sourceCenter = source.center ?? {
    x: source.x + (source.width * (scene?.grid?.sizeX ?? 100) / 2),
    y: source.y + (source.height * (scene?.grid?.sizeY ?? 100) / 2)
  };

  const volume = VolumeSettings.getVolume("catch");
  const sequence = new Sequence({ moduleName: "pokemon-assets", softFail: true });
  sequence.sound()
    .file(`modules/pokemon-assets/audio/bgs/pokeball-throw.mp3`)
    .volume(volume)
    .locally();
  sequence.effect()
    .file(img)
    .atLocation(sourceCenter)
    .moveTowards(targetCenter)
    .missed(!hit)
    .duration(500)
    .size(0.35, { gridUnits: true })
    .randomSpriteRotation()
    .rotateOut(360, 100)
    .locally()
    .waitUntilFinished();
  sequence.sound()
    .file(`modules/pokemon-assets/audio/bgs/pokeball-drop.mp3`)
    .volume(volume)
    .locally()
    .waitUntilFinished();
  
  return sequence;
}

/**
 * Play a "Catch" animation from the thrown Pokeball
 * @param {*} target the targeted token
 * @param {*} img the image of the pokeball to throw
 * @param {*} shakes how many shakes the pokeball does
 * @param {*} caught whether or not to play the caught or escaped animation
 * @returns the sequence to play
 */
function CatchPokemon(target, img, shakes, caught, extendSequence=null) {
  const scene = tokenScene(target);
  const sceneVisible = scene?.id === canvas?.scene?.id;
  if (!sceneVisible) return extendSequence;
  Sequencer.Preloader.preload([
    "modules/pokemon-assets/audio/bgs/pokeball-shake.mp3",
    "modules/pokemon-assets/audio/bgs/pokeball-caught.mp3",
    "modules/pokemon-assets/audio/bgs/pokeball-escape.mp3",
  ]);

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  const volume = VolumeSettings.getVolume("catch");
  const sequence = extendSequence ?? new Sequence({ moduleName: "pokemon-assets", softFail: true });

  const targetCenter = target.center ?? {
    x: target.x + (target.width * (scene?.grid?.sizeX ?? 100) / 2),
    y: target.y + (target.height * (scene?.grid?.sizeY ?? 100) / 2)
  };

  sequence.localAnimation()
    .on(target)
    .opacity(0);
  sequence.effect()
    .file(img)
    .atLocation(targetCenter)
    .duration(2000)
    .size(0.35, { gridUnits: true })
    .locally()
    .waitUntilFinished();
  for (let shake=0; shake < shakes; shake++) {
    sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/pokeball-shake.mp3`)
      .volume(volume)
      .locally();
    sequence.effect()
      .file(img)
      .atLocation(targetCenter)
      .duration(2000)
      .size(0.35, { gridUnits: true })
      .rotateIn(45, 2000, { ease: "easeOutElastic", delay: 0 })
      .waitUntilFinished()
      .locally();
  }

  if (caught) {
    sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/pokeball-caught.mp3`)
      .volume(volume)
      .locally();
    sequence.effect()
      .file(img)
      .tint("#555555")
      .atLocation(targetCenter)
      .duration(2000)
      .size(0.35, { gridUnits: true })
      .locally()
      .waitUntilFinished();
  } else {
    sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/pokeball-escape.mp3`)
      .volume(volume)
      .locally();
    sequence.localAnimation()
      .on(target)
      .opacity(1);
  }
  
  return sequence;
}

/**
 * Play a "Summon" animation for a Pokemon
 * @param {*} target 
 * @param {*} extendSequence 
 * @returns 
 */
async function SummonPokemon(target, shiny, extendSequence=null) {
  const scene = tokenScene(target);
  const sceneVisible = scene?.id === canvas?.scene?.id;
  if (!sceneVisible) return extendSequence;

  const cry = game.modules.get(MODULENAME)?.api?.logic?.ActorCry(target?.actor);
  const preloads = ["modules/pokemon-assets/audio/bgs/pokeball-escape.mp3"];
  if (cry) preloads.push(cry);
  Sequencer.Preloader.preload(preloads);

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  const volume = VolumeSettings.getVolume("catch");
  const cryVolume = VolumeSettings.getVolume("cry");
  const sequence = extendSequence ?? new Sequence({ moduleName: "pokemon-assets", softFail: true });

  const targetCenter = target.center ?? {
    x: target.x + (target.width * (scene?.grid?.sizeX ?? 100) / 2),
    y: target.y + (target.height * (scene?.grid?.sizeX ?? 100) / 2)
  };

  sequence.sound()
    .file(`modules/pokemon-assets/audio/bgs/pokeball-escape.mp3`)
    .volume(volume)
    .locally()
  sequence.effect()
    .atLocation(targetCenter)
    .file("modules/pokemon-assets/img/animations/pokeball_open.json")
    .playbackRate(0.75)
    .size((target?.width ?? 1) * 3, { gridUnits: true })
    .locally()
    .waitUntilFinished();
  sequence.localAnimation()
    .on(target)
    .opacity(1);

  if (cry) {
    sequence.sound()
      .file(cry)
      .delay(150)
      .volume(cryVolume)
      .locally()
      .waitUntilFinished();
  }

  if (shiny) {
    sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/pokemon-shiny.mp3`)
      .delay(500)
      .volume(volume)
      .locally()
    sequence.effect()
      .atLocation(targetCenter)
      .delay(500)
      .file("modules/pokemon-assets/img/animations/shiny_sparkle.json")
      .playbackRate(0.5)
      .size((target?.width ?? 1) * 3, { gridUnits: true })
      .locally()
  }

  return sequence;
}

/**
 * Play a "Summon" animation for a wild Pokemon
 * @param {*} target 
 * @param {*} shiny 
 * @param {*} extendSequence 
 */
async function SummonWildPokemon(target, shiny, extendSequence=null) {
  const scene = tokenScene(target);
  const sceneVisible = scene?.id === canvas?.scene?.id;
  if (!sceneVisible) return extendSequence;

  const cry = game.modules.get(MODULENAME)?.api?.logic?.ActorCry(target?.actor);
  const preloads = ["modules/pokemon-assets/audio/bgs/grass-shake.mp3"];
  if (cry) preloads.push(cry);
  Sequencer.Preloader.preload(preloads);

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  const volume = VolumeSettings.getVolume("catch");
  const cryVolume = VolumeSettings.getVolume("cry");
  const sequence = extendSequence ?? new Sequence({ moduleName: "pokemon-assets", softFail: true });


  const targetCenter = target.center ?? {
    x: target.x + (target.width * (scene?.grid?.sizeX ?? 100) / 2),
    y: target.y + (target.height * (scene?.grid?.sizeX ?? 100) / 2)
  };

  sequence.sound()
    .file(`modules/pokemon-assets/audio/bgs/grass-shake.mp3`)
    .volume(volume)
    .locally()
  sequence.effect()
    .atLocation(targetCenter)
    .file("modules/pokemon-assets/img/animations/grass_shake.json")
    .playbackRate(0.2)
    .size((target?.width ?? 1) * 2, { gridUnits: true })
    .locally()
    .waitUntilFinished();

  if (cry) {
    sequence.sound()
      .file(cry)
      .volume(cryVolume)
      .locally()
      .waitUntilFinished();
  }

  if (shiny) {
    sequence.sound()
      .file(`modules/pokemon-assets/audio/bgs/pokemon-shiny.mp3`)
      .delay(500)
      .volume(volume)
      .locally()
    sequence.effect()
      .atLocation(targetCenter)
      .delay(500)
      .file("modules/pokemon-assets/img/animations/shiny_sparkle.json")
      .playbackRate(0.5)
      .size((target?.width ?? 1) * 3, { gridUnits: true })
      .locally()
  }

  return sequence;
}


/**
 * Play a "Retrieve" animation for a Pokemon going back into its Pokeball
 * @param {*} target 
 * @param {*} extendSequence 
 * @returns 
 */
async function RetrievePokemon(target, extendSequence=null) {
  const scene = tokenScene(target);
  const sceneVisible = scene?.id === canvas?.scene?.id;
  if (!sceneVisible) return extendSequence;

  Sequencer.Preloader.preload([
    "modules/pokemon-assets/audio/bgs/pokeball-retrieve.mp3",
  ]);

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  const volume = VolumeSettings.getVolume("catch");
  const sequence = extendSequence ?? new Sequence({ moduleName: "pokemon-assets", softFail: true });

  sequence.sound()
    .file(`modules/pokemon-assets/audio/bgs/pokeball-retrieve.mp3`)
    .volume(volume)
    .locally()
    .waitUntilFinished();
  return sequence;
}

/**
 * Play the Rock Smash animation and destroy the tile.
 * @param {TileDocument} tile the tile document to destroy using Rock Smash
 */
async function TriggerRockSmash(tile) {
  if (!game.user.isGM) return;

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  await sleep(300);
  await new Sequence()
    .sound()
      .file(`modules/pokemon-assets/audio/bgs/field-move-rock-smash.mp3`)
      .volume(VolumeSettings.getVolume("rock-smash"))
    .animation()
      .on(tile)
      .delay(100)
      .hide()
    .effect()
      .atLocation(tile)
      .file("modules/pokemon-assets/img/animations/rock_smash_frlg.json")
      .playbackRate(0.25)
      .size(1, { gridUnits: true })
      .belowTokens()
      .async()
    .play();
  await tile.delete();
}

/**
 * Play the Cut animation and destroy the tile.
 * @param {TileDocument} tile the tile document to destroy using Cut
 */
async function TriggerCut(tile) {
  if (!game.user.isGM) return;

  const { VolumeSettings } = game.modules.get(DGANAME).api ?? {};
  await sleep(300);
  await new Sequence()
    .sound()
      .file(`modules/pokemon-assets/audio/bgs/field-move-cut.mp3`)
      .volume(VolumeSettings.getVolume("cut"))
    .animation()
      .on(tile)
      .delay(100)
      .hide()
    .effect()
      .atLocation(tile)
      .file("modules/pokemon-assets/img/animations/cut_frlg.json")
      .playbackRate(0.25)
      .size(1, { gridUnits: true })
      .belowTokens()
      .async()
    .play();
  await tile.delete();
}

/**
 * Play the Whirlpool animation and destroy the tile.
 * @param {TileDocument} tile the tile document to destroy using Whirlpool
 */
async function TriggerWhirlpool(tile) {
  if (!game.user.isGM) return;

  await sleep(300);
  await new Sequence()
    .animation()
      .on(tile)
      .duration(1000)
      .fadeOut(1000)
      .opacity(1)
      .async()
    .play();
  await tile.delete();
}

/**
 * Play a climbing animation, either rock climb or waterfall
 * @param climbType either "rocky-wall" or "waterfall"
 * @param to the destination to move the token to
 * @param args 
 */
async function TriggerClimb(climbType, to, ...args) {
  const [scene, regionDocument, regionBehavior, { data: { token }, user }] = args;
  if (!token) return;
  if (user.id !== game.user.id) return; // run only as the triggering user

  const { TokenHasDirection } = game.modules.get(DGANAME)?.api?.scripts ?? {};

  // require the token to be facing towards "to"
  if (!(
      (to.x > token.x && TokenHasDirection(token, ["upright","right","downright"])) ||
      (to.x < token.x && TokenHasDirection(token, ["upleft","left","downleft"])) ||
      (to.y < token.y && TokenHasDirection(token, ["upleft","up","upright"])) ||
      (to.y > token.y && TokenHasDirection(token, ["downleft","down","downright"]))
    )) {
    return;
  }

  const tScene = tokenScene(token);
  const grid = tScene?.grid;

  // check if we can do this
  const logic = game.modules.get(MODULENAME).api.logic;
  const fieldMoveParty = logic.FieldMoveParty(token);

  switch (climbType) {
    case "rocky-wall":
      const hasFieldMoveRockClimb = fieldMoveParty.find(logic.CanUseRockClimb);
      if (await UseFieldMove("RockClimb", hasFieldMoveRockClimb, !!hasFieldMoveRockClimb && game.settings.get(MODULENAME, "canUseRockClimb"), token._climbing)) {
        // set a volatile local variable that this token is currently using Rock Climb
        token._climbing = true;
      } else {
        return;
      }
      const preTo = to;
      const animationOptions = {};

      let seq = await new Sequence();
      if (token.y > to.y) {
        const dgY = Math.round((token.y - preTo.y) / (grid?.sizeY ?? 100));
        animationOptions.duration = dgY * 100;

        for (let a=0; a<dgY; a++) {
          seq = seq.effect()
              .atLocation(grid?.getSnappedPoint({ 
                x: (token.x * (dgY - a) + preTo.x * (a)) / dgY,
                y: token.y - (a * grid.sizeY)
              }, { mode: CONST.GRID_SNAPPING_MODES.CENTER }))
              .file("modules/pokemon-assets/img/animations/rock_smash_dppt.json")
              .size(3, { gridUnits: true })
              // .belowTokens()
              .fadeOut(100)
              .delay(a * 100);
        }
      }
      seq.play();
      await token.update(to, {
        animation: animationOptions,
        movement: {
          [token.id]: {
            constrainOptions: {
              ignoreWalls: true,
              ignoreCost: true,
              ignoreTokens: true,
              history: false,
            }
          }
        }
      });

      return;
    case "waterfall":
      const hasFieldMoveWaterfall = fieldMoveParty.find(logic.CanUseWaterfall);
      if (await UseFieldMove("Waterfall", hasFieldMoveWaterfall, !!hasFieldMoveWaterfall && game.settings.get(MODULENAME, "canUseWaterfall"), token._waterfall)) {
        // set a volatile local variable that this token is currently using Waterfall
        token._waterfall = true;
      } else {
        return;
      }
      await token.update(to, {
        movement: {
          [token.id]: {
            constrainOptions: {
              ignoreWalls: true,
              ignoreCost: true,
              ignoreTokens: true,
              history: false,
            }
          }
        }
      });
      return;
    default: return;
  }
}

/**
 * A minimal auto-closing dialog used for the fishing "..." waiting phase.
 * Uses HandlebarsApplicationMixin(ApplicationV2) so no buttons are required
 * (DialogV2 mandates at least one button).
 */
class FishingWaitDialog extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  static DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      id: "fishing-wait-dialog",
      classes: ["dga", "footer-dialog", "dialog-prompt"],
      window: { positioned: true, resizable: false, minimizable: false },
      position: { width: "auto", height: "auto" },
    },
    { inplace: false }
  );

  static PARTS = {
    main: { template: "modules/pokemon-assets/templates/fishing-wait.hbs" },
  };

  async _prepareContext() { return {}; }
}

/**
 * Handle fishing at a fishing region.
 * Called by the DGA regionInteractions["fishing"] callback.
 * @param {RegionDocument} region - the fishing region being interacted with
 * @param {object} entry - the grid point inside the region the token is facing
 * @param {TokenDocument} token - the token attempting to fish
 * @returns {boolean} true if the interaction was handled (regardless of outcome)
 */
async function Fishing(region, entry, token) {
  const behavior = region.behaviors.find(b => b.type === `${MODULENAME}.fishing` && !b.disabled);
  if (!behavior) return false;

  // If waiting for a catch press, resolve it immediately
  if (token._fishingWaiting) {
    token._fishingWaiting(true);
    token._fishingWaiting = null;
    return true;
  }

  // Prevent re-entry; also handle cancel or catch press during active sequence
  if (token._fishing) {
    if (token._fishingCancelCallback) {
      // User pressed Enter during the "..." wait — cancel fishing
      token._fishingCancelCallback();
      token._fishingCancelCallback = null;
    }
    return true;
  }
  token._fishing = true;

  try {
    const { rodTables = [], cooldownSeconds = 0, noBiteChance = 50, gracePeriodSeconds = 5 } = behavior.system;
    const { Interact, FooterDialogPrompt, FooterDialogConfirm } = game.modules.get(DGANAME)?.api?.scripts ?? {};
    const api = game.modules.get(MODULENAME).api;

    // Check cooldown on the actor
    const actor = token.actor;
    if (cooldownSeconds > 0 && actor) {
      const nextFishTime = actor.getFlag(MODULENAME, "nextFishTime") ?? 0;
      if (game.time.worldTime < nextFishTime) {
        const remaining = Math.ceil(nextFishTime - game.time.worldTime);
        Interact();
        await FooterDialogPrompt({
          title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title"),
          content: game.i18n.format("POKEMON-ASSETS.Fishing.Cooldown", { seconds: remaining }),
        });
        return true;
      }
    }

    // Find matching rod + roll table by checking party members' items
    const party = api.logic.FieldMoveParty(token);
    let matchedRod = null;
    let fishingActor = null;

    for (const rodEntry of rodTables.toReversed()) {
      if (!rodEntry.rodUuid || !rodEntry.tableUuid) continue;
      for (const partyActor of party) {
        const hasRod = partyActor?.items?.some(item =>
          foundry.utils.getProperty(item, "_stats.compendiumSource") === rodEntry.rodUuid
        );
        if (hasRod) {
          matchedRod = rodEntry;
          fishingActor = partyActor;
          break;
        }
      }
      if (matchedRod) break;
    }

    if (!matchedRod) {
      Interact();
      await FooterDialogPrompt({
        title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title"),
        content: game.i18n.localize("POKEMON-ASSETS.Fishing.NoRod"),
      });
      return true;
    }

    // Ask if the player wants to fish (skip if we came from the Surf/Fish/Cancel dialog)
    const skipConfirm = !!token._skipFishSurfConfirm;
    token._skipFishSurfConfirm = false;
    let wantToFish = skipConfirm;
    if (!skipConfirm) {
      Interact();
      wantToFish = await new Promise((resolve) => FooterDialogConfirm({
        title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title"),
        content: game.i18n.localize("POKEMON-ASSETS.Fishing.AskFish"),
        yes: () => resolve(true),
        no: () => resolve(false),
      }));
    }

    if (!wantToFish) return true;

    // Determine no-bite outcome up front (so the wait time is not a tell)
    const noBite = Math.random() * 100 < noBiteChance;

    // Show "..." dialog. The wait can be cut short if the player presses Enter (cancel).
    const waitMs = (3 + Math.random() * 7) * 1000;
    const waitDialog = new FishingWaitDialog({
      window: { title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title") },
    });
    await waitDialog.render({ force: true });
    let waitCanceled = false;
    await new Promise((resolve) => {
      const timerId = setTimeout(resolve, waitMs);
      token._fishingCancelCallback = () => {
        waitCanceled = true;
        clearTimeout(timerId);
        resolve();
      };
    });
    token._fishingCancelCallback = null;
    await waitDialog.close({ animate: false });

    if (noBite || waitCanceled) {
      // Apply cooldown before showing the message
      if (cooldownSeconds > 0 && actor) {
        await actor.setFlag(MODULENAME, "nextFishTime", game.time.worldTime + cooldownSeconds);
      }
      Interact();
      await FooterDialogPrompt({
        title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title"),
        content: game.i18n.localize("POKEMON-ASSETS.Fishing.NoBite"),
      });
      return true;
    }

    // Something bit! Show the surprise "!" reaction over the token and start the timer immediately
    const gracePeriodMs = gracePeriodSeconds * 1000;
    const caughtPromise = new Promise((resolve) => {
      token._fishingWaiting = resolve;
      setTimeout(() => {
        if (token._fishingWaiting === resolve) {
          token._fishingWaiting = null;
          resolve(false);
        }
      }, gracePeriodMs);
    });
    TokenReact(token, "surprise"); // fire-and-forget — timer already running
    const caught = await caughtPromise;

    if (!caught) {
      Interact();
      await FooterDialogPrompt({
        title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title"),
        content: game.i18n.localize("POKEMON-ASSETS.Fishing.TooSlow"),
      });
      return true;
    }

    // Roll the matched table
    const rollTable = await fromUuid(matchedRod.tableUuid);
    if (!rollTable) {
      console.error(`pokemon-assets | Fishing: roll table not found: ${matchedRod.tableUuid}`);
      return true;
    }

    const result = (await rollTable.roll())?.results?.[0];
    const resultUuid = api.scripts.GetUuidFromTableResult?.(result);
    const resultDoc = resultUuid ? await fromUuid(resultUuid) : null;

    // Apply cooldown
    if (cooldownSeconds > 0 && actor) {
      await actor.setFlag(MODULENAME, "nextFishTime", game.time.worldTime + cooldownSeconds);
    }

    // Notify the GM via popup with the catcher's name and a link to the rolled result
    const { ShowGMPopup } = game.modules.get(DGANAME)?.api?.scripts ?? {};
    const catcherName = fishingActor?.name ?? token.name;
    const enrichedResult = resultDoc
      ? await TextEditor.enrichHTML(resultDoc.link)
      : game.i18n.localize("POKEMON-ASSETS.Fishing.UnknownResult");
    const gmMsg = await TextEditor.enrichHTML(
      game.i18n.format("POKEMON-ASSETS.Fishing.CatchNotification", { name: catcherName, result: enrichedResult })
    );
    ShowGMPopup?.(gmMsg);

    Interact();
    await FooterDialogPrompt({
      title: game.i18n.localize("POKEMON-ASSETS.Fishing.Title"),
      content: game.i18n.format("POKEMON-ASSETS.Fishing.Caught", { name: catcherName }),
    });

    return true;
  } finally {
    token._fishing = false;
    token._fishingCancelCallback = null; // safety cleanup
    token._interactionDisabled = false; // safety cleanup
    token._skipFishSurfConfirm = false; // safety cleanup
  }
}

export async function UseFieldMove(fieldMove, who, canUse, skipQuery) {
  const { Interact, FooterDialogPrompt, FooterDialogConfirm } = game.modules.get(DGANAME)?.api?.scripts ?? {};
  if (canUse) {
    let confirm = skipQuery;
    if (!skipQuery) {
      Interact();
      confirm = await new Promise((resolve)=>FooterDialogConfirm({
        title: game.i18n.localize(`POKEMON-ASSETS.FieldMoves.${fieldMove}.Title`),
        content: game.i18n.localize(`POKEMON-ASSETS.FieldMoves.${fieldMove}.CanUse`),
        yes: ()=>resolve(true),
        no: ()=>resolve(false),
      }));
    }
    if (confirm) {
      Interact();
      await FooterDialogPrompt({
        title: game.i18n.localize(`POKEMON-ASSETS.FieldMoves.${fieldMove}.Title`),
        content: game.i18n.format(`POKEMON-ASSETS.FieldMoves.${fieldMove}.Used`, { name: who?.name}),
      });
      return true;
    };
    return false;
  } else {
    Interact();
    await FooterDialogPrompt({
      title: game.i18n.localize(`POKEMON-ASSETS.FieldMoves.${fieldMove}.Title`),
      content: game.i18n.localize(`POKEMON-ASSETS.FieldMoves.${fieldMove}.CannotUse`),
    });
    return false;
  }
}



export function register() {
  const MODULE = game.modules.get(MODULENAME);
  MODULE.api ??= {};
  MODULE.api.scripts = {
    PokemonCenter,
    GrassShake,
    TokenReact,
    TrainerEyesMeet,
    PokemonComputer,
    SwitchScenes,
    HandleIce,
    HandleJumps,
    ThrowPokeball,
    CatchPokemon,
    SummonPokemon,
    SummonWildPokemon,
    RetrievePokemon,
    IndicateDamage,
    UseFieldMove,
    TriggerRockSmash,
    TriggerCut,
    TriggerClimb,
    TriggerWhirlpool,
    EvolveAnimation,
    Fishing,
  };

  socket.registerSocket("triggerRockSmash", async (tileId)=>TriggerRockSmash(await fromUuid(tileId)));
  socket.registerSocket("triggerCut", async (tileId)=>TriggerCut(await fromUuid(tileId)));
  socket.registerSocket("triggerWhirlpool", async (tileId)=>TriggerWhirlpool(await fromUuid(tileId)));

  socket.registerSocket("evolveAnimationPopup", (beforeSrc, afterSrc, cycles, cycleMs) => new EvolveAnimationDialog({ beforeSrc, afterSrc, cycles, cycleMs }).play());
  socket.registerSocket("evolveAnimationScene", _evolveSceneLocal);
}

export function registerAfterDependencies() {
  const MODULE = game.modules.get(MODULENAME);
  const DGA = game.modules.get(DGANAME);
  MODULE.api.scripts = {
    ...(DGA?.api?.scripts ?? {}),
    ...MODULE.api.scripts,
  };
  if (DGA?.api?.scripts) {
    DGA.api.scripts.TokenReact = TokenReact;
  }
};

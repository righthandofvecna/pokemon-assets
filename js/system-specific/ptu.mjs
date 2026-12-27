import { isTheGM, tokenScene, MODULENAME, DATNAME } from "../utils.mjs";
import { PokemonSheets } from "../pokemon-sheets.mjs"; 
import { _getTokenChangesForSpritesheet } from "../actor.mjs";
import { default as SPECIAL_CRIES } from "../../data/cries.js";

/**
 * A Chat Message listener, that should be run on EVERY client
 * @param {*} message 
 * @returns 
 */
async function OnCreateChatMessage(message) {

  //
  // Handle Capture Animations
  //
  if (message?.flags?.ptu?.context?.type === "capture-calculation") {
    if (!game.settings.get(MODULENAME, "playCaptureAnimation")) return;
    const context = message?.flags?.ptu?.context;
    const contextTarget = context.targets?.[0];
    if (!context || !contextTarget) return;
    // grab the two tokens
    const sourceId = context.actor;
    const targetId = contextTarget.token;
    if (!targetId || !sourceId) return;

    const target = await fromUuid(targetId);
    const source = target.scene.tokens.find(t=>t.actorId === sourceId);
    if (!source || !target) return;

    // get the ball image
    const item = await fromUuid(message?.flags?.ptu?.origin?.uuid);
    const ballImg = item?.img ?? game.settings.get(MODULENAME, "defaultBallImage");

    // get the roll and the dc
    const captureDC = contextTarget.dc?.value ?? 50;
    const roll = message.rolls[0]?.total ?? captureDC;
    const caught = contextTarget.outcome === "hit" || contextTarget.outcome === "crit-hit";
    const shakes = caught ? 3 : Math.max(0, Math.min(Math.round(3 * captureDC / roll), 3));

    // figure out if the previous accuracy check hit
    const hit = (()=>{
      const messages = game.messages.contents;
      for (let msgIdx = messages.length - 1; msgIdx >= 0; msgIdx--) {
        const msg = messages[msgIdx];
        if (msg.id === message.id) continue;
        if (msg.flags?.ptu?.context?.type !== "capture-throw") continue;
        if (msg.flags?.ptu?.context?.origin?.uuid !== message.flags.ptu.context?.origin?.uuid) continue;
        return msg.flags?.ptu?.context?.targets?.some(t=>t.outcome === "hit" || t.outcome === "crit-hit");
      }
      return false;
    })();
    
    let sequence = game.modules.get("pokemon-assets").api.scripts.ThrowPokeball(
      source,
      target,
      ballImg,
      hit);
    if (hit) {
      sequence = game.modules.get("pokemon-assets").api.scripts.CatchPokemon(
        target,
        ballImg,
        shakes,
        caught,
        sequence);
    }
    await sequence.play();
    return;
  }

  //
  // Handle the Damage Hit Indicator and sounds
  //
  if (message?.flags?.ptu?.appliedDamage?.isHealing === false) {
    if (!game.settings.get(MODULENAME, "playDamageAnimation")) return;
    const target = await fromUuid(message.flags?.ptu?.appliedDamage?.uuid);
    if (!target) return;

    // check if the target fainted
    if ((target.system?.health?.value ?? 0) <= 0) return;

    // check if 1/5 hp or less
    const lowHp = target.system?.health?.value <= target.system?.health?.max / 5;
    const token = game.scenes.active.tokens.find(t=>t.actor?.uuid === target.uuid);
    if (!token) return;
    
    game.modules.get("pokemon-assets").api.scripts.IndicateDamage(target, token, lowHp);
    return;
  }

  //
  // Handle Move Animations
  //
  if (message?.flags?.ptu?.context?.type === "attack-roll") {
    const context = message.flags.ptu.context;
    const origin = await fromUuid(message?.flags?.ptu?.origin?.uuid ?? context?.origin?.uuid ?? "").catch(() => null);
    if (!origin || origin.type !== "move") return;
    const scene = game.scenes?.get(message.speaker?.scene) ?? game.scenes?.active;
    const sourceTokenId = context.token ?? message.speaker?.token;
    const source = (sourceTokenId ? scene?.tokens?.get(sourceTokenId) : null)
      ?? (typeof sourceTokenId === "string" ? await fromUuid(sourceTokenId).catch(() => null) : null)
      ?? scene?.tokens?.find(t => t.actorId === context.actor);
    const targets = (context.targets ?? [])
      .map(t => t.token ?? t.actor)
      .filter(Boolean);
    if (!source) return;
    Hooks.callAll("pokemon-assets.playMoveAnimation", {
      move: origin,
      source,
      targets,
    });
    return;
  }
}


function _getPrototypeTokenUpdates(actor, species, formOverride=null) {
  const slug = species.slug;
  const dexNum = species.system.number;
  const regionalVariant = (()=>{
    if (slug.endsWith("-alolan")) return "alolan";
    if (slug.endsWith("-galarian")) return "galarian";
    if (slug.endsWith("-hisuian")) return "hisuian";
    if (slug.endsWith("-paldean")) return "paldean";
    return "";
  })();
  const gender = (()=>{
    if (actor.system.gender == "male") return "m";
    if (actor.system.gender == "female") return "f";
    return "";
  })();
  const form = formOverride || actor.system.form || "";

  const { img, settings } = PokemonSheets.getPokemon({
    dex: dexNum,
    shiny: actor.system.shiny,
    gender,
    region: regionalVariant,
    form,
  });
  if (img == null) return {};

  const updates = {
    "prototypeToken": settings,
  };
  return updates;
}


/**
 * Whenever an actor would be created, try to populate its sprite
 * @param {*} actor
 * @returns 
 */
function OnPreCreateActor(actor, data) {
  if (actor.type === "pokemon") {
    if (!game.settings.get(MODULENAME, "autoSetTokenSprite")) return;
    const species = actor.items.find(i=>i.type === "species");
    if (!species) return;
  
    const updates = _getPrototypeTokenUpdates(actor, species);
    actor.updateSource(updates);
    return;
  }

  if (actor.type === "character") {
    if (!game.settings.get(MODULENAME, "autoTrainerImage")) return;
    if (!(data.img ?? actor.img ?? "icons/svg/mystery-man.svg").includes("icons/svg/mystery-man.svg")) return;
  
    const img = (()=>{
      let possibleImages = PokemonSheets.allSheetKeys().filter(k=>k.startsWith("modules/pokemon-assets/img/trainers-overworld/trainer_")).map(k=>k.substring(46));
      const sex = (()=>{
        const sexSet = data?.system?.sex ?? actor?.system?.sex;
        if (!sexSet) return "";
        if (["f", "female", "girl", "woman", "lady", "she", "feminine", "fem", "dame", "gal", "lass", "lassie", "madam", "maiden", "doll", "mistress"].includes(sexSet.toLowerCase().trim())) {
          return "_f_";
        }
        return "_m_";
      })();
      possibleImages = possibleImages.filter(k=>k.includes(sex));
      // TODO: maybe filter also based on some mapping of classes to the official pokemon trainer classes?
      if (possibleImages.size === 0) return null;
      return [...possibleImages][~~(Math.random() * possibleImages.size)];
    })();
    if (!img) return;

    const updates = {
      img: `modules/pokemon-assets/img/trainers-profile/${img}`,
      prototypeToken: _getTokenChangesForSpritesheet(`modules/pokemon-assets/img/trainers-overworld/${img}`),
    }
    actor.updateSource(foundry.utils.deepClone(updates));
    foundry.utils.mergeObject(data, foundry.utils.deepClone(updates)); // this is just in case ptr1e changes the way it handles updates
    return;
  }
  
}

// Disable the autoscaling
function OnPreCreateToken(token, data) {
  if (!game.settings.get(MODULENAME, "autoSetTokenSprite")) return;
  token.updateSource({
    "flags.ptu.autoscale": false,
  });
}

/**
 *  Whenever a token would be created, try to populate its sprite
 */
function OnCreateToken(token, options) {
  // if the token is a pokemon, doesn't have a random image, and hasn't been configured yet, set its sprite
  (()=>{
    if (!isTheGM()) return;
    if (!game.settings.get(MODULENAME, "autoSetTokenSprite")) return;
    const actor = token.actor;
    if (!actor) return;
    if (actor.type !== "pokemon") return;
    if (actor.prototypeToken.randomImg) return;
  
    // check if the 'ptu' flag is set
    if (!token.flags.ptu) return;
  
    // check that the DAT flags are not set
    if (token.flags[DATNAME] !== undefined) return;
  
    const species = actor.itemTypes.species?.at(0);
    if (!species) return;
  
    const actorUpdates = _getPrototypeTokenUpdates(actor, species);
    const updates = foundry.utils.expandObject(actorUpdates)?.prototypeToken ?? {};
    token.update(updates);
  })();

}

async function RegenerateActorTokenImg(actor) {
  if (!actor) return;
  // check if the current actor image is a trainer
  if (actor.img.startsWith("modules/pokemon-assets/img/trainers-profile/")) {
    const trainerImg = `modules/pokemon-assets/img/trainers-overworld/${actor.img.substring(44)}`;
    if (PokemonSheets.hasSheetSettings(trainerImg)) {
      return _getTokenChangesForSpritesheet(trainerImg);
    }
  }

  // for Pokemon
  const species = actor.itemTypes.species?.at(0);
  if (!species) return;

  const actorUpdates = foundry.utils.expandObject(_getPrototypeTokenUpdates(actor, species));
  if (actorUpdates.prototypeToken === undefined) return;
  return foundry.utils.flattenObject(actorUpdates.prototypeToken);
}

/**
 * Test if a particular file path resolves
 * @param {string} filePath - The file path to test
 * @returns {Promise<boolean>} - Returns true if the file exists, false otherwise
 */
async function testFilePath(filePath) {
  try {
    const response = await fetch(filePath, { method: 'HEAD' });
    return response.ok;
  } catch (error) {
    return false;
  }
}


/**
 * Update the token source if we're updating a pokemon's species
 * @param {*} item 
 * @param {*} metadata 
 * @param {*} userId 
 */
function OnCreateItem(species, metadata, userId) {
  if (!isTheGM()) return;
  if (!game.settings.get(MODULENAME, "autoSetTokenSprite")) return;
  if (game.user.id !== userId) return;
  if (species.type !== "species") return;
  const actor = species.parent;
  if (!actor) return;

  const updates = _getPrototypeTokenUpdates(actor, species);
  actor.update(updates);
}

/**
 * Get the cry for a given actor
 * @param {*} actor 
 * @returns the path to the cry file
 */
function ActorCry(actor) {
  const species = actor?.species;
  if (!actor || !species) return null;

  const dn = species.system.number;
  if (!dn) return null;
  const slug = species?.system?.slug;
  
  if (dn >= 0 && dn <= 1025) {
    // Official Pokemon
    const dexNum = `${species.system.number}`.padStart(4, "0");
    if (!dexNum || dexNum === "0000") return null;
    const cryPath = `modules/pokemon-assets/audio/cries/${dexNum.substring(0, 2)}XX/${dexNum.substring(0, 3)}X/`;
    const form = (()=>{
      if (species.slug.endsWith("-alolan")) return "_alolan";
      if (species.slug.endsWith("-galarian")) return "_galarian";
      if (species.slug.endsWith("-hisuian")) return "_hisuian";
      if (species.slug.endsWith("-paldean")) return "_paldean";
      return actor.system.form ? `_${actor.system.form}` : "";
    })();
    const gender = (()=>{
      if (actor.system.gender == "male") return "m";
      if (actor.system.gender == "female") return "f";
      return "";
    })();
    const mega = (()=>{
      if (species.name.endsWith("-Mega-X")) return "_MEGA_X";
      if (species.name.endsWith("-Mega-Y")) return "_MEGA_Y";
      if (species.name.endsWith("-Mega")) return "_MEGA";
      return "";
    })();
    
    // check if everything is populated!
    for (const testSrc of [
      `${dexNum}${gender}${form}${mega}`,
      `${dexNum}${form}${mega}`,
      `${dexNum}${gender}${mega}`,
      `${dexNum}${form}`,
      `${dexNum}${mega}`,
      `${dexNum}${gender}`
    ]) {
      if (SPECIAL_CRIES.has(testSrc)) {
        return `${cryPath}${testSrc}.mp3`;
      }
    }
    return `${cryPath}${dexNum}.mp3`;
  } else {
    // Custom Pokemon
    const homebrewCries = game.settings.get(MODULENAME, "homebrewCryCache") ?? [];
    return homebrewCries.find(f=>f.endsWith(`/${dn}.mp3`)) ?? homebrewCries.find(f=>f.endsWith(`/${slug}.mp3`));
  }
}


function copySpritesheetFields(target, data) {
  if (typeof data.spritesheet !== "boolean") return;
  target.spritesheet = data.spritesheet;
  if (typeof data.animationframes === "number" && data.animationframes > 0) {
    target.animationframes = data.animationframes;
  }
  if (typeof data.sheetstyle === "string") {
    target.sheetstyle = data.sheetstyle;
  }
  if (typeof data.separateidle === "boolean") {
    target.separateidle = data.separateidle;
  }
}

function getTokenAlterationImage(rule) {
  if (rule.img == null) return null;
  if (typeof rule.img === "string" && !rule.img.includes("{")) return rule.img;
  const resolved = rule.resolveValue(rule.img, 0, { evaluate: false });
  return typeof resolved === "string" ? resolved : null;
}

function tryOverrideMegaEvolutionSprite(actor, imageSrc) {
  const basename = imageSrc.substring(imageSrc.lastIndexOf("/") + 1, imageSrc.lastIndexOf("."));
  const alternateForm = basename?.substring(basename.indexOf("_") + 1);
  const species = actor.itemTypes.species?.at(0);
  if (!alternateForm || !species) return false;

  const actorUpdates = _getPrototypeTokenUpdates(actor, species, alternateForm);
  const updates = foundry.utils.expandObject(actorUpdates)?.prototypeToken ?? {};
  if (!updates.texture && !updates.flags?.[DATNAME]?.sheetsrc) return false;

  actor.synthetics.tokenOverrides = foundry.utils.mergeObject(actor.synthetics.tokenOverrides, updates);
  return true;
}

function applyTokenImageOverrides(rule, imageSrc) {
  if (!imageSrc || typeof imageSrc !== "string") return;

  const { tokenOverrides } = rule.actor.synthetics;

  if (rule.spritesheet === true) {
    tokenOverrides.flags ??= {};
    tokenOverrides.flags[DATNAME] ??= {};
    tokenOverrides.flags[DATNAME].spritesheet = true;
    for (const key of ["sheetstyle", "animationframes", "separateidle"]) {
      if (rule[key] !== undefined) tokenOverrides.flags[DATNAME][key] = rule[key];
    }
    return;
  }

  // if we're updating the texture to something defined in pokemon-assets, do that
  if (PokemonSheets.hasSheetSettings(imageSrc)) {
    rule.actor.synthetics.tokenOverrides = foundry.utils.mergeObject(
      tokenOverrides,
      _getTokenChangesForSpritesheet(imageSrc),
    );
    return;
  }

  if (game.settings.get(MODULENAME, "autoOverrideMegaEvolutionSprite")) {
    if (tryOverrideMegaEvolutionSprite(rule.actor, imageSrc)) return;
  }

  // if not, disable spritesheet processing
  tokenOverrides.flags ??= {};
  tokenOverrides.flags[DATNAME] ??= { spritesheet: false };
  tokenOverrides.rotation ??= 0; // force rotation to be 0
}

function ExtendTokenImageRuleElement() {
  const builtins = CONFIG.PTU.rule.elements.builtin;
  if (!builtins) return;

  if (builtins.TokenImage) {
    builtins.TokenImage = class TokenImageRuleElementPA extends builtins.TokenImage {
      constructor(data, item, options = {}) {
        super(data, item, options);
        copySpritesheetFields(this, data);
      }

      afterPrepareData(...args) {
        super.afterPrepareData(...args);
        if (this.test()) applyTokenImageOverrides(this, this.value);
      }
    };
  }

  if (builtins.TokenAlteration) {
    builtins.TokenAlteration = class TokenAlterationRuleElementPA extends builtins.TokenAlteration {
      constructor(data, item, options = {}) {
        super(data, item, options);
        copySpritesheetFields(this, data);
      }

      afterPrepareData(...args) {
        super.afterPrepareData(...args);
        if (this.test()) applyTokenImageOverrides(this, getTokenAlterationImage(this));
      }
    };
  }
}

/**
 * Overridden for the purposes of mega evolutions, setting flags
 */
function PTUTokenDocument_prepareDerivedData(wrapped, ...args) {
  wrapped(...args);
  if (!(this.actor && this.scene)) return;
  const { tokenOverrides } = this.actor.synthetics;
  let needsRedraw = false;

  if (tokenOverrides.flags) {
    // if the token overrides for animation/spritesheet are set, we need to trigger a re-render of the token
    this.flags = foundry.utils.mergeObject(this.flags, tokenOverrides.flags);

    // if the sheetstyle is trainer3, animationframes needs to be 3
    if (this.flags[DATNAME]?.sheetstyle === "trainer3") {
      this.flags[DATNAME].animationframes = 3;
    };

    // check against the current flags to see if we need to redraw
    if (this._cachedFlags) {
      for (const key of ["spritesheet", "sheetsrc", "sheetstyle", "animationframes", "idleframe"]) {
        needsRedraw ||= this.flags?.[DATNAME]?.[key] != this._cachedFlags?.[DATNAME]?.[key];
      }
    }
    this._cachedFlags = foundry.utils.deepClone(this.flags);
  }

  if (tokenOverrides.rotation !== undefined) {
    this.rotation = tokenOverrides.rotation;
  }

  const tobj = this._destroyed ? null : this._object;
  if (needsRedraw && this.rendered && !tobj?.isPreview) {
    tobj.renderFlags?.set({
      redraw: true
    });
    tobj.applyRenderFlags();
  }
}


/* ------------------------------------------------------------------------- */
/*                            PTR1e Region Controls                          */
/* ------------------------------------------------------------------------- */


/**
 * Pokemon Computer config
 * @param {*} regionConfig 
 */
async function PokemonComputer(regionConfig) {
  // get the direction we need to look in order to trigger this
  const directions = (await game.modules.get("pokemon-assets").api.scripts.UserChooseDirections({
    prompt: "Which direction(s) should the token be facing in order to be able to activate the computer?",
    directions: ["upleft", "up", "upright"],
  })) ?? [];
  if (directions.length === 0) return;

  // create the document
  const pokemonComputerData = {
    type: "executeScript",
    name: "Pokemon Computer",
    flags: {
      [MODULENAME]: {
        "hasTokenInteract": true,
      },
    },
    system: {
      source: `const { token } = arguments[3]?.data;
if (!token || !game.modules.get("pokemon-assets")?.api?.scripts?.TokenHasDirection(token, ${JSON.stringify(directions)})) return;
await game.modules.get("pokemon-assets")?.api?.scripts?.PokemonComputer(...arguments);`,
    }
  };
  await regionConfig.options.document.createEmbeddedDocuments("RegionBehavior", [pokemonComputerData]);
  return;
}

function _getPartyFolder(actor) {
  const trainerFolder = actor.folder;
  if (!trainerFolder) return null;
  return trainerFolder.children.find(folder => folder.folder.name == "Party")?.folder ?? game.folders.find(folder => folder.name == "Party" && folder._source.folder == trainerFolder.id) ?? null;
}

/**
 * Gets all the party members of the given actor
 * @param {PTUActor} actor 
 */
function GetParty(actor) {
  const trainerFolder = actor.folder;
  if (!trainerFolder) return [actor];
  const party = _getPartyFolder(actor);

  // If the trainer has a party folder, get the pokemon from the folder
  if (party) {
    return [actor, ...party.contents.filter(actor => actor.type == "pokemon")];
  }

  // Otherwise, get the pokemon from the flag
  return [actor, ...game.actors.filter(pkmn =>
    pkmn.type == "pokemon" &&
    pkmn.flags?.ptu?.party?.trainer == actor.id &&
    !pkmn.flags?.ptu?.party?.boxed)];
}

/**
 * Update the ownership of the given pokemon to match the ownership of the given actor, and set the "trainer" flag to the actor's id
 */
async function AssignPokemonToActor(pokemon, actor) {
  if (!pokemon || !actor) return;
  // upgrade ownership of pokemon to the same as actor
  const ownership = foundry.utils.deepClone(pokemon.ownership);
  for (const playerId of Object.keys(actor.ownership)) {
    ownership[playerId] = Math.max(ownership[playerId] ?? 0, actor.ownership[playerId]);
  }
  const folder = _getPartyFolder(actor);
  const update = {
    ownership,
    "flags.ptu.party.trainer": actor.id,
    "flags.ptu.party.boxed": false,
    folder: folder ? folder.id : null,
  }
  await pokemon.update(update);
}

/**
 * Returns a function which takes in an actor and returns a boolean, true if the actor has the given move
 * @param {string} name 
 */
function HasMoveFunction(slug) {
  /**
   * Returns whether or not the actor can use the move "slug"
   * @param {PTR2eActor} actor
   * @return true if the actor can use the given move
   */
  return function (actor) {
    return actor.itemTypes.move.some(m=>m.slug === slug);
  };
}



/**
 * Get whether the actor is uncatchable because it has a second+ health bar that isn't depleted.
 * @param {Actor} actor
 */
function IsUncatchable(actor) {
  // uncatchable if a second+ health bar is configured on the token and not depleted
  return actor?.system?.boss?.is && actor?.system?.boss?.bars > 0;
}


/**
 * Award items, deduplicating items that can be deduplicated
 * @returns 
 */
async function AwardItems(actor, items) {
  if (!actor || !items || !Array.isArray(items)) return;
  if (!(items instanceof Array)) items = [items];
  // deduplicate by compendiumSource
  const deduplicated = {}
  const deduplicatedCount = {};
  for (const item of items) {
    const key = item._stats?.compendiumSource ?? `${item.id}`;
    if (!deduplicatedCount[key]) {
      deduplicated[key] = item;
      deduplicatedCount[key] = 1;
    } else {
      deduplicatedCount[key]++;
    }
  }
  
  const itemUpdates = [];
  const itemCreates = [];
  for (const key of Object.keys(deduplicated)) {
    const item = deduplicated[key];
    const existingItem = actor.getStackableItem?.(item) ?? null;
    if (existingItem) {
      itemUpdates.push({ _id: existingItem.id, "system.quantity": (deduplicatedCount[key] * (item?.system?.quantity || 1)) + (existingItem?.system?.quantity ?? 1) });
    } else {
      item.system.quantity = deduplicatedCount[key];
      itemCreates.push(item);
    }
  }
  if (itemCreates.length > 0) await actor.createEmbeddedDocuments("Item", itemCreates);
  if (itemUpdates.length > 0) await actor.updateEmbeddedDocuments("Item", itemUpdates);
}


function fixLockAndKey() {
  if (!game.modules.get("LocknKey")?.active) return;
  Hooks.on("ready", ()=> {
    Hooks.on("renderItemSheet", (item, html, context)=>{
      // move the button into the nav
      $(html).find(`a[data-tab="LocknKey"]`).detach().appendTo($(html).find(`nav.tabs[data-group="primary"]`));

      $(html).find(`.tab.LocknKey`).css("flex-direction", "column");
    });
  });
}


function ActorSpeciesName(actor) {
  const species = actor?.itemTypes?.species?.[0];
  let name = species?.name ?? actor?.name ?? null;
  if (!name) return null;
  const form = actor?.system?.form || species?.system?.form || "";
  if (form && name.toLowerCase().endsWith(form.toLowerCase())) {
    name = name.slice(0, -form.length - 1).trim();
  }
  return name.trim();
}

export function register() {
  Hooks.on("createChatMessage", OnCreateChatMessage);
  Hooks.on("preCreateActor", OnPreCreateActor);
  Hooks.on("preCreateToken", OnPreCreateToken);
  Hooks.on("createToken", OnCreateToken);
  Hooks.on("createItem", OnCreateItem);

  ExtendTokenImageRuleElement();
  libWrapper.register("pokemon-assets", "CONFIG.PTU.Token.documentClass.prototype.prepareDerivedData", PTUTokenDocument_prepareDerivedData, "WRAPPER");

  // extend

  const module = game.modules.get(MODULENAME);
  module.api ??= {};
  module.api.regionScripts = {
    ...(module.api.regionScripts ?? {}),
    "pokemonComputer": {
      "label": "Pokemon Computer",
      "callback": PokemonComputer,
    },
  }

  module.api.logic ??= {};
  module.api.logic.HealParty ??= async (actors) => {
    if (game.ptu?.macros?.applyRest) game.ptu.macros.applyRest(8, true, actors);
    else {
      const actorUpdates = [];
      for (const actor of actors) {
        if (!actor) continue;
        await actor.deleteEmbeddedDocuments("Item", actor.items.filter(i=>i.type === "condition" && !i.isGranted).map(i => i.id));
        actorUpdates.push({
          "_id": actor.id,
          "system.health.value": actor.system.health.total,
          "system.health.injuries": Math.max(0, actor.system.health.injuries - 3)
        });
      }
      if (actorUpdates.length > 0) {
        await Actor.updateDocuments(actorUpdates);
      }
    }
  };
  module.api.logic.GetSummonSource ??= async (token) => {
    const actor = token.actor;
    const trainer = actor.trainer ?? actor?.folder?.folder?.contents?.[0] ?? null;
    if (trainer === null) return null;
    const source = tokenScene(token)?.tokens.find(t=>t.actor?.id === trainer.id) ?? null;
    const ballImg = await (async ()=>{
      const img = `systems/ptu/images/item_icons/${actor.system.pokeball?.toLowerCase()}.webp`;
      if (actor.system.pokeball && testFilePath(img)) return img;
      return game.settings.get(MODULENAME, "defaultBallImage");
    })();
    return { source, ballImg };
  };
  module.api.logic.FieldMoveParty ??= (token)=>GetParty(token.actor);
  module.api.logic.CanUseRockSmash ??= HasMoveFunction("rock-smash");
  module.api.logic.CanUseCut ??= HasMoveFunction("cut");
  module.api.logic.CanUseStrength ??= HasMoveFunction("strength");
  module.api.logic.CanUseRockClimb ??= HasMoveFunction("rock-climb");
  module.api.logic.CanUseWaterfall ??= HasMoveFunction("waterfall");
  module.api.logic.CanUseWhirlpool ??= HasMoveFunction("whirlpool");
  module.api.logic.CanUseSurf ??= HasMoveFunction("surf");

  module.api.logic.ActorCry ??= ActorCry;
  module.api.logic.ActorSpeciesName ??= ActorSpeciesName;
  module.api.logic.ActorShiny ??= (actor)=>actor?.system?.shiny;
  module.api.logic.IsUncatchable ??= IsUncatchable;
  module.api.logic.IsAlpha ??= (actor)=>actor?.items?.contents?.some(i=>["alpha-pokemon"].includes(i.system.slug)) ?? false;

  module.api.logic.isPokemon ??= (token)=>token?.actor?.type === "pokemon";

  // Register per-system fishing defaults.
  // Replace the UUID values with the actual compendium UUIDs for PTU rods and tables.
  module.api.logic.fishingDefaults = {
    rodTables: [
      { rodUuid: "Compendium.ptu.items.Item.quJEcLDXKQxNL8Ov", tableUuid: "Compendium.ptu.rolltables.RollTable.zjTrDSr3fyDXBxW4" },
      { rodUuid: "Compendium.ptu.items.Item.7TrnYWHd3gnwtOYK", tableUuid: "Compendium.ptu.rolltables.RollTable.TfCBUSHPSRZilbip" },
      { rodUuid: "Compendium.ptu.items.Item.eLoWPRzahOnCq1jB", tableUuid: "Compendium.ptu.rolltables.RollTable.TpeVUMRq2iRXInaA" },
    ],
    cooldownSeconds: 0,
    noBiteChance: 50,
    gracePeriodSeconds: 5,
  };

  module.api.logic.CanTokenMoveThrough = (movingToken, blockingToken)=>movingToken?.actor?.flags?.ptu?.rollOptions?.movement?.["self:unconstrained-movement"] ?? false;

  module.api.scripts ??= {};
  module.api.scripts.HasMoveFunction ??= HasMoveFunction;
  module.api.scripts.RegenerateActorTokenImg ??= RegenerateActorTokenImg;
  module.api.scripts.AwardItems ??= AwardItems;
  module.api.scripts.AssignPokemonToActor ??= AssignPokemonToActor;

  try {
    fixLockAndKey();
  } catch (e) {
    console.error(`ptu.fixLockAndKey:`, e);
  }
}
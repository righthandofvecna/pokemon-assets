import { MODULENAME } from "./utils.mjs";
import { MOVE_ANIMATIONS } from "../data/move-animations.js";

/**
 * Normalize a move name, slug, or Item document into a canonical kebab-case key
 * matching the keys in `data/move-animations.js`.
 * @param {string|Item|object} move
 * @returns {string|null}
 */
export function normalizeMoveKey(move) {
  if (!move) return null;
  const raw = typeof move === "string"
    ? move
    : (move?.system?.slug ?? move?.slug ?? move?.name ?? null);
  if (!raw || typeof raw !== "string") return null;
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return key || null;
}

/**
 * Look up a move animation entry by name, slug, or Item document.
 * @param {string|Item|object} move
 * @returns {object|null}
 */
export function getMoveAnimation(move) {
  const key = normalizeMoveKey(move);
  if (!key) return null;
  return MOVE_ANIMATIONS[key] ?? null;
}

/**
 * Check whether an animation definition exists for the given move.
 * @param {string|Item|object} move
 * @returns {boolean}
 */
export function hasMoveAnimation(move) {
  return getMoveAnimation(move) !== null;
}

/**
 * Resolve a Token, TokenDocument, Actor, or UUID string to a TokenDocument (or Token).
 * @param {Token|TokenDocument|Actor|string|null} entity
 * @returns {Promise<Token|TokenDocument|null>}
 */
async function resolveToken(entity) {
  if (!entity) return null;
  if (typeof entity === "string") {
    entity = await fromUuid(entity).catch(() => null);
    if (!entity) return null;
  }
  // Already a Token or TokenDocument
  if (entity.documentName === "Token" || entity.document?.documentName === "Token") {
    return entity;
  }
  // Actor -> find an active token on the current scene
  if (entity.documentName === "Actor") {
    const activeTokens = entity.getActiveTokens?.(true, true) ?? [];
    if (activeTokens.length > 0) return activeTokens[0];
    return game.scenes?.active?.tokens?.find(t => t.actor?.uuid === entity.uuid || t.actorId === entity.id) ?? null;
  }
  return entity;
}

/**
 * Apply AutomatedAnimations-style section options to a Sequencer EffectSection.
 * @param {EffectSection} effect
 * @param {object} opts
 * @param {object} context
 */
function applyEffectOptions(effect, opts, { isStretched, target, sectionName }) {
  if (!opts) return effect;

  if (typeof opts.delay === "number" && opts.delay > 0) {
    effect.delay(opts.delay);
  }
  if (typeof opts.repeat === "number" && opts.repeat > 1) {
    effect.repeats(opts.repeat, typeof opts.repeatDelay === "number" ? opts.repeatDelay : 250);
  }
  if (typeof opts.opacity === "number" && opts.opacity !== 1) {
    effect.opacity(opts.opacity);
  }
  if (typeof opts.playbackRate === "number" && opts.playbackRate !== 1) {
    effect.playbackRate(opts.playbackRate);
  }
  if (typeof opts.fadeIn === "number" && opts.fadeIn !== 250) {
    effect.fadeIn(opts.fadeIn);
  }
  if (typeof opts.fadeOut === "number" && opts.fadeOut !== 500) {
    effect.fadeOut(opts.fadeOut);
  }
  if (opts.zIndex !== undefined && opts.zIndex !== 1) {
    effect.zIndex(opts.zIndex);
  }
  if (opts.elevation === 0) {
    effect.belowTokens();
  }
  if (opts.randomOffset) {
    effect.randomOffset();
  }
  if (opts.isMasked && target) {
    effect.mask(target);
  }
  if (typeof opts.rotate === "number" && opts.rotate !== 0 && !isStretched) {
    effect.rotate(opts.rotate);
  }
  if (!isStretched && typeof opts.size === "number" && opts.size !== 1) {
    effect.scaleToObject(opts.size);
  }

  // ColorMatrix filter for tint / contrast / saturation
  const hasTint = opts.tint && opts.tintColor && opts.tintColor.toUpperCase() !== "#FFFFFF";
  const hasContrast = typeof opts.contrast === "number" && opts.contrast !== 0;
  const hasSaturation = typeof opts.saturation === "number" && opts.saturation !== 0;
  if (hasTint) {
    effect.tint(opts.tintColor);
  }
  if (hasContrast || hasSaturation) {
    const matrix = {};
    if (hasContrast) matrix.contrast = opts.contrast;
    if (hasSaturation) matrix.saturate = opts.saturation;
    effect.filter("ColorMatrix", matrix);
  }

  if (opts.isWait || (sectionName === "source" && opts.isWait === true)) {
    effect.waitUntilFinished();
  }

  return effect;
}

/**
 * Add a single animation section (source / primary / target / secondary) to a Sequence.
 * @param {Sequence} sequence
 * @param {object} section
 * @param {object} params
 * @returns {boolean} True if an effect was added
 */
function addSectionEffect(sequence, section, { source, target, category, sectionName }) {
  if (!section?.file) return false;

  const file = section.file;
  if (file.startsWith("jb2a.") && Sequencer?.Database?.entryExists && !Sequencer.Database.entryExists(file)) {
    console.warn(`[${MODULENAME}] | Move animation DB entry not found: "${file}"`);
    return false;
  }

  const opts = section.options ?? {};
  const effect = sequence.effect().file(file);

  let isStretched = false;
  if (sectionName === "source") {
    effect.atLocation(source);
  } else if (sectionName === "primary" && (category === "melee" || category === "range") && target && target !== source) {
    isStretched = true;
    const stretchOpts = {};
    if (opts.onlyX) stretchOpts.onlyX = true;
    if (opts.reverse) {
      effect.atLocation(target).stretchTo(source, stretchOpts);
    } else {
      effect.atLocation(source).stretchTo(target, stretchOpts);
    }
  } else if (sectionName === "primary" && category === "ontoken") {
    const anchorToken = opts.playOn === "source" ? source : (target ?? source);
    effect.atLocation(anchorToken);
  } else {
    const anchorToken = target ?? source;
    effect.atLocation(anchorToken);
    if (opts.rotateSource && source && source !== anchorToken) {
      effect.rotateTowards(source);
    }
  }

  applyEffectOptions(effect, opts, { isStretched, target: target ?? source, sectionName });

  if (section.sound?.file) {
    const s = section.sound;
    const sound = sequence.sound().file(s.file);
    if (typeof s.volume === "number") sound.volume(s.volume);
    if (typeof s.delay === "number" && s.delay > 0) sound.delay(s.delay);
    if (typeof s.startTime === "number" && s.startTime > 0) sound.startTime(s.startTime);
    if (typeof s.repeat === "number" && s.repeat > 1) {
      sound.repeats(s.repeat, typeof s.repeatDelay === "number" ? s.repeatDelay : 250);
    }
  }

  return true;
}

/**
 * Play a move animation using Sequencer.
 *
 * Designed to be system-agnostic: any system hook can call this directly via
 * `game.modules.get("pokemon-assets").api.scripts.PlayMoveAnimation(...)`
 * or via `Hooks.callAll("pokemon-assets.playMoveAnimation", { move, source, targets })`.
 *
 * @param {object} params
 * @param {string|Item|object} params.move - Move name, slug, or Item document
 * @param {Token|TokenDocument|Actor|string} params.source - Attacking token/actor/UUID
 * @param {Array<Token|TokenDocument|Actor|string>|Token|TokenDocument|Actor|string} [params.targets] - Target token(s)/actor(s)/UUID(s)
 * @param {Sequence|null} [params.sequence] - Optional existing Sequencer Sequence to append to
 * @param {object} [params.options]
 * @param {boolean} [params.options.play=true] - Whether to immediately call `.play()`
 * @param {boolean} [params.options.force=false] - Ignore the `playMoveAnimations` world setting
 * @returns {Promise<Sequence|null>}
 */
export async function PlayMoveAnimation({
  move,
  source,
  targets = [],
  sequence = null,
  options = {},
} = {}) {
  if (!game.modules.get("sequencer")?.active || typeof Sequence === "undefined") return null;
  if (!options.force && !game.settings.get(MODULENAME, "playMoveAnimations")) return null;

  const anim = getMoveAnimation(move);
  if (!anim) return null;

  const sourceToken = await resolveToken(source);
  if (!sourceToken) return null;

  const rawTargets = Array.isArray(targets) ? targets : (targets ? [targets] : []);
  const resolvedTargets = [];
  for (const t of rawTargets) {
    const rt = await resolveToken(t);
    if (rt) resolvedTargets.push(rt);
  }
  if (resolvedTargets.length === 0) {
    resolvedTargets.push(sourceToken);
  }

  const seq = sequence ?? new Sequence();
  let addedAny = false;

  if (anim.source) {
    addedAny = addSectionEffect(seq, anim.source, {
      source: sourceToken,
      target: resolvedTargets[0],
      category: anim.type,
      sectionName: "source",
    }) || addedAny;
  }

  for (const targetToken of resolvedTargets) {
    if (anim.primary) {
      addedAny = addSectionEffect(seq, anim.primary, {
        source: sourceToken,
        target: targetToken,
        category: anim.type,
        sectionName: "primary",
      }) || addedAny;
    }
    if (anim.target) {
      addedAny = addSectionEffect(seq, anim.target, {
        source: sourceToken,
        target: targetToken,
        category: anim.type,
        sectionName: "target",
      }) || addedAny;
    }
    if (anim.secondary) {
      addedAny = addSectionEffect(seq, anim.secondary, {
        source: sourceToken,
        target: targetToken,
        category: anim.type,
        sectionName: "secondary",
      }) || addedAny;
    }
  }

  if (!addedAny) return null;
  if (options.play !== false && !sequence) {
    await seq.play();
  }
  return seq;
}

export function register() {
  Hooks.on("pokemon-assets.playMoveAnimation", (payload) => {
    PlayMoveAnimation(payload);
  });

  const module = game.modules.get(MODULENAME);
  module.api ??= {};
  module.api.moveAnimations = MOVE_ANIMATIONS;
  module.api.logic ??= {};
  module.api.logic.NormalizeMoveKey ??= normalizeMoveKey;
  module.api.logic.GetMoveAnimation ??= getMoveAnimation;
  module.api.logic.HasMoveAnimation ??= hasMoveAnimation;
  module.api.scripts ??= {};
  module.api.scripts.PlayMoveAnimation ??= PlayMoveAnimation;
}

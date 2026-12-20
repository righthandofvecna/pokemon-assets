
export const MODULENAME = "pokemon-assets";
export const DATNAME = "dylans-animated-tokens";
export const DGANAME = "dylans-general-automations";

export const MYSTERY_MAN = "icons/svg/mystery-man.svg";

export function early_isGM() {
	const level = game.data.users.find(u => u._id == game.data.userId).role;
	const gmLevel = CONST.USER_ROLES.ASSISTANT;
	return level >= gmLevel;
}

export function isTheGM() {
	return game.user.isActiveGM;
}

export function isGMOnline() {
	return game.users.some(u=>u.active && u.isGM);
}

export async function sleep(ms) {
	return new Promise((resolve)=>setTimeout(resolve, ms))
}

export function snapToGrid({ x, y }, grid) {
	return {
		x: Math.floor(x / grid.sizeX) * grid.sizeX,
		y: Math.floor(y / grid.sizeY) * grid.sizeY,
	}
}

export function centerTokenMovement(token, movement) {
	return token?.parent?.grid?.getSnappedPoint(
		movement?.passed?.waypoints?.[0],
		{ mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER});
}

function _norm_angle(a) {
  return a < 0 ? a + 360 : (a >= 360 ? a - 360 : a);
}

export function angleDiff(a, b) {
	return Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
}

/**
 * 
 * @param {object} a the thing that has the rotation
 * @param {number} a.x
 * @param {number} a.y
 * @param {number} a.w
 * @param {number} a.h
 * @param {number} a.r
 * @param {object} b the thing we want to check for adjacency
 * @param {number} b.x
 * @param {number} b.y
 * @param {number} b.w
 * @param {number} b.h
 */
export function isFacing(a, b) {
	const direction = (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI) - 90;
  return Math.floor(_norm_angle(direction + 22.5) / 8) == Math.floor(_norm_angle(a.r + 22.5) / 8);
}

/**
 * 
 * @param {object} a the thing that has the rotation
 * @param {number} a.x
 * @param {number} a.y
 * @param {number} a.w
 * @param {number} a.h
 * @param {number} a.r
 * @param {object} b the thing we want to check for adjacency
 * @param {number} b.x
 * @param {number} b.y
 * @param {number} b.w
 * @param {number} b.h
 * @param {boolean} requireFacing whether or not we should require a to be facing b
 */
export function isAdjacent(a, b, requireFacing=true) {
  if (!((Math.abs(b.x - a.x) * 2 <= a.w + b.w) && (Math.abs(b.y - a.y) * 2 <= a.h + b.h))) {
    return false;
  }
  if (!requireFacing) return true;
  // check facing
  return isFacing(a, b);
}

export function tokenScene(token) {
	return token?.scene ?? token?.parent ?? game.scenes.active;
}

export function listenFilepickerChange(filepicker, onChange) {
	$(filepicker).on("change", "input[type='text']", function() {onChange(this.value)});
  // dumb workaround to listen on the filepicker button too
  $(filepicker).on("click", "button", function () {
    const filePicker = $(this).closest("file-picker")?.get(0)?.picker;
    if (!filePicker) return;
    filePicker.callback = ((callback)=>{
      return function () {
        if (callback) callback(...arguments);
        onChange(arguments[0]);
      }
    })(filePicker.callback);
  })
}

export async function getFiles(path) {
	if (!path) return [];
	if (path.startsWith("/")) path = path.slice(1);
	if (path.endsWith("/")) path = path.slice(0, -1);
	// The Forge needs `foundry.applications.apps.FilePicker.implementation`
	return (await foundry.applications.apps.FilePicker.implementation.browse("data", path).catch(()=>null))?.files ?? [];
}

export function getCombatsForScene(sceneId) {
	const combats = game.combats.filter(c=>c?.active && c?.scene?.uuid === sceneId) ?? [];
	if (combats.length > 0) return combats;
	// PTR 2e automatically disconnects the combat from the scene, so let's check the participants' scene IDs instead
	return game.combats.contents.filter(c=>c?.active && c?.combatants?.contents?.some(p=>p.sceneId === sceneId)) ?? [];
}

// Direction functions
export function getAngleFromDirection(d) {
	switch (d) {
		case "down": return 0;
		case "left": return 90;
		case "right": return 270;
		case "up": return 180;
		case "downleft": return 45;
		case "downright": return 315;
		case "upleft": return 135;
		case "upright": return 225;
	}
	return 0;
}

export function getDirectionFromAngle(angle) {
	switch (( 8 + Math.floor(((angle + 22.5) % 360) / 45) ) % 8) {
		case 0: return "down";
		case 1: return "downleft";
		case 2: return "left";
		case 3: return "upleft";
		case 4: return "up";
		case 5: return "upright";
		case 6: return "right";
		case 7: return "downright";
	}
	return "down";
}

export function getGridDirectionFromAngle(angle) {
	switch (( 8 + Math.floor(((angle + 22.5) % 360) / 45) ) % 8) {
	  case 0: return CONST.MOVEMENT_DIRECTIONS.DOWN;
		case 1: return CONST.MOVEMENT_DIRECTIONS.DOWN_LEFT;
		case 2: return CONST.MOVEMENT_DIRECTIONS.LEFT;
		case 3: return CONST.MOVEMENT_DIRECTIONS.UP_LEFT;
		case 4: return CONST.MOVEMENT_DIRECTIONS.UP;
		case 5: return CONST.MOVEMENT_DIRECTIONS.UP_RIGHT;
		case 6: return CONST.MOVEMENT_DIRECTIONS.RIGHT;
		case 7: return CONST.MOVEMENT_DIRECTIONS.DOWN_RIGHT;
	}
}

/* ------------------------------------------------------------------------- */
/*                       Pokemon Syllable Splitting                          */
/* ------------------------------------------------------------------------- */

const POKEMON_DIALOGUE_EXCEPTIONS = {
  archeops: ["Arche", "Ops"],
  beheeyem: ["Behee", "Yem"],
  chesnaught: ["Ches", "Naught"],
  espathra: ["Espa", "Thra"],
  floette: ["Flo", "Ette"],
  "hakamo-o": ["Haka", "Mo"],
  hariyama: ["Hari", "Yama"],
  "jangmo-o": ["Jang", "Mo"],
  "kommo-o": ["Kom", "Mo"],
  kricketot: ["Kricke", "Tot"],
  kricketune: ["Kricke", "Tune"],
  magearna: ["Mage", "Arna"],
  meloetta: ["Melo", "Etta"],
  musharna: ["Mu", "Sharna"],
  necrozma: ["Necroz", "Ma"],
  oinkologne: ["Oink", "Ologne"],
  orbeetle: ["Or", "Beetle"],
  "porygon-z": ["Pory", "Gon"],
  squawkabilly: ["Squawka", "Billy"],
  squirtle: ["Squirtle"],
  thwackey: ["Thwack", "Ey"],
  treecko: ["Tree", "Ko"],
  voltorb: ["Volt", "Orb"],
};

const ONSET_DIGRAPHS = new Set([
  "ch", "sh", "th", "ph", "wh", "tw", "tr", "br", "cr", "dr", "fr", "gr", "pr",
  "bl", "cl", "fl", "gl", "pl", "sl", "sp", "st", "sk", "sm", "sn", "sw", "qu",
  "sc", "wr",
]);

function _splitWordSyllables(word) {
  const vowels = [...word.matchAll(/[aeiouy]+/gi)].map(m => [m.index, m.index + m[0].length]);
  // Drop trailing silent "e" (keeps "-tle", "-dle", etc. attached)
  if (vowels.length >= 2 && vowels.at(-1)[1] === word.length && /^e$/i.test(word.slice(...vowels.at(-1)))) {
    vowels.pop();
  }
  if (word.length <= 3 || vowels.length <= 1) return [word];

  const splits = [0];
  for (let i = 0; i < vowels.length - 1; i++) {
    const cStart = vowels[i][1];
    const cEnd = vowels[i + 1][0];
    const cluster = word.slice(cStart, cEnd).toLowerCase();
    if (cluster.length <= 1) splits.push(cStart);
    else if (cluster.length === 2) splits.push(ONSET_DIGRAPHS.has(cluster) ? cStart : cStart + 1);
    else splits.push(ONSET_DIGRAPHS.has(cluster.slice(-2)) ? cEnd - 2 : cEnd - 1);
  }
  splits.push(word.length);

  const parts = splits.slice(0, -1).map((s, i) => word.slice(s, splits[i + 1])).filter(Boolean);

  // Merge tiny chunks (<= 2 chars) into the shorter neighbor so e.g.
  // "Pi" + "ka" -> "Pika", "Bul" + "ba" + "saur" -> "Bulba" + "saur"
  const merged = [];
  for (let i = 0; i < parts.length; i++) {
    const cur = parts[i];
    if (cur.length <= 2) {
      const prev = merged.length > 0 ? merged.at(-1) : null;
      const next = i + 1 < parts.length ? parts[i + 1] : null;
      if (next && next.length <= 2) {
        merged.push(cur + parts[++i]);
      } else if (prev && (!next || prev.length <= next.length)) {
        merged[merged.length - 1] += cur;
      } else if (next) {
        parts[i + 1] = cur + next;
      } else {
        merged.push(cur);
      }
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

export function splitPokemonSyllables(name) {
  if (!name || typeof name !== "string") return [];
  const cleaned = name
    .replace(/^(Alolan|Galarian|Hisuian|Paldean|Mega X|Mega Y|Mega)\s+/i, "")
    .trim();
  if (!cleaned) return [];

  const exception = POKEMON_DIALOGUE_EXCEPTIONS[cleaned.toLowerCase()];
  if (exception) return exception;

  const parts = cleaned
    .split(/[\s-]+/)
    .filter(w => w && !w.endsWith("."))
    .flatMap(_splitWordSyllables)
    .filter(p => /[a-z0-9]/i.test(p));

  return parts.map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
}
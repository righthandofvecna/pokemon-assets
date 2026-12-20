import { Migration } from './migration-base.mjs';
import { DGANAME } from '../utils.mjs';

const TRAINER_RE = /game\.modules\.get\("pokemon-assets"\)\?\.api\?\.scripts\?\.TrainerEyesMeet\?\.\(await fromUuid\("(?<tokenUuid>[^"]+)"\), \.\.\.arguments\);/i;

export class Migration_1_0_11 extends Migration {

  static MIGRATION_VERSION = "1.0.11";

  static checkPrereqs() {
    if (!game.modules.get(DGANAME)?.active) {
      return false;
    }
    if (!CONFIG.RegionBehavior?.dataModels?.[`${DGANAME}.ambush`]) {
      return false;
    }
    return true;
  }

  static async updateRegionBehavior(regionBehavior, regionBehaviorData) {
    if (regionBehaviorData.type !== "executeScript") return null;
    const match = TRAINER_RE.exec(regionBehaviorData.system?.source ?? "");
    if (!match?.groups?.tokenUuid) return null;

    await regionBehavior.update({
      "type": `${DGANAME}.ambush`,
      "==system": {
        tokenUuid: match.groups.tokenUuid,
      }
    });
    return null;
  }
}

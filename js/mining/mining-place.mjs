/**
 * Tile placement dialog and interaction handler for Mining Spot tiles.
 */

import { MODULENAME, DGANAME } from "../utils.mjs";
import { MiningApp } from "./mining-app.mjs";

export const MINING_SPARKLE_WEBM = `modules/${MODULENAME}/img/animations/mining_sparkle.webm`;

/**
 * Look up the system-defined mining RollTable, if any.
 * Systems can override `api.logic.miningDefaults.rollTableUuid` in js/system-specific/.
 * @returns {Promise<RollTable|null>}
 */
async function getSystemMiningTable() {
  const tableUuid = game.modules.get(MODULENAME)?.api?.logic?.miningDefaults?.rollTableUuid;
  if (!tableUuid) return null;
  const table = await fromUuid(tableUuid).catch(() => null);
  return table?.documentName === "RollTable" ? table : null;
}

/**
 * Roll `count` random items from a RollTable.
 * Returns an array of resolved Item documents.
 * @param {RollTable} table
 * @param {number} count
 * @returns {Promise<Item[]>}
 */
async function rollItemsFromTable(table, count) {
  if (!table || count <= 0) return [];
  const getUuid = game.modules.get(MODULENAME)?.api?.scripts?.GetUuidFromTableResult;
  const items = [];
  for (let i = 0; i < count; i++) {
    try {
      const draw = await table.draw({ displayChat: false, rollMode: CONST.DICE_ROLL_MODES.SELF });
      const result = draw?.results?.[0];
      if (!result) continue;
      const uuid = result.documentUuid ?? getUuid?.(result);
      if (!uuid) continue;
      const doc = await fromUuid(uuid).catch(() => null);
      if (doc?.documentName === "Item") items.push(doc);
    } catch (err) {
      console.error(`[${MODULENAME}] | Mining: Failed to draw from RollTable ${table.uuid}`, err);
    }
  }
  return items;
}

class MiningSpotDialog extends foundry.applications.api.DialogV2 {
  /** @type {RollTable|null} */
  miningTable = null;

  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element;
    const rerollBtn = root.querySelector(".mining-reroll-btn");
    const countInput = root.querySelector('input[name="itemCount"]');

    const populateFromTable = async () => {
      if (!this.miningTable) return;
      const dropZone = root.querySelector("item-drop-zone");
      if (!dropZone) return;

      const count = Math.max(0, Math.min(12, parseInt(countInput?.value, 10) || 0));
      dropZone.clear?.();
      if (count <= 0) return;

      const items = await rollItemsFromTable(this.miningTable, count);
      for (const item of items) {
        await dropZone.addItem?.(item);
      }
    };

    rerollBtn?.addEventListener("click", () => {
      populateFromTable().catch((err) => console.error(`[${MODULENAME}] | Mining: Reroll failed`, err));
    });

    if (this.miningTable && !this._miningPopulated) {
      this._miningPopulated = true;
      populateFromTable().catch((err) => console.error(`[${MODULENAME}] | Mining: Initial roll failed`, err));
    }
  }
}

/**
 * Open the Mining Spot configuration dialog and place the sparkle tile at (x, y).
 * Registered as a DGA tile tool callback.
 * @param {number} x
 * @param {number} y
 */
export async function placeTileMiningSpot(x, y) {
  try {
    const persistedAll = game.settings.get(DGANAME, "persistedToolSettings") ?? {};
    const saved = persistedAll.placeTileMining ?? {};
    const miningTable = await getSystemMiningTable();

    const defaultItemCount = Number.isFinite(saved.itemCount) ? saved.itemCount : 3;
    const defaultIronCount = Number.isFinite(saved.ironCount) ? saved.ironCount : 3;
    const defaultStressMax = Number.isFinite(saved.stressMax) ? saved.stressMax : 50;
    const defaultSolid = saved.solid ?? true;

    const rollControlsHtml = miningTable ? `
      <div class="form-group">
        <label>${game.i18n.localize("POKEMON-ASSETS.Mining.Place.ItemCount")}</label>
        <div class="form-fields">
          <input type="number" name="itemCount" value="${defaultItemCount}" min="1" max="12" step="1" />
          <button type="button" class="mining-reroll-btn" title="${game.i18n.localize("POKEMON-ASSETS.Mining.Place.Reroll")}">
            <i class="fa-solid fa-dice"></i> ${game.i18n.localize("POKEMON-ASSETS.Mining.Place.Reroll")}
          </button>
        </div>
      </div>` : "";

    const content = document.createElement("div");
    content.innerHTML = `<div class="mining-place-dialog">
      ${rollControlsHtml}
      <div class="form-group">
        <label>${game.i18n.localize("POKEMON-ASSETS.Mining.Place.IronCount")}</label>
        <div class="form-fields">
          <input type="number" name="ironCount" value="${defaultIronCount}" min="0" max="10" step="1" />
        </div>
      </div>
      <div class="form-group">
        <label>${game.i18n.localize("POKEMON-ASSETS.Mining.Place.StressMax")}</label>
        <div class="form-fields">
          <input type="number" name="stressMax" value="${defaultStressMax}" min="10" max="200" step="5" />
        </div>
      </div>
      <div class="form-group">
        <label>${game.i18n.localize("POKEMON-ASSETS.Mining.Place.Solid")}</label>
        <div class="form-fields">
          <input type="checkbox" name="solid" ${defaultSolid ? "checked" : ""} />
        </div>
      </div>
      <div class="form-group-stacked">
        <label>${game.i18n.localize("POKEMON-ASSETS.Mining.Place.Items")}</label>
        <item-drop-zone allowed="Item"></item-drop-zone>
      </div>
    </div>`;

    class BoundMiningSpotDialog extends MiningSpotDialog {
      miningTable = miningTable;
    }

    const result = await BoundMiningSpotDialog.wait({
      window: { title: game.i18n.localize("POKEMON-ASSETS.Mining.Place.Title") },
      content,
      rejectClose: false,
      buttons: [
        {
          action: "ok",
          label: game.i18n.localize("POKEMON-ASSETS.Mining.Place.Confirm"),
          default: true,
          callback: (_event, button, dialog) => {
            const form = button.form.elements;
            const dropZone = dialog.element.querySelector("item-drop-zone");
            return {
              itemCount: form.itemCount ? Math.max(1, parseInt(form.itemCount.value, 10) || 3) : defaultItemCount,
              ironCount: Math.max(0, parseInt(form.ironCount?.value, 10) || 0),
              stressMax: Math.max(10, parseInt(form.stressMax?.value, 10) || 50),
              solid: !!form.solid?.checked,
              items: dropZone?.items ?? [],
            };
          },
        },
        {
          action: "cancel",
          label: game.i18n.localize("Cancel"),
          callback: () => null,
        },
      ],
    });

    if (!result) return;

    await canvas.scene.createEmbeddedDocuments("Tile", [{
      [`flags.${DGANAME}.solid`]: result.solid,
      [`flags.${MODULENAME}.miningSpot`]: {
        items: result.items,
        ironCount: result.ironCount,
        stressMax: result.stressMax,
      },
      width: canvas.grid.sizeX,
      height: canvas.grid.sizeY,
      texture: {
        src: MINING_SPARKLE_WEBM,
      },
      x,
      y,
    }]);

    await game.settings.set(DGANAME, "persistedToolSettings", {
      ...foundry.utils.deepClone(persistedAll),
      placeTileMining: {
        itemCount: result.itemCount,
        ironCount: result.ironCount,
        stressMax: result.stressMax,
        solid: result.solid,
      },
    });
  } catch (err) {
    console.error(`[${MODULENAME}] | Mining: Failed to place Mining Spot tile`, err);
    ui.notifications.error(`Failed to open Mining Spot dialog: ${err.message}`);
  }
}

/**
 * Tile interaction handler registered with DGA.api.tileInteractions.
 * Opens the mining minigame when a player interacts with a Mining Spot tile.
 * @param {TileDocument} tile
 * @param {TokenDocument} token
 * @returns {Promise<boolean>}
 */
export async function interactMiningSpot(tile, token) {
  const config = foundry.utils.getProperty(tile?.flags ?? {}, `${MODULENAME}.miningSpot`);
  if (!config) return false;

  const { Interact } = game.modules.get(DGANAME)?.api?.scripts ?? {};
  Interact?.();

  await MiningApp.start({
    actor: token?.actor ?? game.user.character ?? null,
    token: token?.object ?? token ?? null,
    tileUuid: tile.uuid,
    items: config.items ?? [],
    ironCount: config.ironCount ?? 3,
    stressMax: config.stressMax ?? 50,
  });

  return true;
}

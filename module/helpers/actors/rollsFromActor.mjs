import { reenablePreTriggerEvents, runEventsFor } from "./events.mjs";
import { DC20ChatMessage } from "../../sidebar/chat/chat-message.mjs";
import { runPostRollEffectActions } from "../effects.mjs";
import DC20RpgActiveEffect from "../../documents/activeEffect.mjs";

//=======================================
//              FINISH ROLL             =
//=======================================
export function finishSheetRoll(roll, actor, rollMenu, sheetRollData) {
  const checkKey = sheetRollData.checkKey;
  if (checkKey) {
    const shouldApplyMcp = actor.inCombat && !rollMenu.ignoreMCP && !["save", "flat"].includes(sheetRollData.type)
    if (shouldApplyMcp) actor.mcp.apply(checkKey);
    _respectNat1Rules(roll, actor, sheetRollData.type, null, rollMenu);
  }
  _applySelfOnRollffects(null, sheetRollData.enhancements, actor, false);
  _runCritAndCritFailEvents(roll, actor, rollMenu)
  rollMenu.clear();
  sheetRollData.clearEnhancements();
  runPostRollEffectActions();
  reenablePreTriggerEvents();
}

export function finishRoll(actor, item, rollMenu, coreRoll) {
  const checkKey = item.checkKey;
  if (checkKey) {
    if (actor.inCombat && !rollMenu.ignoreMCP) actor.mcp.apply(checkKey);
    _respectNat1Rules(coreRoll, actor, checkKey, item, rollMenu);
  }
  const shouldSustain = actor.shouldSustain(item);
  if (shouldSustain) {
    actor.addSustain(item);
  }
  _applySelfOnRollffects(item, item.enhancements.active, actor, shouldSustain);
  _runCritAndCritFailEvents(coreRoll, actor, rollMenu);
  rollMenu.clear();
  resetEnhancements(item, actor);
  _toggleItem(item);
  runPostRollEffectActions();
  reenablePreTriggerEvents();
  _clearUsedWeapon(item);
  delete item.damageOverride;
}

export function resetEnhancements(item, actor) {
  if (!item.allEnhancements) return;
  
  item.allEnhancements.forEach((enh, key) => { 
    if (enh.number !== 0 || enh.defaultState) {
      const enhOwningItem = actor.items.get(enh.sourceItemId);
      if (enhOwningItem) enh.clear();
    }
  });
}

function _runCritAndCritFailEvents(coreRoll, actor, rollMenu) {
  if (!coreRoll) return;
  if (coreRoll.fail && actor.inCombat && !rollMenu.autoFail) {
    runEventsFor("critFail", actor);
  }
  if (coreRoll.crit && actor.inCombat && !rollMenu.autoCrit) {
    runEventsFor("crit", actor);
  }
}

async function _applySelfOnRollffects(item, enhancements, actor, shouldSustain) {
  // Collect from Item
  let effects = [];
  if (item) effects = item.effects.filter(effect => effect.system.applyToSelf).map(effect => effect.toObject(false));
  
  // Collect from Enhancements
  for (const enh of enhancements.values()) {
    if (!enh.active) continue;
    if (enh.modifications.addsEffect && enh.modifications.addsEffect.system.applyToSelf) {
      DC20RpgActiveEffect.injectEnhancementDataToEffect(enh.modifications.addsEffect, enh);
      effects.push(enh.modifications.addsEffect);
    }
  }

  // Apply effects to actor
  for (const effectData of effects) {
    DC20RpgActiveEffect.enhanceEffectData(effectData, {actor: actor});
    if (shouldSustain && item) {
      const created = await DC20RpgActiveEffect.gmCreate(effectData, {parent: actor});
      if (created && created[0]) await actor.addEffectToSustain(item.id, created[0].uuid)
    }
    else {
      DC20RpgActiveEffect.gmCreate(effectData, {parent: actor, ignoreResponse: true});
    }
  }
}

function _respectNat1Rules(coreRoll, actor, rollType, item, rollMenu) {
  if (coreRoll.fail && actor.inCombat) {
    if (["attackCheck", "spellCheck", "att", "mar", "spe"].includes(rollType) && !rollMenu.autoFail) {
      DC20ChatMessage.descriptionMessage({
        rollTitle: "Critical Fail - exposed",
        image: actor.img,
        description: "You become Exposed (Attack Checks made against it has ADV) against the next Attack made against you before the start of your next turn.",
      }, actor);
      actor.toggleStatusEffect("exposed", { active: true, extras: {untilFirstTimeTriggered: true, untilTargetNextTurnStart: true} });
    }
  }

  if (coreRoll.fail && ["spellCheck", "spe"].includes(rollType)) {
    if (item && !item.system.rollMenu.free) {
      delete item.useCostHistory.resources.ap;
      item.use.revertUseCost();
    }
  }
}

function _toggleItem(item) {
  if (item.system.toggle?.toggleable && item.system.toggle.toggleOnRoll) {
    item.toggle({forceOn: true});
  }
}

function _clearUsedWeapon(item) {
  if (item.system?.usesWeapon?.weaponId) {
    item.update({["system.usesWeapon.weaponId"]: ""});
  }
}
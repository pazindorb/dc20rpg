import { enrichRollMenuObject } from "../../dataModel/fields/rollMenu.mjs";
import { SimplePopup } from "../../dialogs/simple-popup.mjs";
import { SpellStore } from "../../dialogs/spell-store.mjs";
import { runTemporaryItemMacro, runTemporaryMacro } from "../../helpers/macros.mjs";
import { chargeDisplayData, extractResourceCost, getResourceDisplayData } from "../../helpers/resources.mjs";
import { evaluateFormula } from "../../helpers/rolls.mjs";
import { generateKey, getValueFromPath, shouldCopyEnhancement, useCostFormat } from "../../helpers/utils.mjs";
import { itemDetailsToHtml } from "../../sheets/item-sheet/item-sheet-details.mjs";
import DC20RpgActiveEffect from "../activeEffect.mjs";
import { DC20RpgItem } from "../item.mjs";
import { AgainstStatus, TargetModifier, Enhancement, Formula, ItemMacro, RollRequest } from "./item-creators.mjs";

export function enrichWithHelpers(item) {
  enrichRollMenuObject(item);
  _enrichEnhancementObject(item);

  if (item.system.usable) {
    item.use = {};
    _enrichUseCostObject(item);
  }
  if (item.system.properties) {
    _enrichPropertiesObject(item);
  }
  if (item.system.usesWeapon?.weaponAttack) {
    _enrichUseWeaponObject(item);
  }
  if (item.system.infusions) {
    _enrichItemInfusions(item);
  }
  if (item.system.target) {
    _enrichAreaObject(item);
  }
  if (item.system.duration) {
    _enrichDurationObject(item);
  }
  if (item.system.spellstore) {
    _enrichSpellstoreObject(item);
  }

  item.collectRootedEffects = () => collectRootedEffects(item);
  item.toChatMessageData = () => convertToChatMessageData(item);
}

//==================================//==================================
//                               USE COST                              =
//==================================//==================================
export function _enrichUseCostObject(item) {
  item.use.hasCharges = !!item.system.costs.charges.max;
  item.use.canRemoveCharge = (amount, options={}) => _canRemoveCharge(amount, item, options);
  item.use.removeCharge = async (amount, delayDeletion=false) => await _removeCharge(amount, delayDeletion, item);
  item.use.useCharges = async () => await _useCharges(item);
  item.use.addCharge = async (amount) => await _addCharge(amount, item);
  item.use.regainCharges = async (half=false) => await _regainCharges(half, item);

  if (item.type === "consumable") {
    item.use.canConsumeQuantity = (amount=1, options={}) => _canConsumeQuantity(amount, item, options);
    item.use.consumeQuantity = async (amount=1, delayDeletion=false) => await _consumeQuantity(amount, delayDeletion, item);
    item.use.gainQuantity = async (amount=1) => await _gainQuantity(amount, item);
  }

  item.use.collectUseCost = (clean) => _collectUseCost(item, clean);
  item.use.respectUseCost = async (useCost=_collectUseCost(item)) => await _respectUseCost(useCost, item);
  item.use.revertUseCost = async () => await _revertUseCost(item);
  item.use.useCostDisplayData = (clean) => _useCostDisplayData(item, clean);
  item.use.canSubtractCost = (useCost=_collectUseCost(item)) => _canSubtractCost(useCost, item, true);
  item.use.enhancementCostDisplayData = (enhKey) => _enhancementCostDisplayData(item, enhKey); // TODO: Move to enhancement?
}

//==================================
//             CHARGES             =
//==================================
function _canRemoveCharge(amount, item, options={}) {
  if (!amount) return true;
  amount = parseInt(amount);

  const charges = item.system.costs.charges;
  if (charges.current - amount < 0) {
    if (!options.silent) ui.notifications.error(`Cannot subract charges (${amount}) from '${item.name}'.`);
    return false;
  }
  return true;
}

async function _removeCharge(amount, delayDeletion, item) {
  if (!amount) return;
  amount = parseInt(amount);

  const charges = item.system.costs.charges;
  const newAmount = charges.current - amount;
  if (newAmount <= 0 && charges.deleteOnZero) {
    if (delayDeletion) item.deleteAfter = true; // Item will be removed after the operation
    else await item.delete();
    return;
  }
  await item.update({["system.costs.charges.current"] : Math.max(newAmount, 0)});
}

async function _addCharge(amount, item) {
  if (!amount) return;
  amount = parseInt(amount);

  const charges = item.system.costs.charges;
  const newValue =  Math.min(charges.current + amount, charges.max);
  await item.update({["system.costs.charges.current"] : newValue});
}

async function _useCharges(item) {
  const amount = item.system.costs.charges.subtract;
  if (_canRemoveCharge(amount, item)) {
    await _removeCharge(amount, item);
  }
}

async function _regainCharges(half, item) {
  const charges = item.system.costs.charges;
  let newValue = charges.max;

  const rollData = await item.getRollData();
  if (charges.rechargeDice) {
    const roll = await evaluateFormula(charges.rechargeDice, rollData);
    const result = roll.total;

    const rechargeOutput = result >= charges.requiredTotalMinimum 
                                ? game.i18n.localize("dc20rpg.rest.rechargedDescription") 
                                : game.i18n.localize("dc20rpg.rest.notRechargedDescription")
    ui.notifications.info(`${item.actor.name} ${rechargeOutput} ${item.name}`);
    if (result < charges.requiredTotalMinimum) return;
  }
  if (charges.overriden) {
    const roll = await evaluateFormula(charges.rechargeFormula, rollData);
    newValue = roll.total;
  }

  if (half) newValue = Math.ceil(newValue/2);
  await item.update({["system.costs.charges.current"]: Math.min(charges.current + newValue, charges.max)});
}

//==================================
//            QUANTITY             =
//==================================
function _canConsumeQuantity(amount, item, options={}) {
  if (!item.system.consume) return true;
  if (!amount) return true;
  amount = parseInt(amount);

  const newAmount = item.system.quantity - amount;
  if (newAmount < 0) {
    if (!options.silent) ui.notifications.error(`Cannot consume quantity (${amount}) from '${item.name}'.`);
    return false;
  }
  return true;
}

async function _consumeQuantity(amount, delayDeletion, item) {
  if (!item.system.consume) return;
  amount = parseInt(amount);

  const newAmount = item.system.quantity - amount;
  if (newAmount <= 0 && item.system.deleteOnZero) {
    if (delayDeletion) item.deleteAfter = true; // Item will be removed after the operation
    else await item.delete();
  }
  else {
    await item.update({["system.quantity"]: newAmount});
  }
}

async function _gainQuantity(amount, item) {
  if (!amount) return;
  amount = parseInt(amount);
  await item.update({["system.quantity"] : item.system.quantity + amount});
}

//==================================
//      COLLECT ITEM USE COST      =
//==================================
function _collectUseCost(item, clean=false) {
  // Held Action might override cost - in that case we return that override
  if (item.flags?.dc20rpg?.heldActionCost) return item.flags?.dc20rpg?.heldActionCost;

  const cost = {
    resources: {},
    charges: {},
    quantity: {},
  };
  const actor = item.actor;

  // Collect cost from Item Use itself
  for (let [key, value] of Object.entries(item.system.costs.resources)) {
    _addToResources(cost, key, value, actor);
  }
  if (item.use.hasCharges) _collectCharges(cost, item.id, item.system.costs.charges.subtract);
  if (clean) return cost;

  // Collect quantity
  _collectQuantity(cost, item);

  // Collect cost from Roll Menu
  _addToResources(cost, "ap", item.system.rollMenu.apCost, actor);

  // Collect cost from Enhancements
  for (const enhancement of item.activeEnhancements.values()) {
    // Collect resources
    for (let [key, value] of Object.entries(enhancement.resources)) {
      _addToResources(cost, key, value, actor, enhancement.number, enhancement.altCost);
    }
    // Collect charges
    if (enhancement.charges?.subtract) {
      if (enhancement.charges.fromOriginal) {
        if (!enhancement.sourceActorId) _collectCharges(cost, enhancement.sourceItemId, enhancement.charges.subtract * enhancement.number);
      }
      else {
        _collectCharges(cost, item.id, enhancement.charges.subtract * enhancement.number);
      }
    }
  }

  return cost;
}

function _addToResources(cost, key, value, actor, multiplier=1, altCost=0) {
  if (key === "custom") {
    for (const [customKey, customRes] of Object.entries(value)) {
      _addToResources(cost, customKey, customRes.value, actor, multiplier, altCost);
    }
    return;
  }

  // Skip if actor doesn't have that resource at all
  if (actor && !actor.resources.hasResource(key)) return;
  value = extractResourceCost(value, multiplier, altCost);
  if (value == null) return;
  
  if (cost.resources[key]) cost.resources[key] += value;
  else cost.resources[key] = value;
}

function _collectCharges(cost, itemId, value) {
  if (cost.charges[itemId]) {
    cost.charges[itemId] += value;
  }
  else {
    cost.charges[itemId] = value;
  }
}

function _collectQuantity(cost, item) {
  if (item.type === "consumable") {
    cost.quantity[item.id] = 1;
  }

  const actor = item.actor;
  if (!actor) return;
  const ammo = item.ammo?.active;
  if (ammo) {
    cost.quantity[ammo.id] = 1;
  }
}

//==================================
//      RESPECT ITEM USE COST      =
//==================================
function _canSubtractCost(cost, item, skipErrors=false) {
  const actor = item.actor;
  if (!actor) return false;

  if (skipErrors) ui.notifications.skipErrors = true;
  const result = _canSpendResources(cost, actor) && _canSubtractCharges(cost, item, actor) && _canConsumeQuantities(cost, item, actor);
  if (skipErrors) delete ui.notifications.skipErrors;
  return result;
}

async function _respectUseCost(cost, item) {
  const actor = item.actor;
  if (!actor) return false;
  // We want to make sure all fields are present even if empty
  cost = { resources: {}, charges: {}, quantity: {}, ...cost };

  const skip = await runTemporaryItemMacro(item, "preItemCost", actor, {costs: cost});
  if (skip) return true;

  if (item.reloadable && !item.reloadable.isLoaded()) return false;
  if (!_canSubtractCost(cost, item)) return false;

  item.useCostHistory = cost; // We need it if we want to revert it for some reason
  await _spendResources(cost, actor);
  await _subtractCharges(cost, item, actor);
  await _consumeQuantities(cost, item, actor);
  if (item.reloadable) await item.reloadable.unload();
  return true;
  // Improvement - spend all things at once not one by one
}

function _canSpendResources(cost, actor) {
  for (const [resourceKey, amount] of Object.entries(cost.resources)) {
    if (!actor.resources[resourceKey].canSpend(amount)) return false;
  }
  return true;
}

function _canSubtractCharges(cost, parentItem, actor) {
  for (const [itemId, amount] of Object.entries(cost.charges)) {
    const item = parentItem.id === itemId ? parentItem : actor.items.get(itemId);
    if (!item) {
      ui.notifications.error(`Item with id '${itemId}' cannot be found on '${actor.name}'`);
      return false;
    }
    if (!item.use.canRemoveCharge(amount)) {
      return false;
    }
  }
  return true;
}

function _canConsumeQuantities(cost, parentItem, actor) {
  for (const [itemId, amount] of Object.entries(cost.quantity)) {
    const item = parentItem.id === itemId ? parentItem : actor.items.get(itemId);
    if (!item) {
      ui.notifications.error(`Item with id '${itemId}' cannot be found on '${actor.name}'`);
      return false;
    }
    if (!item.use.canConsumeQuantity(amount)) {
      return false;
    }
  }
  return true;
}

async function _spendResources(cost, actor) {
  for (const [resourceKey, amount] of Object.entries(cost.resources)) {
    await actor.resources[resourceKey].spend(amount);
  }
}

async function _subtractCharges(cost, parentItem, actor) {
  for (const [itemId, amount] of Object.entries(cost.charges)) {
    const item = parentItem.id === itemId ? parentItem : actor.items.get(itemId);
    await item.use.removeCharge(amount, true);
  }
}

async function _consumeQuantities(cost, parentItem, actor) {
  for (const [itemId, amount] of Object.entries(cost.quantity)) {
    const item = parentItem.id === itemId ? parentItem : actor.items.get(itemId);
    await item.use.consumeQuantity(amount, true);
  }
}

//==================================
//       REVERT ITEM USE COST      =
//==================================
async function _revertUseCost(item) {
  const actor = item.actor;
  if (!actor) return;
  const cost = item.useCostHistory;
  if (!cost) {
    ui.notifications.warn(`Cannot revert use cost for '${actor.name}', use cost history not found.`);
    return;
  }

  await _regainResources(cost, actor);
  await _addCharges(cost, item, actor);
  await _gainQuantities(cost, item, actor);
  if (item.reloadable) await item.reloadable.reload(true);
  delete item.useCostHistory;
}

async function _regainResources(cost, actor) {
  for (const [resourceKey, amount] of Object.entries(cost.resources)) {
    await actor.resources[resourceKey].regain(amount);
  }
}

async function _addCharges(cost, parentItem, actor) {
  for (const [itemId, amount] of Object.entries(cost.charges)) {
    const item = parentItem.id === itemId ? parentItem : actor.items.get(itemId);
    await item.use.addCharge(amount);
  }
}

async function _gainQuantities(cost, parentItem, actor) {
  for (const [itemId, amount] of Object.entries(cost.quantity)) {
    const item = parentItem.id === itemId ? parentItem : actor.items.get(itemId);
    await item.use.gainQuantity(amount);
  }
}

//==================================
//      USE COST DISPLAY DATA      =
//==================================
function _useCostDisplayData(item, clean) {
  const actor = item.actor;
  const cost = _collectUseCost(item, clean);
  const displayData = {
    resources: {},
    charges: {},
    quantity: {}
  }

  for (const [resourceKey, amount] of Object.entries(cost.resources)) {
    displayData.resources[resourceKey] = getResourceDisplayData(resourceKey, amount, item, actor);
  }
  for (const [itemId, amount] of Object.entries(cost.charges)) {
    if (itemId === item.id) {
      displayData.charges[itemId] = chargeDisplayData(true, amount, item.name);
    }
    else if (actor) {
      const itm = actor.items.get(itemId);
      displayData.charges[itemId] = chargeDisplayData(false, amount, itm.name);
    }
  }
  return displayData;
}

//==================================
//  ENHANCEMENT COST DISPLAY DATA  =
//==================================
function _enhancementCostDisplayData(item, enhKey) {
  const actor = item.actor;
  const cost = _collectEnhancementCost(item, enhKey);
  const displayData = {
    resources: {},
    charges: {},
    quantity: {}
  }

  for (const [resourceKey, amount] of Object.entries(cost.resources)) {
    displayData.resources[resourceKey] = getResourceDisplayData(resourceKey, amount, item, actor);
  }
  for (const [itemId, amount] of Object.entries(cost.charges)) {
    if (itemId === item.id) {
      displayData.charges[itemId] = chargeDisplayData(true, amount, item.name);
    }
    else if (actor) {
      const itm = actor.items.get(itemId);
      displayData.charges[itemId] = chargeDisplayData(false, amount, itm.name);
    }
  }
  return displayData;
}

function _collectEnhancementCost(item, enhKey) {
  const cost = {
    resources: {},
    charges: {},
    quantity: {},
  };
  const actor = item.actor;
  const enhancement = item.allEnhancements.get(enhKey);
  if (!enhancement) {
    ui.notifications.error(`Enhancement with key '${enhKey}' not found on '${item.name}' item.`);
    return cost;
  }

  for (let [key, value] of Object.entries(enhancement.resources)) {
    _addToResources(cost, key, value, actor, 1, enhancement.altCost);
  }
  if (enhancement.charges?.subtract) {
    if (enhancement.charges.fromOriginal) {
      if (!enhancement.sourceActorId) _collectCharges(cost, enhancement.sourceItemId, enhancement.charges.subtract);
    }
    else {
      _collectCharges(cost, item.id, enhancement.charges.subtract);
    }
  }
  return cost;
}

//==================================//==================================
//                              PROPERTIES                             =
//==================================//==================================
function _enrichPropertiesObject(item) {
  item.properties = foundry.utils.deepClone(item.system.properties);
  Object.entries(item.system.customProperties).forEach(([key, original]) => {
    const property = foundry.utils.deepClone(original);
    property.custom = true;
    property.remove = async () => await _removeCustomProperty(item, key);
    item.properties[key] = property;
  })

  Object.entries(item.properties).forEach(([key, property]) => {
    let correctSubtype = true;
    if (property.subtype && ["weapon", "equipment"].includes(item.type)) {
      const subtype = item.system.weaponType || item.system.equipmentType;
      correctSubtype = property.subtype.includes(subtype);
    }
    const correctType = property?.type?.includes(item.type);
    property.display = property.forceDisplay || (correctType && correctSubtype);
    
    property.toggle = async () => property.custom 
                    ? await item.update({[`system.customProperties.${key}.active`]: !property.active})
                    : await item.update({[`system.properties.${key}.active`]: !property.active});

    property.updatePath = property.custom ? `system.customProperties.${key}` : `system.properties.${key}`;
  });
  item.addCustomProperty = async (data, key) => await _addCustomProperty(item, data, key);

  _enhanceReload(item);
  _enhanceMultiFaceted(item);
  _enhanceAmmo(item);
  _enhanceWeaponStyle(item);
  _enrichDeftProperty(item);
}

//==================================
//        CUSTOM PROPERTIES        =
//==================================
async function _addCustomProperty(item, data, key) {
  data.active = false;
  data.type = [item.type];

  let subtype = null;
  if (item.type === "weapon") subtype = ["melee", "ranged"];
  if (item.type === "equipment") subtype = ["light", "heavy", "shield"];
  if (subtype) data.subtype = subtype;
  
  await item.update({[`system.customProperties.${key}`]: data});
}

async function _removeCustomProperty(item, key) {
  await item.update({[`system.customProperties.${key}`]: new foundry.data.operators.ForcedDeletion()});
}

//==================================
//              RELOAD             =
//==================================
function _enhanceReload(item) {
  const reloadProperty = item.system?.properties?.reload;
  if (!reloadProperty || !reloadProperty.active) return;

  item.reloadable = {
    isLoaded: (skipError) => _isLoaded(item, skipError),
    reload: (free) => _reloadItem(item, free),
    unload: () => _unloadItem(item)
  }
}

function _isLoaded(item, skipError=false) {
  if (item.system.properties.reload.loaded) return true;
  if (!skipError) ui.notifications.error(`${item.name} is not loaded.`);
  return false;
}

async function _reloadItem(item, free) {
  const actor = item.actor;
  if (!free && actor) {
    const result = await SimplePopup.open("confirm", {header: "Reload your weapon", message: "You can reload your weapon by spending 1 AP or 1 SP.", confirmLabel: "Spend 1 SP", denyLabel: "Spend 1 AP"})
    if (result == null) return;
    if (result === true) {
      if (!actor.resources.stamina.checkAndSpend(1)) return;
    }
    if (result === false) {
      if (!actor.resources.ap.checkAndSpend(1)) return;
    }
  }
  await item.update({[`system.properties.reload.loaded`]: true});
}

async function _unloadItem(item) {
  await item.update({[`system.properties.reload.loaded`]: false});
}

//==================================
//          MULTI FACETED          =
//==================================
function _enhanceMultiFaceted(item) {
  const property = item.system?.properties?.multiFaceted;
  if (!property || !property.active) return;

  if (!property.labelKey) property.labelKey = property.weaponStyle[property.selected];
  item.multiFaceted = {
    swap: () => _swapMultiFaceted(item),
    hasDifferentDamageTypes: _hasDifferentDamageTypes(item)
  }
}

async function _swapMultiFaceted(item) {
  const multiFaceted = item.system.properties?.multiFaceted;
  const damageFormula = item.system.formulas.weaponDamage;
  if (!damageFormula) {
    ui.notifications.error("Original damage formula cannot be found. You have to recreate this item to fix that problem");
    return;
  }

  const hasThird = multiFaceted.value >= 2;
  const isFirst = multiFaceted.selected === "first";
  const isSecond = multiFaceted.selected === "second";

  if (isFirst)                    multiFaceted.selected = "second";
  else if (isSecond && hasThird)  multiFaceted.selected = "third";
  else                            multiFaceted.selected = "first";
  const selected = multiFaceted.selected;

  multiFaceted.labelKey = multiFaceted.weaponStyle[selected];
  const weaponStyle = multiFaceted.weaponStyle[selected];
  damageFormula.type = multiFaceted.damageType[selected];

  const updateData = {
    system: {
      weaponStyle: weaponStyle,
      properties: {
        multiFaceted: multiFaceted
      },
      formulas: {
        weaponDamage: damageFormula
      }
    }
  }
  await item.update(updateData);
}

function _hasDifferentDamageTypes(item) {
  const multiFaceted = item.system.properties.multiFaceted;
  const first = multiFaceted.damageType.first;
  const second = multiFaceted.damageType.second;
  const third = multiFaceted.damageType.third;
  
  if (first && second && first !== second) return true;
  if (first && third && first !== third) return true;
  return false;
}

//==================================
//               AMMO              =
//==================================
function _enhanceAmmo(item) {
  const property = item.system?.properties?.ammo;
  if (!property || !property.active) return;

  item.ammo = {
    change: async (ammoId) => await _changeAmmo(ammoId, item),
    options: () => _getAmmoOptions(item),
    active: _getActiveAmmo(item)
  }
}

async function _changeAmmo(ammoId, item) {
  await item.update({["system.properties.ammo.ammoId"]: ammoId});
}

function _getAmmoOptions(weapon) {
  const actor = weapon.actor;
  if (!actor) return {};
  
  const ammo = {};
  actor.items.filter(item => item.system.consumableType === "ammunition")
            .forEach(item => ammo[item.id] = item.name);
  return ammo;
}

function _getActiveAmmo(item) {
  const actor = item.actor;
  if (!actor) return null;

  const property = item.system.properties?.ammo;
  const ammoId = property?.active ? property.ammoId : null;
  return actor.items.get(ammoId);
}

//==================================
//               DEFT              =
//==================================
function _enrichDeftProperty(item) {
  if (!item.system.properties?.deft?.active) return;

  const macro = new ItemMacro();
  macro.name = "Deft Property";
  macro.trigger = "onDRMCheck";
  macro.command = `
if (!actor.statuses.has("prone")) return;
if (!item.isAttack) return;

const rollMenu = item.system.rollMenu;
const attack = item.system.attack;
const rangeType = rollMenu.rangeType || attack.rangeType;

if (rangeType === "ranged") results.push({type: "adv", value: 1, label: "Deft Property (Counter Prone status)", targetHash: actor.targetHash});
  `;
  item.system.macros["deft"] = macro;
}

//==================================
//           WEAPON STYLE          =
//==================================
function _enhanceWeaponStyle(item) {
  if (item.type !== "weapon") return;
  
  const weaponStyle = [item.system.weaponStyle];
  const multiFaceted = item.system.properties.multiFaceted;
  if (multiFaceted.active) {
    weaponStyle.push(multiFaceted.weaponStyle.first);
    weaponStyle.push(multiFaceted.weaponStyle.second);
    weaponStyle.push(multiFaceted.weaponStyle.third);
  }
  item.weaponStyle = weaponStyle;
}
 
//==================================//==================================
//                             ENHANCEMENTS                            =
//==================================//==================================
function _enrichEnhancementObject(item) {
  const entries = item.system.enhancements ? Object.entries(item.system.enhancements) : [];
  const enhancements = {};
  enhancements.maintained = new Map();
  for (const [key, enhancement] of entries) {
    enhancement.key = key;
    enhancement.sourceItemId = item.id;
    enhancement.sourceName = item.name;
    enhancement.sourceImg = item.img;
    enhancement.active = enhancement.number > 0
    enhancement.drmCheck = _shouldRunDRMCheck(enhancement);

    enhancement.toggleUp = async () => await _enhancementToggle(enhancement, true, item);
    enhancement.toggleDown = async () => await _enhancementToggle(enhancement, false, item);
    enhancement.clear = async () => {
      const defaultState = enhancement.defaultState || 0;
      await item.update({
        [`system.enhancements.${key}.number`]: defaultState,
        [`system.enhancements.${key}.altCost`]: 0
      })
    };
    enhancement.delete = async () => await item.update({[`system.enhancements.${key}`]: new foundry.data.operators.ForcedDeletion()});

    enhancements.maintained.set(key, enhancement);
  }

  Object.defineProperty(enhancements, "all", {get: () => _allEnhancements(item)});
  Object.defineProperty(enhancements, "active", {get: () => _activeEnhancements(item)});
  enhancements.add = async (enhancementData, enhancementKey) => await Enhancement.create(enhancementData, {parent: item, key: enhancementKey});

  item.enhancements = enhancements;
}

async function _enhancementToggle(enhancement, up, item) {
  if (up) await item.update({[`system.enhancements.${enhancement.key}.number`]: Math.min(enhancement.number + 1, 9)});
  else await item.update({[`system.enhancements.${enhancement.key}.number`]: Math.max(enhancement.number - 1, 0)});
}

function _allEnhancements(item, collected=new Set(), iteration=0) {
  let enhancements = foundry.utils.deepClone(item.enhancements.maintained);
  const parent = item.actor;
  const isHeldAction = item.flags?.dc20rpg?.isHeldAction;
  if (!parent || isHeldAction) return enhancements;

  // We need to deal with case where items call each other in a infinite loop. 
  // If enhancements from the item were collected already then we don't want to collect from it again as it might lead to infinite loop
  if (collected.has(item.id)) return enhancements;
  // Failsafe mechanism: We expect 5th level of recurrency to be deep enough to collect all the coppied enhancements
  if (iteration > 5) return enhancements;

  //========== FROM USED WEAPON ==========//
  const usesWeapon = item.system.usesWeapon;
  if (usesWeapon?.weaponAttack) {
    const weapon = parent.items.get(usesWeapon.weaponId);
    if (weapon) {
      enhancements = new Map([...enhancements, ..._allEnhancements(weapon, collected, iteration + 1)]);
    }
  }

  //========== COPIED ENHANNCEMENTS ==========//
  const copyableEnhancements = parent.copyableEnhancements || [];
  for (const copyable of copyableEnhancements) {
    if (copyable.itemId === item.id) continue;
    if (_itemMeetsUseConditions(copyable.copyFor, item)) {

      // Collect enhancements from other items
      if (copyable.source === "item") {
        const itm = parent.items.get(copyable.itemId);
        if (itm == null) continue;
        if (item.id === itm.system.usesWeapon?.weaponId) continue; //Infinite loop when it happends
        if (item.type === "infusion") continue; // We don't want to copy enhancemetns from infusions
        const copyConfig = itm.system.copyEnhancements;
        if (copyConfig?.copy && shouldCopyEnhancement(copyConfig, itm)) {
          if (copyConfig?.onlyMaintained) {
            enhancements = new Map([...enhancements, ...itm.enhancements.maintained]);
          }
          else {
            enhancements = new Map([...enhancements, ..._allEnhancements(itm, collected, iteration + 1)]);
          }
        }
      }

      // Collect enhancements from actor
      if (copyable.source === "actor") {
        const enhancement = parent.system.enhancements[copyable.enhKey];
        if (enhancement) {
          enhancements.set(copyable.enhKey, _enrichActorEnhancement(parent, enhancement, copyable.enhKey, item));
        }
      }
    }
  }

  collected.add(item.id);
  return enhancements;
}

function _activeEnhancements(item) {
  const active = new Map();
  _allEnhancements(item).forEach((enhancement, key) => {
    if (enhancement.active) active.set(key, enhancement);
  });
  return active;
}

function _shouldRunDRMCheck(enhancement) {
  const mod = enhancement.modifications
  return mod.rollLevelChange || mod.addsRange || mod.modifiesCoreFormula || mod.actionChange;
}

function _enrichActorEnhancement(actor, enh, enhKey, item) {
  const enhancement = foundry.utils.deepClone(enh)
  enhancement.key = enhKey;
  enhancement.sourceActorId = actor.id;
  enhancement.sourceItemId = item.id;
  enhancement.sourceName = actor.name;
  enhancement.sourceImg = enhancement.img || "icons/skills/movement/arrows-up-trio-red.webp";
  enhancement.active = enhancement.number > 0
  enhancement.drmCheck = _shouldRunDRMCheck(enhancement);

  enhancement.toggleUp = async () => await _enhancementToggle(enhancement, true, actor);
  enhancement.toggleDown = async () => await _enhancementToggle(enhancement, false, actor);
  enhancement.clear = async () => {
    const defaultState = enhancement.defaultState || 0;
    await actor.update({
      [`system.enhancements.${enhancement.key}.number`]: defaultState,
      [`system.enhancements.${enhancement.key}.altCost`]: 0
    })
  };
  return enhancement;
}

//==================================//==================================
//                              USE WEAPON                             =
//==================================//==================================
function _enrichUseWeaponObject(item) {
  const owner = item.actor;
  if (!owner) return;
  const weapon = owner.items.get(item.system.usesWeapon.weaponId);
  
  if (!weapon) {
    delete item.multiFaceted;
    delete item.ammo;
    delete item.reloadable;
    return;
  }
  
  item.system.weaponStyle = weapon.system.weaponStyle;
  item.system.weaponType = weapon.system.weaponType;
  item.system.combatTraining = weapon.system.combatTraining;
  _mergeRollConfigData(weapon.system.rollConfig, item.system.rollConfig);

  item.system.properties = weapon.system.properties;
  item.system.range = weapon.system.range;
  item.system.macros = {...item.system.macros, ...weapon.system.macros};
  item.system.rollRequests = {...item.system.rollRequests, ...weapon.system.rollRequests};
  item.system.againstStatuses = {...item.system.againstStatuses, ...weapon.system.againstStatuses};
  item.system.targetModifiers = {...item.system.targetModifiers, ...weapon.system.targetModifiers};

  item.ammo = weapon.ammo || undefined;
  item.reloadable = weapon.reloadable || undefined;
  item.multiFaceted = weapon.multiFaceted || undefined; 
}

function _mergeRollConfigData(weapon, item) {
  if (item.rollBonus < weapon.rollBonus) item.rollBonus = weapon.rollBonus;
  if (item.critThreshold > weapon.critThreshold) item.critThreshold = weapon.critThreshold;
  if (item.critFailThreshold > weapon.critFailThreshold) item.critFailThreshold = weapon.critFailThreshold;
}

//==================================//==================================
//                               INFUSIONS                             =
//==================================//==================================
function _enrichItemInfusions(item) {
  item.infusions = {
    apply: async (infusion, infuserUuid) => await _applyInfusion(infusion, item, infuserUuid),
    getByKey: (infusionKey) => _getByInfusionKey(infusionKey, item),
  }

  let hasToggle = false;
  let hasCharges = false;
  let hasAttunement = false;
  const active = {};
  const entries = Object.entries(item.system.infusions);
  for (const [key, original] of entries) {
    const infusion = foundry.utils.deepClone(original);
    infusion.key = key;
    infusion.remove = async () => await _removeInfusion(infusion, item);
    infusion.canSpend = (amount) => _canSpendInfusion(amount, infusion),
    infusion.spend = async (amount) => await _spendInfusion(amount, infusion, item),
    infusion.regain = async () => await _regainInfusion(infusion, item);
    active[key] = infusion;

    if (infusion.tags.attunement.active) hasAttunement = true;
    if (infusion.tags.charges.active) hasCharges = true;
    if (infusion.modifications.toggle) hasToggle = true;
  }

  item.infusions.active = active;
  item.infusions.hasToggle = hasToggle;
  item.infusions.hasCharges = hasCharges;
  item.infusions.hasAttunement = hasAttunement;
  item.infusions.hasInfusions = entries.length > 0;
}

//==================================
//              INFUSE             =
//==================================
async function _applyInfusion(infusionItem, item, infuserUuid) {
  if (!infusionItem) return false;
  if (!["weapon", "equipment", "spellFocus", "consumable"].includes(item.type)) {
    ui.notifications.warn("Only inventory items can be infused.");
    return false;
  }
  if (!_testRequirements(infusionItem.system.infusion.tags, item)) return false; 

  // If there is more than 1 item in the stack and we have infuser we need to split the items
  const infuser = await fromUuid(infuserUuid);
  if (infuser && item.system.quantity > 1) {
    const itemData = item.toObject();
    itemData.system.quantity -= 1; 
    await DC20RpgItem.gmCreate(itemData, {parent: infuser});
    await item.update({["system.quantity"]: 1});
  }

  // Run infusion macro
  const macroInfusionStore = {};
  const removeInfusionMacro = await _runInfusionMacroAndCollectRemoveInfusionMacros(infusionItem, item, infuser, macroInfusionStore);
  if (infusionItem.infusionError) {
    ui.notifications.warn(infusionItem.infusionError);
    delete infusionItem.infusionError;
    infusionItem.reset(); // We need to clear infusion item if macro did some changes to it
    return false;
  }

  const infusionKey = generateKey();
  const infusion = infusionItem.system.infusion;
  // Check for variable power (important only when infuser exist)
  if (infusion.variablePower) {
    const cost = await SimplePopup.input("How many Magic Points it cost?");
    let power = parseInt(cost);
    if (!isNaN(power)) infusion.power = power;
  }

  // Prepare infusion data
  let cost = null;
  if (infuserUuid) {
    // Step 1: Calculate Cost (Minimum of 1)
    cost = Math.max(infusion.power, 1);
    // Step 2: Reduce that cost if item reduces it (ex. Arcane Armor) (Minimum of 0)
    cost = Math.max(cost  - infusion.costReduction - item.system.infusionCostReduction, 0);
  }
  const data = {
    img: infusionItem.img,
    name: infusionItem.name,
    infusionKey: infusion.infusionKey,
    power: infusion.power,
    tags: infusion.tags,
    cost: cost,
    modifications: {
      effects: [],
      enhancements: [],
      macros: [],
      targetModifiers: [],
      formulas: [],
      rollRequests: [],
      againstStatuses: [],
      toggle: false,
    },
    removeInfusionMacro: removeInfusionMacro,
    infuserUuid: infuserUuid,
    infusionItemUuid: infusionItem.uuid,
    ...macroInfusionStore
  }

  // We want to clone some of the infusion data to make sure our macro changes are not refreshed
  const cloneToArray = (object => Object.values(foundry.utils.deepClone(object)));
  const enhancements = cloneToArray(infusionItem.system.enhancements);
  const copyEnhancements = foundry.utils.deepClone(infusionItem.system.copyEnhancements);
  const macros = cloneToArray(infusionItem.system.macros);
  const targetModifiers = cloneToArray(infusionItem.system.targetModifiers);
  const formulas = cloneToArray(infusionItem.system.formulas);
  const againstStatuses = cloneToArray(infusionItem.system.againstStatuses);
  const rollRequests = cloneToArray(infusionItem.system.rollRequests);
  const description = foundry.utils.deepClone(infusionItem.system.description);
  const toggle = foundry.utils.deepClone(infusionItem.system.toggle);
  const quickRoll = foundry.utils.deepClone(infusionItem.system.quickRoll);
  const effectLinkWithToggle = foundry.utils.deepClone(infusionItem.system.effectsConfig.linkWithToggle);
  const chargesItem = foundry.utils.deepClone(item.system.costs.charges);

  // Check if infuser has resources to spend
  const canInfuse = await _checkInfuserResources(data, infuser);
  if (!canInfuse) {
    infusionItem.reset(); // We need to clear infusion item if macro did some changes to it
    return false;
  }
  
  const updateData = {system: {infusions: {}}};

  // Prepare Tags
  if (infusion.tags.attunement.active) {
    updateData.system.properties = {
      attunement: {active: true}
    }
  }

  if (infusion.tags.uses?.active) {
    const uses = infusion.tags.uses;
    const roll = await evaluateFormula(uses.max, {magicPower: data.power}, true);
    const max = roll.total;
    data.tags.uses.current = max;
    data.tags.uses.max = max;
  }

  if (infusion.tags.charges.active) {
    updateData.system.costs = {charges: {}};
    const charges = infusion.tags.charges;

    const roll = await evaluateFormula(charges.max, {magicPower: data.power}, true);
    const max = roll.total;
    data.tags.charges.maxFormula = ` + ${max}`;

    let formula = chargesItem.maxChargesFormula;
    if (!formula) formula += "0";
    formula += data.tags.charges.maxFormula;
    updateData.system.costs.charges.maxChargesFormula = formula;

    // Todo: better handle charger refreshment - for now it both applying refresh and removing works like shit
    if (Object.values(chargesItem.refresh).length === 0) {
      updateData.system.costs.charges.refresh = charges.refresh;
    }
  }

  if (infusion.tags.consumable.active) {
    if (infusion.tags.charges.active) {
      updateData.system.deleteOnZero = false;
      updateData.system.consume = false;
      updateData.system.costs.charges.deleteOnZero = true;
    }
    else {
      updateData.system.deleteOnZero = true;
      updateData.system.consume = true;
    }
  }
  
  // Copy from infusion
  if (infusion.copy.effects) {
    for (const effect of infusionItem.effects) {
      const created = await ActiveEffect.create(effect.toObject(false), {parent: item});
      data.modifications.effects.push(created.id);
    }
  }
  if (infusion.copy.enhancements) {
    for (const enhancement of enhancements) {
      const key = await Enhancement.create(enhancement, {parent: item});
      updateData.system.copyEnhancements = {
        copy: !!copyEnhancements.copy,
        copyFor: copyEnhancements.copyFor || "",
        linkWithToggle: !!copyEnhancements.linkWithToggle
      }
      data.modifications.enhancements.push(key);
    }
  }
  if (infusion.copy.macros) {
    for (const macro of macros) {
      if (["infusion", "removeInfusion"].includes(macro.trigger)) continue; // We don't want to copy infusion macros
      const key = await ItemMacro.create(macro, {parent: item});
      data.modifications.macros.push(key);
    }
  }
  if (infusion.copy.targetModifiers) {
    for (const modifier of targetModifiers) {
      const key = await TargetModifier.create(modifier, {parent: item});
      data.modifications.targetModifiers.push(key);
    }
  }
  if (infusion.copy.formulas) {
    for (const formula of formulas) {
      const key = await Formula.create(formula, {parent: item});
      data.modifications.formulas.push(key);
    }
  }
  if (infusion.copy.rollRequests) {
    for (const rollRequest of rollRequests) {
      const key = await RollRequest.create(rollRequest, {parent: item});
      data.modifications.rollRequests.push(key);
    }
  }
  if (infusion.copy.againstStatuses) {
    for (const againstStatus of againstStatuses) {
      const key = await AgainstStatus.create(againstStatus, {parent: item});
      data.modifications.againstStatuses.push(key);
    }
  }
  if (infusion.copy.toggle) {
    updateData.system.toggle = toggle;
    updateData.system.quickRoll = quickRoll;
    updateData.system.effectsConfig = {
      linkWithToggle: effectLinkWithToggle
    }
    data.modifications.toggle = true;
  }

  updateData.system.description = item.system.description;
  updateData.system.description += `<div class="infusion-description" key="${infusionKey}"><br/><h3>${data.name}</h3>${description}</div>`;

  updateData.system.infusions[infusionKey] = data;
  await item.update(updateData);
  if (infuser) await _applyInfuserPenalties(data, infuser);
  infusionItem.reset(); // We need to clear infusion item if macro did some changes to it
  return true;
}

async function _runInfusionMacroAndCollectRemoveInfusionMacros(infusionItem, infusionTarget, infuser, macroInfusionStore) {
  const macros = infusionItem.system?.macros;
  if (!macros) return [];

  const onRemove = [];
  for (const macro of Object.values(macros)) {
    if (macro.disabled) continue;
    const command = macro.command;
    if (!command) continue;

    if (macro.trigger === "infusion") {
      await runTemporaryMacro(command, infusionItem, {infusion: infusionItem, target: infusionTarget, infuser: infuser, infusionStore: macroInfusionStore});
    }

    if (macro.trigger === "removeInfusion") {
      onRemove.push(command);
    }
  }
  return onRemove;
}

//==================================
//              REMOVE             =
//==================================
async function _removeInfusion(infusion, item) {
  const updateData = {system: {infusions: {}}};
  updateData.system.infusions[infusion.key] = new foundry.data.operators.ForcedDeletion();

  const infuser = await fromUuid(infusion.infuserUuid);
  await _runRemoveInfusionMacro(infusion, item, infuser);

  // Remove item modifications
  for (const effectId of infusion.modifications.effects) {
    const effect = item.effects.get(effectId);
    if (effect) effect.delete();
  }
  for (const key of infusion.modifications.enhancements) {
    await item.update({[`system.enhancements.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  for (const key of infusion.modifications.macros) {
    await item.update({[`system.macros.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  for (const key of (infusion.modifications.targetModifiers || [])) { // Workaround after conditional migration
    await item.update({[`system.targetModifiers.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  for (const key of infusion.modifications.formulas) {
    await item.update({[`system.formulas.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  for (const key of infusion.modifications.rollRequests) {
    await item.update({[`system.rollRequests.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  for (const key of infusion.modifications.againstStatuses) {
    await item.update({[`system.againstStatuses.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }

  // Remove description changes
  let description = item.system.description;
  const regex = new RegExp(`<div[^>]*class="infusion-description"[^>]*key="${infusion.key}"[^>]*>[\\s\\S]*?<\\/div>`,"g");
  description = description.replace(regex, "");
  updateData.system.description = description;

  await item.update(updateData);
  await _clearTags(infusion, item);
  if (infuser) await _clearInfuserPenalties(infusion, infuser);
}

async function _runRemoveInfusionMacro(infusion, item, infuser) {
  for (const command of infusion.removeInfusionMacro) {
    await runTemporaryMacro(command, item, {target: item, infusionStore: infusion, infuser: infuser});
  }
}

async function _clearTags(infusion, item) {
  const chargesItem = foundry.utils.deepClone(item.system.costs.charges);
  const updateData = {system: {}}
  
  const tags = infusion.tags;
  const allInfusions = item.infusions;
  if (tags.attunement.active && !allInfusions.hasAttunement) {
    updateData.system.properties = {
      attunement: {active: false}
    }
  }

  if (infusion.modifications.toggle && !allInfusions.hasToggle) {
    updateData.system.toggle = {
      toggleable: false,
      toggledOn: false,
      toggleOnRoll: false,
      offOnSustainDrop: false
    };
    updateData.system.quickRoll = false;
    updateData.system.effectsConfig = {
      linkWithToggle: false
    }
  }

  if (tags.charges.active) {
    updateData.system.costs = {charges: {}};
    const charges = infusion.tags.charges;

    let formula = chargesItem.maxChargesFormula;
    formula = formula.replace(charges.maxFormula, "");
    updateData.system.costs.charges.maxChargesFormula = formula === "0" ? "" : formula;

    if (!allInfusions.hasCharges) {
      updateData.system.costs.charges.deleteOnZero = false;
      // Todo: better handle charger refreshment - for now it both applying refresh and removing works like shit
      updateData.system.costs.charges.refresh = {}; 
    }
  }

  if (tags.consumable.active) {
    if (tags.charges.active && !allInfusions.hasCharges) {
      updateData.system.deleteOnZero = true;
      updateData.system.consume = true;
    }
  }

  await item.update(updateData);
}

//==================================
//         INFUSION USAGE          =
//==================================
function _canSpendInfusion(amount, infusion) {
  const uses = infusion.tags.uses;
  if (!uses?.active) return true;

  if (uses.current - amount < 0) {
    ui.notifications.error(`Cannot subract uses (${amount}) from '${infusion.name}' infusion.`);
    return false;
  }
  return true;
}

async function _spendInfusion(amount, infusion, item) {
  const uses = infusion.tags.uses;
  if (!uses?.active) return;

  const newValue = uses.current - amount; 
  if (newValue === 0 && uses.limited) {
    await infusion.remove();
  }
  else {
    await item.update({[`system.infusions.${infusion.key}.tags.uses.current`]: newValue});
  }
}

async function _regainInfusion(infusion, item) {
  const uses = infusion.tags.uses;
  if (!uses?.active) return;
  await item.update({[`system.infusions.${infusion.key}.tags.uses.current`]: uses.max});
}

//==================================
//         INFUSION UTILS          =
//==================================
function _testRequirements(tags, item) {
  if (tags.consumable.active && item.type !== "consumable") {
    ui.notifications.warn("Only consumable item can be infused with that magic property.");
    return false;
  }

  let anyCheckNeeded = false;
  let requirements = "";
  let fulfiled = false;

  // Weapon & Ammo
  if (tags.weapon.active) {
    anyCheckNeeded = true;
    // Ammo
    if (tags.weapon.ammo) {
      if (item.system.consumableType === "ammunition") fulfiled = true;
      requirements += "Ammunition, ";
    }

    // Any Weapon
    if (item.type !== "weapon") {
      requirements += "Weapon, ";
    }
    else {
      // Melee Weapon
      if (tags.weapon.melee) {
        if (item.system.weaponType === "melee") fulfiled = true;
        else requirements += "Melee Weapon, ";
      }
      // Ranged Weapon
      if (tags.weapon.ranged) {
        if (item.system.weaponType === "ranged") fulfiled = true;
        else requirements += "Ranged Weapon, ";
      }
    }
  }

  if (tags.spellFocus.active) {
    anyCheckNeeded = true;
    if (item.type === "spellFocus") {
      fulfiled = true;
    }
  }

  if (tags.armor.active) {
    anyCheckNeeded = true;
    if (["light", "heavy"].includes(item.system.equipmentType)) fulfiled = true;
    else requirements += "Armor, ";
  }
  if (tags.shield.active) {
    anyCheckNeeded = true;
    if (["shield"].includes(item.system.equipmentType)) fulfiled = true;
    else requirements += "Shield, ";
  }

  if (!fulfiled && anyCheckNeeded) {
    requirements = requirements.slice(0, requirements.length - 2);
    ui.notifications.warn(`Only ${requirements} can be infused with that magic property.`)
    return false;
  }

  return true;
}

function _getByInfusionKey(infusionKey, item) {
  return Object.values(item.infusions.active).find(infusion => infusion.infusionKey === infusionKey);
}

async function _checkInfuserResources(infusion, actor) {
  if (!actor) return true;
  
  const mana = actor.resources.mana;
  if (mana.max - infusion.cost < 0) {
    ui.notifications.warn("Cannot infuse, not enough max mana");
    return false;
  }
  if (!actor.resources.mana.canSpend(infusion.cost) || !actor.resources.ap.canSpend(1)) {
    return false;
  }
  return true;
}

async function _applyInfuserPenalties(infusion, actor) {
  const infusionManaPentalty = actor.system.resources.mana.infusions;
  await actor.gmUpdate({["system.resources.mana.infusions"]: infusionManaPentalty + infusion.cost});
  await actor.resources.ap.spend(1);
  await actor.resources.mana.spend(infusion.cost);
}

async function _clearInfuserPenalties(infusion, actor) {
  const infusionManaPentalty = actor.system.resources.mana.infusions;
  await actor.gmUpdate({["system.resources.mana.infusions"]: infusionManaPentalty - infusion.cost});
}

//==================================//==================================
//                                 AREA                                =
//==================================//==================================
function _enrichAreaObject(item) {
  item.addArea = async (key) => {
    foundry.utils.logCompatibilityWarning("The 'item.addArea ' method is deprecated, and will be removed in the later system version. Use 'item.createArea' instead.", { since: " 0.10.6", until: "0.11.0", once: true });
    await item.createArea({}, key)
  }
}

function _enrichDurationObject(item) {
  let duration = item.system.duration;
  for (const enh of item.enhancements.active.values()) {
    const mod = enh.modifications;
    if (mod.changeDuration) {
      if (mod.duration.type) duration.type = mod.duration.type;
      if (mod.duration.value) duration.value = mod.duration.value;
      if (mod.duration.timeUnit) duration.timeUnit = mod.duration.timeUnit;
    }
  }
  item.duration = duration;
  item.sustainable = duration.type === "sustain";
}

//==================================//==================================
//                             SPELL STORE                             =
//==================================//==================================
function _enrichSpellstoreObject(item) {
  const spellstore = {};
  
  spellstore.openSpellStore = (options) => SpellStore.open(item, options);
  spellstore.getSpellData = (key) => item.system.spellstore[key];
  spellstore.storeSpell = async (spell, options) => await _storeSpell(spell, item, options);
  spellstore.castSpell = async (key, options) => await _castSpell(key, item, options);
  spellstore.removeSpell = async (key) => await item.gmUpdate({[`system.spellstore.${key}`]: new foundry.data.operators.ForcedDeletion()});
  spellstore.clearAll = async () => {
    const updateData = {};
    Object.keys(item.system.spellstore).forEach(key => updateData[`system.spellstore.${key}`] = new foundry.data.operators.ForcedDeletion());
    await item.gmUpdate(updateData);
  };

  item.spellstore = spellstore;
}

async function _castSpell(key, item, options={}) {
  const actor = item.actor;
  if (!actor) return;
  const spellData = item.spellstore.getSpellData(key);
  if (!spellData) return;
  const result = await DC20RpgItem.gmCreate(spellData, {parent: actor});
  if (!result) return;
  const spell = result[0];
  if (!spell) return;

  const roll = await spell.roll();
  spell.gmDelete({ignoreResponse: true});
  if (roll && options.removeAfterCast || spellData.flags.dc20rpg?.spellstore?.removeAfterCast) {
    item.spellstore.removeSpell(key);
  }
  return roll;
}

async function _storeSpell(spell, item, options={}) {
  if (spell.type !== "spell") {
    ui.notifications.warn("You can store only spells");
    return null;
  }

  if (options.precast) await _handleSpellPrecast(spell);
  const spellData = spell.toObject(false);
  _prepareEnhancements(spellData, options);
  _overrideResources(spellData, options);
  _overideModifierAndSaveDC(spellData, options);

  // Add special flag to the stored spell - some features might want to use it
  if (options.flags) spellData.flags.dc20rpg.spellstore = options.flags;
  const key = options.key || generateKey();

  if (options.requireConfirm) return async () => await confirmStoring(spellData, spell, item, key);
  else await confirmStoring(spellData, spell, item, key);
}

async function confirmStoring(spellData, spell, item, key) {
  await item.gmUpdate({[`system.spellstore.${key}`]: spellData});
  spell.reset();
}

async function _handleSpellPrecast(spell) {
  const enhancements = Object.values(spell.system.enhancements); // Maybe all enhancemetns?
  const inputs = [];
  for (const enhancement of enhancements) {
    if (enhancement.repeatable) {
      inputs.push({
        label: `${enhancement.name} ${useCostFormat(enhancement.resources)}`,
        type: "input",
        preselected: "0"
      })
    }
    else {
      inputs.push({
        label: `${enhancement.name} ${useCostFormat(enhancement.resources)}`,
        type: "checkbox"
      })
    }
  }
  const answers = await SimplePopup.open("input", {message: "Configure Spell Enhancements", inputs: inputs});
  if (!answers) return;
  for (let i = 0; i < enhancements.length; i++) {
    const answer = parseInt(answers[i]);
    enhancements[i].active = answer > 0;
    enhancements[i].number = answer;
  }
}

function _prepareEnhancements(spell, options) {
  for (const enhancement of Object.values(spell.system.enhancements)) {
    enhancement.preventModification = options.preventModification;
  }
}

function _overrideResources(spell, options) {
  const costs = options.overrideCost;
  if (costs) {
    spell.system.costs = costs;
  }
  if (options.skipEnhancementCost) {
    for (const enhancement of Object.values(spell.system.enhancements)) {
      enhancement.resources = {ap: null, health: null, mana: null, restPoints: null, stamina: null, custom: {}};
    }
  }
}

function _overideModifierAndSaveDC(spell, options) {
  if (options.flatDC != null) {
    // Override roll request
    for (const request of Object.values(spell.system.rollRequests)) {
      request.dcCalculation = "flat";
      request.dc = options.flatDC;
    }

    // Override enhancement roll request
    for (const enhancement of Object.values(spell.system.enhancements)) {
      enhancement.modifications.rollRequest.dcCalculation = "flat";
      enhancement.modifications.rollRequest.dc = options.flatDC;
    }

    // Override target modifier roll request
    for (const modifier of Object.values(spell.system.targetModifiers)) {
      modifier.rollRequest.dcCalculation = "flat";
      modifier.rollRequest.dc = options.flatDC;
    }

  }
  if (options.flatModifier != null) {
    spell.system.rollConfig.flatModifier = `${options.flatModifier}`;
  }
}

//==================================//==================================
//                        ITEM TO CHAT MESSAGE                         =
//==================================//==================================
function convertToChatMessageData(item) {
  const actor = item.actor;
  const targetModifiers = actor.system.targetModifiers.filter(modifier => _itemMeetsUseConditions(modifier.useFor, item))
  
  const identified = item.identified
  const name = identified ? item.name : "Unidentified Item";
  const description = identified ? item.system.description : "<b>Unidentified</b>";
  const htmlDetails = identified ? itemDetailsToHtml(item) : "";

  const [rollRequests, statuses, effects, overrideTargetDefence, areas] = _collectFromItemAndEnhancements(item);
  const actionType = item.system.actionType;
  const CHAT_DATA = {
    itemId: item.id,
    image: item.img,
    description: description,
    details: htmlDetails,
    rollTitle: name,
    name: name,
    actionType: actionType,
    areas: areas,
    statuses: statuses,
    effects: effects,
    rollRequests: rollRequests,
    targetModifiers: targetModifiers,
    sustain: actor.shouldSustain(item),
    rollConfig: item.system.rollConfig || {}
  }

  // Attack Action Data
  if (actionType === "attack") {
    const attack = item.system.attack;
    CHAT_DATA.targetDefence = overrideTargetDefence || attack.targetDefence;
  }

  // Check Action Data
  if (actionType === "check") {
    const check = item.system.check;
    CHAT_DATA.checkDC = check.againstDC ? check.checkDC : null;
  }

  return CHAT_DATA;
}

function _collectFromItemAndEnhancements(item) {
  let overrideTargetDefence = "";

  const saves = {};
  const contests = {};
  if (item.system.rollRequests) {
    for (const request of Object.values(item.system.rollRequests)) {
      _requestPerCategory(request, saves, contests);
    }
  }
  const effects = item.effects.filter(effect => effect.system.addToChat || effect.system.applyToTemplate).map(effect => effect.toObject(false));
  const statuses = item.system.againstStatuses ? Object.values(item.system.againstStatuses) : [];
  const areas = foundry.utils.deepClone(item.system.areas);
  const areaKeys = Object.keys(areas);

  // COLLECT FROM USED WEAPON
  const weapon = item.actor ? item.actor.items.get(item.system?.usesWeapon?.weaponId) : null;
  if (weapon) {
    weapon.effects.filter(effect => effect.system.addToChat || effect.system.applyToTemplate)
                  .forEach(effect =>  effects.push(effect.toObject(false)));
  }

  // COLLECT FROM ENHANCEMENTS
  item.enhancements.active.values().forEach(enh => {
    if (enh.modifications.addsAgainstStatus && enh.modifications.againstStatus?.id) {
      const status = foundry.utils.deepClone(enh.modifications.againstStatus);
      const stackable = CONFIG.statusEffects[status.id]?.stackable;
      if (stackable && !enh.preventEnhStatusStacking) {
        status.stacks = (status.stacks || 1) * enh.number;
      }
      statuses.push(status)
    }

    const addsEffect = enh.modifications.addsEffect;
    if (addsEffect && (addsEffect.system.addToChat || addsEffect.system.applyToTemplate)) {
      DC20RpgActiveEffect.injectEnhancementDataToEffect(enh.modifications.addsEffect, enh);
      effects.push(enh.modifications.addsEffect);
    }

    if (enh.modifications.addsNewRollRequest) {
      _requestPerCategory(enh.modifications.rollRequest, saves, contests);
    }

    if (enh.modifications.overrideTargetDefence && enh.modifications.targetDefenceType) {
      overrideTargetDefence = enh.modifications.targetDefenceType;
    }

    if (enh.modifications.overrideAreaType) {
      for (const key of areaKeys) {
        areas[key].type = enh.modifications.overrideAreaType;
      }
    }

    if (enh.modifications.areaDistance) {
      for (const key of areaKeys) {
        if (areas[key].distance) areas[key].distance += (enh.modifications.areaDistance * enh.number);
      }
    }
    if (enh.modifications.areaWidth) {
      for (const key of areaKeys) {
        if (areas[key].width) areas[key].width += (enh.modifications.areaWidth * enh.number);
      }
    }
  });

  return [{saves: saves, contests: contests}, statuses, effects, overrideTargetDefence, areas];
}

function _requestPerCategory(request, saves, contests) {
  if (request.category === "save") {
    const requestKey = `save#${request.dc}#${request.saveKey}`;
    saves[requestKey] = request;
    saves[requestKey].label = CONFIG.DC20RPG.ROLL_KEYS.saveTypes[request.saveKey];
  }
  if (request.category === "contest") {
    const requestKey = `contest#${request.contestedKey}`;
    contests[requestKey] = request;
    contests[requestKey].label = CONFIG.DC20RPG.ROLL_KEYS.contests[request.contestedKey];
  }
}

function _itemMeetsUseConditions(useCondition, item) {
  if (!useCondition) return false;
  if (useCondition === "true") return true;
  const OR = useCondition.split('||');
  for (const orConditions of OR) {
    const AND = orConditions.split('&&');
    if(_checkAND(AND, item)) return true;
  }
  return false;
}

function _checkAND(combinations, item) {
  for (const combination of combinations) {
    const pathValue = combination.trim().split('=')
    const value = getValueFromPath(item, pathValue[0]);
    if (value === undefined || value === "") return false;
    try {
      const expectedValues = eval(pathValue[1]);

      let conditionMet = false;
      if (Array.isArray(value)) conditionMet = value.some(v=> expectedValues.includes(v));
      else conditionMet = expectedValues.includes(value);
      
      if (!conditionMet) return false;
    } catch (e) {
      return false;
    }
  };
  return true;
}

//==================================//==================================
//                  HELPER TO HANDLE ROOTED EFFECTS                    =
//==================================//==================================
function collectRootedEffects(item) {
  const rootedEffects = [];
  // From enhancements
  if (item.system.enhancements) {
    for (const [key, enhancement] of Object.entries(item.system.enhancements)) {
      const path = `system.enhancements.${key}.modifications.addsEffect`;
      const effect = enhancement.modifications.addsEffect;
      if (effect) {
        effect.update = async (updateData) => await _updateRootedEffect(path, updateData, item);
        rootedEffects.push(effect);
      }
    }
  }
  // From targetModifiers
  if (item.system.targetModifiers) {
    for (const [key, modifier] of Object.entries(item.system.targetModifiers)) {
      const path = `system.targetModifiers.${key}.effect`;
      const effect = modifier.effect;
      if (effect) {
        effect.update = async (updateData) => await _updateRootedEffect(path, updateData, item);
        rootedEffects.push(effect);
      }
    }
  }
  // From areas
  if (item.system.areas) {
    for (const [key, area] of Object.entries(item.system.areas)) {
      const path = `system.areas.${key}.effect`;
      const effect = area.effect;
      if (effect) {
        effect.update = async (updateData) => await _updateRootedEffect(path, updateData, item);
        rootedEffects.push(effect);
      }
    }
  }
  return rootedEffects;
}

async function _updateRootedEffect(path, updateData, item) {
  await item.update({[path]: updateData});
}
import { SimplePopup } from "../../dialogs/simple-popup.mjs";
import { DC20RpgItem } from "../../documents/item.mjs";
import { applyAdvancements, createNewAdvancement, handleAncestrySize, handleSpellList, removeAdvancements } from "../../subsystems/character-progress/advancement/advancements.mjs";
import { generateKey } from "../utils.mjs";

//================================================
//           Item Manipulaton on Actor           =
//================================================
/** @deprecated since v0.10.0 until 0.10.5 */
export function getItemFromActor(itemId, actor) {
  foundry.utils.logCompatibilityWarning("The 'game.dc20rpg.tools.getItemFromActor' method is deprecated, and will be removed in the later system version. Use 'actor.items.get' instead.", { since: " 0.10.0", until: "0.10.5", once: true });
  return actor.items.get(itemId);
}

/** @deprecated since v0.10.0 until 0.10.5 */
export function getItemFromActorByKey(itemKey, actor) {
  foundry.utils.logCompatibilityWarning("The 'game.dc20rpg.tools.getItemFromActorByKey' method is deprecated, and will be removed in the later system version. Use 'actor.getItemByKey' instead.", { since: " 0.10.0", until: "0.10.5", once: true });
  return actor.items.find(item => item.system.itemKey === itemKey)
}

/** @deprecated since v0.10.0 until 0.10.5 */
export async function createItemOnActor(actor, itemData) {
  foundry.utils.logCompatibilityWarning("The 'game.dc20rpg.tools.createItemOnActor' method is deprecated, and will be removed in the later system version. Use 'DC20.DC20RpgItem.gmCreate' instead.", { since: " 0.10.0", until: "0.10.5", once: true });
  const items = await DC20RpgItem.gmCreate(itemData, {parent: actor});
  return items[0];
}

/** @deprecated since v0.9.8 until 0.10.5 */
export async function updateItemOnActor(itemId, actor, updateData) {
  foundry.utils.logCompatibilityWarning("The 'game.dc20rpg.tools.updateItemOnActor' method is deprecated, and will be removed in the later system version. Use 'item.gmUpdate' instead.", { since: " 0.10.0", until: "0.10.5", once: true });
  const item = actor.items.get(itemId);
  if (!item) return;
  return await item.gmUpdate(updateData);
}

/** @deprecated since v0.9.8 until 0.10.0 */
export async function deleteItemFromActor(itemId, actor, options={}) {
  foundry.utils.logCompatibilityWarning("The 'game.dc20rpg.tools.deleteItemFromActor' method is deprecated, and will be removed in the later system version. Use 'item.gmDelete' instead.", { since: " 0.10.0", until: "0.10.5", once: true });
  const item = actor.items.get(itemId);
  if (!item) return;
  return await item.gmDelete();
}

export async function splitItem(item) {
  const actor = item.actor;
  if (!actor) return;
  if (!item) return;
  if (!item.system.stackable) return;

  const currentQuantity = item.system.quantity;
  const stackSize = await SimplePopup.input(`Provide new stack size. Current Quantity: ${currentQuantity}`);
  if (stackSize) {
    const newStack = parseInt(stackSize);
    const oldStack = currentQuantity - newStack;
    if (oldStack <= 0) return;

    const itemData = item.toObject();
    itemData.system.quantity = newStack;
    await DC20RpgItem.gmCreate(itemData, {parent: actor});
    await item.update({["system.quantity"]: oldStack});
  }
}

//======================================
//    Item Manipulation Interceptors   =
//======================================
export async function addItemToActorInterceptor(item, actor) {
  // Unique Item
  if (["class", "subclass", "ancestry", "background"].includes(item.type)) {
    if (actor.type === "character") {
      return await addUniqueItemToActor(item, actor);
    }
    return;
  }

  // Item Provided Custom Resource
  if (item.system.isResource) {
    _createNewCustomResourceFromItem(item, actor);
  }
}

export async function modifiyItemOnActorInterceptor(item, updateData, actor) {
  // Check if isResource was we can update actor's custom resources
  if (updateData.system?.hasOwnProperty("isResource")) {
    if(updateData.system.isResource) _createNewCustomResourceFromItem(item, actor);
    else actor.resources.removeCustomResource(item.system.resource.resourceKey);
  }
}

export async function removeItemFromActorInterceptor(item, actor) {
  // Unique Item
  if (["class", "subclass", "ancestry", "background"].includes(item.type)) {
    return removeUniqueItemFromActor(item, actor);
  }

  // Item Provided Custom Resource
  if (item.system.isResource) {
    actor.resources.removeCustomResource(item.system.resource.resourceKey);
  }

  // Unequip item
  if (item.equipped) await item.equip({forceUneqip: true});
}

async function _createNewCustomResourceFromItem(item, actor) {
  const resource = item.system.resource;
  const resourceKey = resource.resourceKey;

  const maxFormula = resource.useStandardTable ?  `@scaling.${resourceKey}` : resource.customMaxFormula;
  const newResource = {
    label: resource.name,
    img: item.img,
    maxFormula: maxFormula,
    refresh: resource.refresh
  }
  await actor.resources.createCustomResource(newResource, resourceKey);
}

//======================================
//            Actor's Class            =
//======================================
// TODO: Separate to advancement file?
async function addUniqueItemToActor(item, actor) {
  const itemType = item.type;
  const details = actor.system.details;

  const uniqueItemId = details[itemType].id;
  if (uniqueItemId) {
    const errorMessage = `Cannot add another ${itemType} to ${actor.name}.`;
    ui.notifications.error(errorMessage);
    item.delete();
  } 
  else {
    const oldActorData = foundry.utils.deepClone(actor.system);
    const suppressAdvancements = game.settings.get("dc20rpg", "suppressAdvancements");
    await actor.update({[`system.details.${itemType}.id`]: item._id});
    if (suppressAdvancements) return;
    const actorLevel = details.level;

    // Apply Item Advancements
    switch (itemType) {
      case "class":
        // When adding class we also need to add subclass and ancestry advancements
        const subclass = actor.items.get(details.subclass.id);
        const ancestry = actor.items.get(details.ancestry.id);
        const background = actor.items.get(details.background.id);
        await handleSpellList(item);
        applyAdvancements(actor, 1, item, subclass, ancestry, background, oldActorData); // When we are putting class it will always be at 1st level
        break;
      case "subclass":
        applyAdvancements(actor, actorLevel, null, item, null, null, oldActorData);
        break;
      case "ancestry":
        await handleAncestrySize(actor);
        applyAdvancements(actor, actorLevel, null, null, item, null, oldActorData);
        break;
      case "background":
        applyAdvancements(actor, actorLevel, null, null, null, item, oldActorData);
    }
  }
}

export function runAdvancements(actor, level) {
  const suppressAdvancements = game.settings.get("dc20rpg", "suppressAdvancements");
  if (suppressAdvancements) return;
  const oldActorData = foundry.utils.deepClone(actor.system);

  const clazz = actor.items.get(actor.system.details.class.id);
  const subclass = actor.items.get(actor.system.details.subclass.id);
  const ancestry = actor.items.get(actor.system.details.ancestry.id);
  const background = actor.items.get(actor.system.details.background.id);

  applyAdvancements(actor, level, clazz, subclass, ancestry, background, oldActorData);
}

async function removeUniqueItemFromActor(item, actor) {
  const itemType = item.type;

  const uniqueItemId = actor.system.details[itemType].id;
  if (uniqueItemId === item._id) {

    switch (itemType) {
      case "class":
        // When removing class we also need to remove subclass and ancestry advancements
        const subclass = actor.items.get(actor.system.details.subclass.id);
        const ancestry = actor.items.get(actor.system.details.ancestry.id);
        const background = actor.items.get(actor.system.details.background.id);
        await removeAdvancements(actor, 1, item, subclass, ancestry, background, true);
        break;
      case "subclass":
        await removeAdvancements(actor, 1, null, item, null, null, true);
        break;
      case "ancestry":
        await removeAdvancements(actor, 0, null, null, item, null, true); // Ancestries have level 0 traits
        break;
      case "background":
        await removeAdvancements(actor, 0, null, null, null, item, true); // Background have level 0 traits
        break;
    }

    await actor.update({[`system.details.${itemType}`]: {id: ""}});
  }
}

export function mixAncestry(first, second) {
  if (!first || !second) {
    ui.notifications.warn("You need to privide both Ancestries to merge!");
    return;
  }

  const itemData = {
    type: "ancestry",
    system: {
      description: `<p>Mixed Ancestry made from @UUID[${first.uuid}]{${first.name}} and @UUID[${second.uuid}]{${second.name}}</p>`,
    },
    name: `${first.name} / ${second.name}`,
    img: first.img
  }

  // Mix Advancements
  const firstAdvByLevel = _collectAdvancementsByLevel(first.system.advancements);
  const secondAdvByLevel = _collectAdvancementsByLevel(second.system.advancements);

  let coreAdv = [];
  let additionalAdv = [];

  if (firstAdvByLevel.length > secondAdvByLevel.length) {
    coreAdv = firstAdvByLevel;
    additionalAdv = secondAdvByLevel;
  }
  else {
    coreAdv = secondAdvByLevel;
    additionalAdv = firstAdvByLevel;
  }

  const advancements = {};
  for (let i = 0; i < coreAdv.length; i++) {
    const core = coreAdv[i];
    const add = additionalAdv[i];

    const coreSize = core?.length || 0;
    const addSize = add?.length || 0;

    const length = coreSize >= addSize ? coreSize : addSize;

    for (let j = 0; j < length; j++) {
      const fst = core ? core[j] : undefined;
      const snd = add ? add[j] : undefined;

      const merged = _mergeAdvancements(fst, snd);
      if (merged) advancements[generateKey()] = merged;
    }
  }
  itemData.system.advancements = advancements;
  
  return itemData;
}

function _collectAdvancementsByLevel(advancements) {
  const advByLevel = []
  for (const advancement of Object.values(advancements)) {
    _fillBefore(advancement.level, advByLevel);
    advByLevel[advancement.level].push(advancement);
  }
  return advByLevel;
}

function _fillBefore(level, advByLevel) {
  for (let i = 0; i <= level; i++) {
    if (advByLevel[i]) continue;
    else advByLevel[i] = [];
  }
}

// TODO REWORK IT (OUTDATED!)
function _mergeAdvancements(first, second) {
  if (!first && !second) return;
  if (!second) return first;
  if (!first) return second;

  const items = {
    ..._mergeItems(first.items), 
    ..._mergeItems(second.items)
  };

  const advancement = createNewAdvancement();
  advancement.name = `Merged: ${first.name} + ${second.name}`;
  advancement.level = 0;
  advancement.customTitle = "Select Your Ancestry Traits";
  advancement.allowToAddItems = true;
  advancement.addItemsOptions.itemType = "ancestry";
  advancement.addItemsOptions.helpText = "Add more Ancestry Traits";
  advancement.mustChoose = true;
  advancement.pointAmount = 5;
  advancement.repeatable = true;
  advancement.repeatAt = [0,0,0,0,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  advancement.items = items;
  return advancement;
}

function _mergeItems(items) {
  const collected = {}
  for (const [key, item] of Object.entries(items)) {
    item.mandatory = false;
    item.selected = false;
    collected[key] = item;
  }
  return collected;
}

//======================================
//          Other Item Methods         =
//======================================
export async function changeLevel(up, itemId, actor) {
  const item = actor.items.get(itemId);
  if (!item) return;
  let currentLevel = item.system.level;
  const oldActorData = foundry.utils.deepClone(actor.system);

  const clazz = actor.items.get(actor.system.details.class.id);
  const ancestry = actor.items.get(actor.system.details.ancestry.id);
  let subclass = actor.items.get(actor.system.details.subclass.id);

  if (up) {
    currentLevel = Math.min(currentLevel + 1, 20);
    applyAdvancements(actor, currentLevel, clazz, subclass, ancestry, null, oldActorData);
  }
  else {
    await clearOverridenScalingValue(clazz, currentLevel - 1)
    await removeAdvancements(actor, currentLevel, clazz, subclass, ancestry);
    currentLevel = Math.max(currentLevel - 1, 0);
  }

  await item.update({[`system.level`]: currentLevel});
  await game.settings.set("dc20rpg", "suppressAdvancements", false);
}

export async function rerunAdvancement(actor, classId) {
  const confirmed = await SimplePopup.confirm("Do you want to repeat the last level up?");
  if (!confirmed) return;
  await changeLevel(false, classId, actor);
  await changeLevel(true, classId, actor);
}

export async function clearOverridenScalingValue(item, index) {
  const hasPath = [false, true, false, true, false, true, false, true, false, false, true, true, true, true, true, true, true, true, true, true];
  if (!hasPath[index]) return;

  const maneuversKnown = item.system.scaling.maneuversKnown.values;
  const bonusStamina = item.system.scaling.bonusStamina.values;
  const spellsKnown = item.system.scaling.spellsKnown.values;
  const bonusMana = item.system.scaling.bonusMana.values;
  const maxHpBonus = item.system.scaling.maxHpBonus.values;

  const wasMartial = maneuversKnown[index] !== 0;
  if (wasMartial) maxHpBonus[index] -= 1;
  bonusStamina[index] = 0;
  maneuversKnown[index] = 0;
  bonusMana[index] = 0;
  spellsKnown[index] = 0;
  await item.update({
    [`system.scaling.bonusStamina.values`]: bonusStamina,
    [`system.scaling.maneuversKnown.values`]: maneuversKnown,
    [`system.scaling.bonusMana.values`]: bonusMana,
    [`system.scaling.spellsKnown.values`]: spellsKnown,
    [`system.scaling.maxHpBonus.values`]: maxHpBonus,
  })
}

//======================================
//             Item Tables             =
//======================================
export function reorderTableHeaders(tab, current, swapped, actor) {
  const headersOrdering = actor.system.sheetData.header.order;

  const currentOrder = headersOrdering[tab][current].order;
  const swappedOrder = headersOrdering[tab][swapped].order;
  headersOrdering[tab][current].order = swappedOrder;
  headersOrdering[tab][swapped].order = currentOrder;

  actor.update({[`system.sheetData.header.order`]: headersOrdering });
}

export function createNewTable(tab, actor) {
  const headers = actor.system.sheetData.header.order[tab];
  const order = Object.entries(headers)
                .sort((a, b) => a[1].order - b[1].order)
                .map(([a, b]) => b.order)
  const last = order[order.length - 1];

  let key = "";
  do {
    key = generateKey();
  } while (headers[key]);

  const newTable = {
    name: "New Table",
    custom: true,
    order: last + 1
  }

  actor.update({[`system.sheetData.header.order.${tab}.${key}`] : newTable});
}

export function removeCustomTable(tab, table, actor) {
  actor.update({[`system.sheetData.header.order.${tab}.${table}`]: new foundry.data.operators.ForcedDeletion()});
}

// TODO: MOVE TO HELPER?
//======================================
//          Companion Traits           =
//======================================
export function createTrait(itemData, actor) {
  const trait = {
    itemData: itemData,
    active: 0,
    repeatable: false,
    itemIds: []
  };
  actor.update({[`system.traits.${generateKey()}`]: trait});
}

export async function editTrait(traitKey, actor) {
  const trait = actor.system?.traits[traitKey];
  if (!trait) return;

  const data = foundry.utils.deepClone(trait.itemData);
  if (data.flags.dc20rpg) data.flags.dc20rpg.actorSavePath = `system.traits.${traitKey}.itemData`;
  else data.flags.dc20rpg = {actorSavePath: `system.traits.${traitKey}.itemData`};
  const item = await DC20RpgItem.create(data, {parent: actor});
  item.sheet.render(true);
} 

export async function deleteTrait(traitKey, actor) {
  const trait = actor.system?.traits[traitKey];
  if (!trait) return;
  
  for (let i = 0; i < trait.itemIds.length; i++) {
    const itemId = trait.itemIds[i];
    const item = actor.items.get(itemId);
    if (item) await item.delete();
  }
  await actor.update({[`system.traits.${traitKey}`]: new foundry.data.operators.ForcedDeletion()});
}

export async function activateTrait(traitKey, actor) {
  const trait = actor.system?.traits[traitKey];
  if (!trait) return;

  const max = trait.repeatable ? 99 : 1;
  trait.active = Math.min(trait.active+1, max);
  await _handleItemsFromTraits(trait, actor);
  await actor.update({[`system.traits.${traitKey}`]: trait});
}

export async function deactivateTrait(traitKey, actor) {
  const trait = actor.system?.traits[traitKey];
  if (!trait) return;

  trait.active = Math.max(trait.active-1, 0);
  await _handleItemsFromTraits(trait, actor);
  await actor.update({[`system.traits.${traitKey}`]: trait});
}

async function _handleItemsFromTraits(trait, actor) {
  if (trait.active > trait.itemIds.length) {
    const itemData = trait.itemData;
    itemData.system.tableName = "traits";
    const createdItem = await DC20RpgItem.create(itemData, {parent: actor});
    trait.itemIds.push(createdItem.id);
  }

  if (trait.active < trait.itemIds.length) {
    const itemId = trait.itemIds.pop();
    const item = actor.items.get(itemId);
    if (item) await item.delete();
  }
}

//======================================
//          Stackable Items            =
//======================================
export async function handleStackableItem(createdItem, actor, event, transfer, stacks) {
  const stackable = createdItem.system.stackable;
  if (!stackable) return;

  const quantity = createdItem.system.quantity;
  if (quantity < 0) {
    ui.notifications.error("You cannot transfer item with less then 1 quantity");
    return;
  }

  if (!stacks) {
    stacks = 1;
    if (quantity > 1) {
      const provided = await SimplePopup.input("How many stack you want to transfer?");
      stacks = parseInt(provided) > quantity ? quantity : parseInt(provided);
    }
  }

  const itemExist = actor.items.getName(createdItem.name);
  if (itemExist) {
    const dropTarget = event.target.closest("[data-item-id]");
    const itemId = dropTarget?.dataset?.itemId;
    if (actor.uuid === createdItem.parent?.uuid) {
      if (itemId === createdItem.id) return actor.sheet._onSortItem(event, createdItem);
      if (itemId !== itemExist.id) return actor.sheet._onSortItem(event, createdItem);
    }

    const newQuantity = itemExist.system.quantity + stacks;
    await itemExist.gmUpdate({["system.quantity"]: newQuantity});
    transfer = true; // If this update is being made in the same actor we always want to use transfer options
  }
  else {
    const itemData = createdItem.toObject();
    itemData.system.quantity = stacks;
    await DC20RpgItem.gmCreate(itemData, {parent: actor});  
  }

  // If transfer, remove original item or subtract charges
  const infiniteStock = createdItem.actor.system?.vendor?.infiniteStock;
  if (transfer && !infiniteStock) {
    if (stacks === quantity) await createdItem.gmDelete({transfer: true});
    else await createdItem.gmUpdate({["system.quantity"]: quantity - stacks});
  }
}
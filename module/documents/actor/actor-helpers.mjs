import { enrichRollMenuObject } from "../../dataModel/fields/rollMenu.mjs";
import { calculateMonsterDamage } from "../../dialogs/monster-creator.mjs";
import { SimplePopup } from "../../dialogs/simple-popup.mjs";
import { companionShare } from "../../helpers/actors/companion.mjs";
import { resetEnhancements } from "../../helpers/actors/rollsFromActor.mjs";
import { runTemporaryItemMacro } from "../../helpers/macros.mjs";
import { evaluateFormula } from "../../helpers/rolls.mjs";
import { generateKey, getValueFromPath, isParsableJson, isPath, roundFloat } from "../../helpers/utils.mjs";
import { SkillConfiguration } from "../../settings/skillConfig.mjs";
import { DC20RpgItem } from "../item.mjs";
import { Enhancement } from "../item/item-creators.mjs";

export function enrichWithHelpers(actor) {
  enrichRollMenuObject(actor);
  _enrichMultipleCheckPenaltyObject(actor);
  _enrichHeldActionObject(actor);
  _enrichMoveActionObject(actor);
  _enrichResourcesObject(actor);
  _enrichAttributesObject(actor);
  _enrichSkillsObject(actor);
  _enrichKeywordObject(actor);
  if (actor.system.equipmentSlots) {
    _enrichEquipmentSlots(actor);
  }
  if (actor.class) {
    _enrichClassObject(actor);
  }
  _enrichEnhancementsObject(actor);
  _enrichSpecialActions(actor);
  _enrichRefreshResourcesAndItems(actor);
  _enrichLeveling(actor);
}

//==================================//==================================
//                              RESOURCES                              =
//==================================//==================================
function _enrichResourcesObject(actor) {
  actor.resources = {};
  const keys = Object.keys(actor.system.resources);
  for (const key of keys) {
    switch (key) {
      case "custom": _enhanceCustomResources(actor); break;
      default: _enhanceResource(key, actor); break;
    }
  }

  actor.resources.createCustomResource = async (data, key) => await _createCustomResource(data, key, actor);
  actor.resources.removeCustomResource = async (key) => await _removeCustomResource(key, actor);
  actor.resources.hasResource = (key) => !!actor.resources[key];
  actor.resources.iterate = () => _iterateOverResources(actor);
}

//==================================
//    RESOURCE SPECIFIC METHODS    =
//==================================
function _enhanceResource(resourceKey, actor) {
  const original = getValueFromPath(actor, `system.resources.${resourceKey}`);
  const enhanced = foundry.utils.deepClone(original);

  enhanced.isCustom = resourceKey.includes("custom.");
  enhanced.key = enhanced.isCustom ? resourceKey.substr(7) : resourceKey;
  enhanced.fullKey = resourceKey;

  enhanced.regain = async (amount) => await _regainResource(amount, enhanced, actor);
  enhanced.canSpend = (amount) => _canSpendResource(amount, enhanced, actor);
  enhanced.spend = async (amount, allowNegatives) => await _spendResource(amount, enhanced, actor, allowNegatives);
  enhanced.checkAndSpend = (amount) => {
    if (enhanced.canSpend(amount)) {
      enhanced.spend(amount);
      return true;
    }
    return false;
  };

  actor.resources[enhanced.key] = enhanced;
}

function _enhanceCustomResources(actor) {
  const keys = Object.keys(actor.system.resources.custom);
  for (const key of keys) {
    const fullKey = `custom.${key}`;
    _enhanceResource(fullKey, actor, "value");

    actor.resources[key].changeIcon = () => {
      new FilePicker({
        type: "image",
        displayMode: "tiles",
        callback: (path) => {
          if (!path) return;
          actor.update({[`system.resources.${fullKey}.img`]: path});
        }
      }).render();
    }
  }
}

async function _regainResource(amount, resource, actor) {
  if (amount === "formula") amount = await _fromRegenerationFormula(resource, actor);
  if (amount === "max") amount = resource.max;
  if (amount === "half") amount = Math.ceil(resource.max/2);
  amount = parseInt(amount);
  if (amount <= 0) return;

  if (!["health", "ap"].includes(resource.key)) actor = actor.companionShareFor("resources");
  
  const valuePath = resource.key === "health" ? "current" : "value"; // For health we need to regain current hp as value is combination of both current + temporary
  const current = resource[valuePath];
  const max = resource.max;
  const newAmount = Math.min(current + amount, max);
  await actor.update({[`system.resources.${resource.fullKey}.${valuePath}`] : newAmount});
}

async function _fromRegenerationFormula(resource, actor) {
  const formula = resource.regenerationFormula;
  if (!formula) return resource.max;
  const rollData = await actor.getRollData();
  const roll = await evaluateFormula(formula, rollData, true);
  return roll.total;
}

async function _spendResource(amount, resource, actor, allowNegatives=false) {
  if (!amount) return;
  amount = parseInt(amount);
  if (amount === 0) return;

  if (_skipApOutsideOfCombat(resource.key, actor)) return;
  if (!["health", "ap"].includes(resource.key)) actor = actor.companionShareFor("resources");
  
  const current = resource.value;
  let newAmount = current - amount;
  if (!allowNegatives) newAmount = Math.max(newAmount, 0);
  await actor.update({[`system.resources.${resource.fullKey}.value`] : newAmount});
}

function _canSpendResource(amount, resource, actor) {
  if (!amount) return true;
  amount = parseInt(amount);
  if (amount <= 0) return true;

  if (!["health", "ap"].includes(resource.key)) actor = actor.companionShareFor("resources");

  const current = resource.value;
  const newAmount = current - amount;
  if (newAmount < 0) {
    ui.notifications.error(`Cannot subract ${amount} ${resource.label} from ${actor.name}. Not enough ${resource.label} (Current amount: ${current}).`);
    return false;
  }

  // Resource spend limit - TODO in the future
  if (resource.key === "ap") {
    const spendLimit = actor.system.globalModifier.prevent.goUnderAP;
    if (newAmount < spendLimit) {
      if (spendLimit >= resource.max) ui.notifications.error(`You cannot spend AP`);
      else ui.notifications.error(`You cannot go under ${spendLimit} AP`);
      return false;
    }
  }
  return true;
}

function _skipApOutsideOfCombat(key, actor) {
  if (key !== "ap") return false;

  const spendApOutsideOfCombat = game.settings.get("dc20rpg", "spendApOutsideOfCombat");
  if (spendApOutsideOfCombat) return false;

  return !actor.inActiveCombat;
}

//==================================
//    RESOURCES UTILS COLLECTION   =
//==================================
async function _createCustomResource(data={}, key, actor) {
  const resourceKey = key || generateKey();
  // TODO: should we scan all keys active on actor and forbid all
  const forbidenKeys = ["ap", "mana", "stamina", "restPoints", "health"]; 
  if (forbidenKeys.includes(key)) {
    ui.notifications.warn(`Forbidden resource key: '${key}', use different one!`);
    return;
  }

  const newResource = {
    label: "New Resource",
    img: "icons/svg/item-bag.svg",
    value: 0,
    maxFormula: null,
    max: 0,
    refresh: {},
    ...data
  }
  await actor.update({[`system.resources.custom.${resourceKey}`] : newResource});
}

async function _removeCustomResource(key, actor) {
  await actor.update({[`system.resources.custom.${key}`]: new foundry.data.operators.ForcedDeletion()});
}

function _iterateOverResources(actor) {
  return Object.values(actor.resources).filter(res => res.key);
}

//==================================//==================================
//                              ATTRIBUTES                             =
//==================================//==================================
function _enrichAttributesObject(actor) {
  actor.attributes = {};

  for (const [key, original] of Object.entries(actor.system.attributes)) {
    const attribute = foundry.utils.deepClone(original);
    attribute.key = key;

    attribute.rollCheck = async (options, details) => await actor.roll(key, "check", options, details);
    attribute.rollSave = async (options, details) => await actor.roll(key, "save", options, details);
    
    attribute.increase = async () => await _increaseAttribute(key, actor);
    attribute.decrease = async () => await _decreaseAttribute(key, actor);
    
    attribute.saveIncrease = async () => await _increaseSave(key, actor);
    attribute.saveDecrease = async () => await _decreaseSave(key, actor);

    actor.attributes[key] = attribute;
  }
}

async function _increaseAttribute(key, actor) {
  const maxBonus = actor.system.attributeLimitBonus || 0;
  const level = actor.system.details.level;
  const upperLimit = 3 + Math.floor(level/5) + maxBonus;
  const value = actor.system.attributes[key].current;
  const newValue = Math.min(upperLimit, value + 1);
	await actor.update({[`system.attributes.${key}.current`]: newValue});
}

async function _decreaseAttribute(key, actor) {
  const value = actor.system.attributes[key].current;
  const newValue = Math.max(-2, value - 1);
	await actor.update({[`system.attributes.${key}.current`]: newValue});
}

async function _increaseSave(key, actor) {
  const value = actor.system.attributes[key].bonuses.points;
  const newValue = Math.min(3, value + 1);
  await actor.update({[`system.attributes.${key}.bonuses.points`]: newValue});
}

async function _decreaseSave(key, actor) {
  const value = actor.system.attributes[key].bonuses.points;
  const newValue = Math.max(0, value - 1);
  await actor.update({[`system.attributes.${key}.bonuses.points`]: newValue});
}

//==================================//==================================
//                          SKILLS AND LANGUAGES                       =
//==================================//==================================
function _enrichSkillsObject(actor) {
  actor.skillAndLanguage = {};

  actor.skillAndLanguage.refreshAll = async () => await _refreshAll(actor);
  actor.skillAndLanguage.addCustom = async (type) => await _addCustom(type, actor);
  actor.skillAndLanguage.removeCustom = async (key, type) => await _removeCustom(key, type, actor);
  actor.skillAndLanguage.convertPoints = async (from, to, opperation, rate) => await _convertPoints(from, to, opperation, rate, actor);

  _enhanceSkills(actor);
  _enhanceLanguages(actor);
}

//==================================
//      SKILL UTILS COLLECTION     =
//==================================
async function _refreshAll(actor) {
  const skillStore = game.settings.get("dc20rpg", "skillStore");
  const skills = actor.system.skills;
  const trades = actor.system.trades;
  const languages = actor.system.languages;

  const updateData = {
    skills: {},
    languages: {},
    trades: {}
  }

  // Remove
  Object.keys(skills).filter(key => !skillStore.skills[key] && !skills[key].custom).forEach(key => updateData.skills[key] = new foundry.data.operators.ForcedDeletion());
  Object.keys(languages).filter(key => !skillStore.languages[key] && !languages[key].custom).forEach(key => updateData.languages[key] = new foundry.data.operators.ForcedDeletion());
  if (trades) Object.keys(trades).filter(key => !skillStore.trades[key] && !trades[key].custom).forEach(key => updateData.trades[key] = new foundry.data.operators.ForcedDeletion());

  // Add or Modify
  Object.keys(skillStore.skills).forEach(key => {
    if (!skills[key]) updateData.skills[key] = skillStore.skills[key];
    else {
      const store = skillStore.skills[key];
      updateData.skills[key] = {
        label: store.label,
        baseAttribute: store.baseAttribute,
        attributes: store.attributes
      }
    }
  });
  Object.keys(skillStore.skills).forEach(key => {
    if (!languages[key]) updateData.languages[key] = skillStore.languages[key];
    else {
      const store = skillStore.trades[key];
      updateData.trades[key] = {  
        label: store.label,
        category: store.category
      }
    }
  });
  if (trades) {
    Object.keys(skillStore.trades).forEach(key => {
      if (!trades[key]) updateData.trades[key] = skillStore.trades[key];
      else {
        const store = skillStore.trades[key];
        updateData.trades[key] = {
          label: store.label,
          baseAttribute: store.baseAttribute,
          attributes: store.attributes
        }
      }
    });
  }

  // Update actor
  await actor.update({["system"]: updateData});
}

async function _addCustom(type, actor) {
  const key = `s${generateKey()}`;
  const object = type === "languages" ? SkillConfiguration.lang("mortal", "New Language") : SkillConfiguration.skill("mig", "New Skill");
  object.custom = true;
  actor.update({[`system.${type}.${key}`]: object});
}

async function _removeCustom(key, type, actor) {
  actor.update({[`system.${type}.${key}`]: new foundry.data.operators.ForcedDeletion()});
}

async function _convertPoints(from, to, opertaion, rate, actor) {
  const skillFrom = actor.system.skillPoints[from];
  const skillTo = actor.system.skillPoints[to];
  
  if (opertaion === "convert") {
    const updateData = {
      [`system.skillPoints.${from}.converted`]: skillFrom.converted + 1,
      [`system.skillPoints.${to}.extra`]: skillTo.extra + parseInt(rate)
    }
    await actor.update(updateData);
  }
  if (opertaion === "revert") {
    const newExtra = skillFrom.extra - parseInt(rate);
    if (newExtra < 0) {
      ui.notifications.error("Cannot revert more points!");
      return;
    }
    const updateData = {
      [`system.skillPoints.${from}.extra`]: newExtra,
      [`system.skillPoints.${to}.converted`]: skillTo.converted - 1 
    }
    await actor.update(updateData);
  }
}

//==================================
//      SKILL SPECIFIC METHODS     =
//==================================
function _enhanceSkills(actor) {
  actor.skillAndLanguage.skills = {};
  for (const [key, skill] of Object.entries(actor.system.skills)) {
    _enhanceSkill(skill, key, "skills", actor);
  }

  if (!actor.system.trades) return;
  actor.skillAndLanguage.trades = {};
  for (const [key, skill] of Object.entries(actor.system.trades)) {
    _enhanceSkill(skill, key, "trades", actor);
  }
}

function _enhanceSkill(original, key, type, actor) {
  const skill = foundry.utils.deepClone(original);
  skill.key = key;
  skill.type = type;

  skill.rollCheck = async (options, details) => await actor.roll(skill.key, "check", options, details);
  skill.masteryUp = async () => await _toggleSkillMastery(skill, true, actor);
  skill.masteryDown = async () => await _toggleSkillMastery(skill, false, actor);
  skill.expertiseToggle = async () => await _toggleExpertise(skill, actor);

  if (skill.custom) skill.delete = async () => await _removeCustom(key, type, actor);

  actor.skillAndLanguage[type][key] = skill;
}

async function _toggleSkillMastery(skill, up, actor) {
  let limit = skill.masteryLimit;
  let value = skill.mastery;
  // Real value and mastery limit is 1 less because we increase that value with expertise during calculation process
  if (skill.expertiseIncrease) {
    value--;
    limit--;
  }
  await actor.update({[`system.${skill.type}.${skill.key}.mastery`] : _masterySwitch(value, up, limit)});
}

async function _toggleExpertise(skill, actor) {
  const manual = new Set(actor.system.expertise.manual);
  const automated = new Set(actor.system.expertise.automated);

  if (manual.has(skill.key)) {
    if (skill.masteryLimit === skill.mastery) await skill.masteryDown();
    manual.delete(skill.key);
  }
  else if (automated.has(skill.key)) {
    ui.notifications.warn("You already have expertise in that skill!");
    return;
  }
  else {
    manual.add(skill.key);
  }
  await actor.update({["system.expertise.manual"]: manual});
}

//==================================
//    LANGUAGE SPECIFIC METHODS    =
//==================================
function _enhanceLanguages(actor) {
  actor.skillAndLanguage.languages = {};
  for (const [key, original] of Object.entries(actor.system.languages)) {
    const language = foundry.utils.deepClone(original);
    language.key = key;
 
    language.rollCheck = async (options, details) => await _onLanguageCheck(key, options, details, actor);
    language.masteryUp = async () => await _toggleLanguageMastery(language, true, actor);
    language.masteryDown = async () => await _toggleLanguageMastery(language, false, actor);

    actor.skillAndLanguage.languages[key] = language;
  }
}

async function _toggleLanguageMastery(language, up, actor) {
  await actor.update({[`system.languages.${language.key}.mastery`] : _masterySwitch(language.mastery, up, 2)});
}

function _masterySwitch(current, up, limit) {
  if (up) {
    const newValue = current + 1;
    return newValue > limit ? 0 : newValue;
  }
  else {
    const newValue = current - 1;
    return newValue < 0 ? limit : newValue;
  }
}

async function _onLanguageCheck(key, options, details, actor) {
  const rollTitle = `${CONFIG.DC20RPG.languages[key]} Check`;
  const customLabel = "Language Check";
  return await actor.roll("language", "check", {rollTitle: rollTitle, customLabel: customLabel, ...options}, details);
}

//==================================//==================================
//                            EQUIPMENT SLOTS                          =
//==================================//==================================
function _enrichEquipmentSlots(actor) {
  const equipmentSlots = {};

  for (const [category, slots] of Object.entries(actor.system.equipmentSlots)) {
    equipmentSlots[category] = {
      addSlot: async (key=generateKey(), data={}) => await _addNewSlot(category, data, key, actor),
      freeSlot: () => _getFreeSlot(category, actor),
      getItemsForSlot: () => _getItemsForSlot(category, actor),
      slots: {}
    };
    
    for (const [key, original] of Object.entries(slots)) {
      const slot = foundry.utils.deepClone(original);
      slot.category = category;
      slot.key = key;

      _enrichSlot(actor, slot);
      equipmentSlots[category].slots[key] = slot;
    }
  }

  actor.equipmentSlots = equipmentSlots;
}

//==================================
//     CATEGORY SPECIFIC METHODS   =
//==================================
async function _addNewSlot(category, data, key, actor) {
  await actor.update({[`system.equipmentSlots.${category}.${key}`]: {
    slotName: data.name || _defaultNamePerCategory(category),
    slotIcon: data.icon || _defaultIconPerCategory(category)
  }});
}

function _defaultNamePerCategory(category) {
  switch (category) {
    case "weapon":    return "dc20rpg.sheet.equipmentSlot.weapon";
    case "head":      return "dc20rpg.sheet.equipmentSlot.head";
    case "neck":      return "dc20rpg.sheet.equipmentSlot.neck";
    case "mantle":    return "dc20rpg.sheet.equipmentSlot.mantle";
    case "body":      return "dc20rpg.sheet.equipmentSlot.body";
    case "waist":     return "dc20rpg.sheet.equipmentSlot.waist";
    case "hand":      return "dc20rpg.sheet.equipmentSlot.hand";
    case "ring":      return "dc20rpg.sheet.equipmentSlot.ring";
    case "feet":      return "dc20rpg.sheet.equipmentSlot.feet";
    case "trinket":   return "dc20rpg.sheet.equipmentSlot.trinket";
    default:          return "dc20rpg.sheet.equipmentSlot.eq";
  }
}

function _defaultIconPerCategory(category) {
  switch (category) {
    case "weapon":    return "icons/skills/melee/unarmed-punch-fist.webp";
    case "head":      return "icons/equipment/head/cap-steel.webp";
    case "neck":      return "icons/equipment/neck/amulet-simple-rough-teal.webp";
    case "mantle":    return "icons/equipment/back/mantle-collared-white.webp";
    case "body":      return "icons/equipment/chest/breastplate-layered-leather-brown-silver.webp";
    case "waist":     return "icons/equipment/waist/belt-bukle-square-leather.webp";
    case "hand":      return "icons/equipment/hand/glove-studded-leather-yellow.webp";
    case "ring":      return "icons/equipment/finger/ring-faceted-grey.webp";
    case "feet":      return "icons/equipment/feet/boots-collared-green.webp";
    case "trinket":   return "icons/containers/bags/sack-worn-brown.webp";
    default:          return "icons/skills/melee/unarmed-punch-fist.webp";
  }
}

function _getFreeSlot(category, actor) {
  const categorySlots = Object.values(actor.equipmentSlots[category].slots);
  for (const slot of categorySlots) {
    if (!slot.isEquipped) return slot;
  }
  return categorySlots[0];
}

function _getItemsForSlot(category, actor) {
  return actor.items.filter(item => item.system.statuses?.slotLink?.predefined === category);
}

//==================================
//      SLOT SPECIFIC METHODS      =
//==================================
function _enrichSlot(actor, slot) {
  slot.isEquipped = !!slot.itemId;
  slot.equip = async (item) => await _equipSlot(item, slot, actor);
  slot.unequip = async () => await _unequipSlot(slot, actor);
  slot.delete = async () => await _deleteSlot(slot, actor);
}

async function _equipSlot(item, slot, actor) {
  if (!item.system.inventory) return;
  if (slot.isEquipped) await _unequipSlot(slot, actor);
  if (item.equipped) await item.equip({forceUneqip: true});

  // Cumbersome: It takes 1 AP to draw, stow, or pick up this Weapon.
  if (item.system.properties?.cumbersome?.active) {
    if (!actor.resources.ap.checkAndSpend(1)) return;
  }

  const fields = {on: true, off: false, equipping: true, stateChange: {prevent: false}};
  await runTemporaryItemMacro(item, "onItemToggle", actor, fields);
  if (fields.stateChange.prevent) return;

  const path = `system.equipmentSlots.${slot.category}.${slot.key}`;
  await actor.update({
    [`${path}.itemId`]: item.id,
    [`${path}.itemName`]: item.name,
    [`${path}.itemImg`]: item.img,
  });
  await item.update({
    ["system.statuses.equipped"]: true,
    ["system.statuses.slotLink.category"]: slot.category,
    ["system.statuses.slotLink.key"]: slot.key
  });
}

async function _unequipSlot(slot, actor) {
  const item = actor.items.get(slot.itemId);
  if (!item) return;

  // Cumbersome: It takes 1 AP to draw, stow, or pick up this Weapon.
  if (item.system.properties?.cumbersome?.active) {
    if (!actor.resources.ap.checkAndSpend(1)) return;
  }
  // Reload: Weapon gets unloaded when you take it of
  if (item.system.properties?.reload?.active) {
    await item.reloadable.unload();
  }


  const fields = {on: false, off: true, equipping: true, stateChange: {prevent: false}};
  await runTemporaryItemMacro(item, "onItemToggle", actor, fields);
  if (fields.stateChange.prevent) return;

  const path = `system.equipmentSlots.${slot.category}.${slot.key}`;
  await actor.update({
    [`${path}.itemId`]: new foundry.data.operators.ForcedDeletion(),
    [`${path}.itemName`]: new foundry.data.operators.ForcedDeletion(),
    [`${path}.itemImg`]: new foundry.data.operators.ForcedDeletion(),
  });
  await item.update({
    ["system.statuses.equipped"]: false,
    ["system.statuses.slotLink.category"]: "",
    ["system.statuses.slotLink.key"]: ""
  });
}

async function _deleteSlot(slot, actor) {
  if (slot.isEquipped) await _unequipSlot(slot, actor);
  await actor.update({[`system.equipmentSlots.${slot.category}.${slot.key}`]: new foundry.data.operators.ForcedDeletion()});
}

//==================================//==================================
//                    MULTIPLE CHECK/HELP PENALTY                      =
//==================================//==================================
function _enrichMultipleCheckPenaltyObject(actor) {
  actor.mcp = {
    apply: async (checkKey) => await _applyMCP(checkKey, actor),
    clear: async () => await _clearMCP(actor),
    getValueFor: (checkKey) => _mcpValue(checkKey, actor)
  };
}

async function _applyMCP(checkKey, actor) {
  if (!checkKey) return;
  if (companionShare(actor, "mcp")) {
    return actor.companionOwner.mcp.apply(checkKey);
  }

  if (actor.myTurnActive || checkKey === "help") {
    const mcp = actor.system.mcp;
    mcp.push(checkKey);
    await actor.update({["system.mcp"]: mcp});
  }
}

async function _clearMCP(actor) {
  await actor.update({["system.mcp"]: []});
}

function _mcpValue(checkKey, actor) {
  if (!checkKey) return 0;

  if (companionShare(actor, "mcp")) {
    return actor.companionOwner.mcp.getValueFor(checkKey);
  }

  const mcp = actor.system.mcp;
  return mcp.filter(penalty => penalty === checkKey).length;
}

//==================================//==================================
//                             HELD ACTION                             =
//==================================//==================================
function _enrichHeldActionObject(actor) {
  const itemData = actor.system.heldAction;
  actor.heldAction = {
    isHeld: !!itemData?._id,
    itemData: itemData,
    mcp: itemData?.flags?.dc20rpg?.heldActionMcp || [],
    hold: async (item) => await _holdAction(item, actor),
    trigger: async () => await _triggerHeldAction(actor),
    clear: async () => await _clearHeldAction(actor),
    saveMcpState: async () => await _saveMcpState(actor)
  }
}

async function _holdAction(item, actor) {
  await _clearHeldAction(actor);
  const cost = item.use.collectUseCost();
  if (!actor.resources.ap.checkAndSpend(cost.resources.ap)) return;

  // Prepare held action data
  const itemData = item.toObject(false);
  delete cost.resources.ap;
  itemData.flags.dc20rpg.isHeldAction = true;
  itemData.flags.dc20rpg.heldActionCost = cost;
  itemData.flags.dc20rpg.heldActionMcp = actor.system.mcp;
  const enhancements = {};
  item.allEnhancements.entries()
        .filter(([key, enh]) => enh.active)
        .forEach(([key, enh]) => {
          enhancements[key] = foundry.utils.deepClone(enh);
          enhancements[key].preventModification = true;
        });
  itemData.system.enhancements = enhancements;

  await actor.update({["system.heldAction"]: itemData});
  await resetEnhancements(item, actor);
  await item.system.rollMenu.clear();
}

async function _triggerHeldAction(actor) {
  if (!actor.heldAction.isHeld) return;
  const item = await DC20RpgItem.create(actor.heldAction.itemData, {parent: actor});
  if (!item) return;

  const result = await item.roll({heldAction: true});
  await item.delete();
  if (!result) return;
  await _clearHeldAction(actor);
  return result;
}

async function _clearHeldAction(actor) {
  if (actor.heldAction.isHeld) await actor.update({["system.heldAction"]: new foundry.data.operators.ForcedReplacement({})});
}

async function _saveMcpState(actor) {
  if (actor.heldAction.isHeld) await actor.update({["system.heldAction.flags.dc20rpg.heldActionMcp"]: actor.system.mcp});
}

//==================================//==================================
//                             MOVE ACTION                             =
//==================================//==================================
function _enrichMoveActionObject(actor) {
  actor.move = {
    moveAction: async (options={}) => await _moveAction(actor, options),
    clear: async () => await _clear(actor),
    spendMovePoints: async (moveCost) => await _spendMovePoints(actor, moveCost),
    spendMoreApOnMovement: async (missingMovePoints, selectedMovement) => await _spendMoreApOnMovement(actor, missingMovePoints, selectedMovement),
    startingMovement: async () => await _startingMovement(actor)
  }
}

/**
 * Performs a move action for the actor. 
 * "options" - all are optional: {
 *  "movePoints": String - specific number of move points gained
 *  "moveType": String - specific movement type (ex. ground)
 * }
 */
async function _moveAction(actor, options={}) {
  const movePointsUseOption = game.settings.get("dc20rpg", "useMovementPoints");
  if (movePointsUseOption === "never") return; // We dont care about move points
  
  let movePoints = options.movePoints;
  if (!movePoints) {
    let moveKey = options.moveType;
    if (!moveKey) {
      moveKey = await _fromAvailableMovement(actor);
    }
    if (moveKey === "token") {
      moveKey = _fromTokenMovement(actor);
    }
    movePoints = actor.system.movement[moveKey].current;
  }

  if (options.half) {
    movePoints = Math.ceil(movePoints/2);
  }

  const bonusMovePoints = options.bonusMove || 0;
  const currentMovePoints = actor.system.movePoints || 0;
  const newMovePoints = currentMovePoints + movePoints + bonusMovePoints;
  await actor.update({["system.movePoints"]: newMovePoints});
}
async function _fromAvailableMovement(actor) {
  const options = {};
  for (const [key, movement] of (Object.entries(actor.system.movement))) {
    if (movement.current > 0) options[key] = movement.label;
  }

  const keys = Object.keys(options)
  if (keys.length === 0) return "ground";
  if (keys.length === 1) return keys[0];

  let moveKey = await SimplePopup.open("input", {
    header: game.i18n.localize("dc20rpg.dialog.movementType.title"),
    inputs: [{
      type: "select",
      options: options,
      preselected: "ground"
    }]
  });
  return moveKey || "ground"; // Fallback
}
function _fromTokenMovement(actor) {
  const token = actor.getActiveTokens()[0];
  if (!token) return "ground";
  return token.document.movementAction;
}

async function _clear(actor) {
  await actor.update({["system.movePoints"]: 0});
}

async function _spendMovePoints(actor, moveCost) {   
  const movePoints = actor.system.movePoints;
  const newMovePoints = movePoints - moveCost;
  if (newMovePoints < -0.1) return Math.abs(newMovePoints);

  await actor.update({["system.movePoints"]: roundFloat(newMovePoints)});
  return true;
}

async function _spendMoreApOnMovement(actor, missingMovePoints, selectedMovement="ground") {
  const spendExtraAP = game.settings.get("dc20rpg","spendMoreApOnMovePoints");
  if (spendExtraAP === "never") return missingMovePoints;

  const movePoints = actor.system.movement[selectedMovement].current;
  if (movePoints <= 0) return missingMovePoints; // We need to avoid infinite loops

  let apSpend = 0;
  let movePointsGained = 0;
  while ((missingMovePoints - movePointsGained) > 0) {
    apSpend++;
    movePointsGained += movePoints;
  }
  const movePointsLeft = Math.abs(missingMovePoints - movePointsGained);
  let proceed = true;
  if (spendExtraAP === "ask") proceed = await SimplePopup.confirm(`You need to spend ${apSpend} AP to make this move. After that you will have ${roundFloat(movePointsLeft)} Move Points left. Proceed?`);
  if (proceed && actor.resources.ap.checkAndSpend(apSpend)) {
    await actor.update({["system.movePoints"]: roundFloat(movePointsLeft)});
    return true;
  }
  return missingMovePoints;
}

async function _startingMovement(actor) {
  await actor.update({["system.movePoints"]: actor.system.startingMovement.value});
}

//==================================//==================================
//                            KEYWORD SYSTEM                           =
//==================================//==================================
function _enrichKeywordObject(actor) {
  actor.keywords = {
    add: async (data, item) => await _createKeyword(data, item, actor),
    has: (keyword) => actor.keywords.entries.has(keyword),
    get: (keyword) => actor.keywords.entries.get(keyword),
    entries: new Map()
  }

  for (const original of Object.values(actor.system.keywords)) {
    const keyword = foundry.utils.deepClone(original);
    const key = keyword.key;
    keyword.delete = async () => await actor.update({[`system.keywords.${key}`]: new foundry.data.operators.ForcedDeletion()});
    keyword.update = async (value=null, forceUpdate=false) => await _updateKeyword(keyword, value, forceUpdate, actor)
    keyword.addItem = async (item) => await actor.update({[`system.keywords.${key}.updateItems.${item.id}`]: item.name});
    keyword.removeItem = async (itemId) => await _removeItemFromKeyword(itemId, keyword, actor);
    actor.keywords.entries.set(key, keyword);
  }
}

async function _createKeyword(data, item, actor) {
  if (actor.keywords.has(data.key)) {
    let keyword = actor.keywords.get(data.key);
    if (item) {
      await keyword.addItem(item);
      keyword = actor.keywords.get(data.key); // Refresh list
      await keyword.update(keyword.value);
    }
  }
  else {
    data.updateItems = {};
    if (item) data.updateItems[item.id] = item.name;
    await actor.update({[`system.keywords.${data.key}`]: data});
    const keyword = actor.keywords.get(data.key);
    await keyword.update(keyword.value);
  }
}

async function _updateKeyword(keyword, value, forceUpdate, actor) {
  let oldValue = keyword.value;
  if (value == null) {
    if (forceUpdate || keyword.value == null) {
      let options = null;
      if (isParsableJson(keyword.selectOptions)) options = JSON.parse(keyword.selectOptions);
      if (isPath(keyword.selectOptions)) options = getValueFromPath(window, keyword.selectOptions);
      value = keyword.selectOptions && options ? await SimplePopup.select(keyword.message, options) : await SimplePopup.input(keyword.message);
    }
    else {
      value = keyword.value;
    }
  }
  if (value == null) return;

  for (const itemId of Object.keys(keyword.updateItems)) {
    const item = actor.items.get(itemId);
    if (item) await item.callMacro("onKeywordUpdate", {keyword: keyword, newValue: value, oldValue: oldValue})
  }
  await actor.update({[`system.keywords.${keyword.key}.value`]: value});
}

async function _removeItemFromKeyword(itemId, keyword, actor) {
  // Delete keyword if that is the last key
  if (Object.keys(keyword.updateItems).length === 1 && keyword.updateItems[itemId]) {
    await keyword.delete()
  } 
  // In other case only remove the item
  else {
    await actor.update({[`system.keywords.${keyword.key}.updateItems.${itemId}`]: new foundry.data.operators.ForcedDeletion()});
  }
}

//==================================//==================================
//                       LEVELS AND ADVANCEMENT                        =
//==================================//==================================
function _enrichLeveling(actor) {
  if (actor.type === "npc") {
    actor.monsterConfig = {
      scaleToLevel: async () => await _monsterLevelScaling(actor),
      addReactionPoints: async () => await _addReactionPoints(actor),
      removeReactionPoints: async () => await _removeReactionPoints(actor),
    };
  }
}

async function _monsterLevelScaling(actor) {
  const config = CONFIG.DC20RPG.MONSTERS;
  const hpMod = actor.system.scaling.baseTraits.maxHpModifier;
  const flatHpModifier = actor.system.scaling.baseTraits.flatHpModifier;
  const dmgMod = actor.system.scaling.baseTraits.damageModifier;
  const tier = actor.system.scaling.tier;
  const rank = actor.system.scaling.rank;
  const level = actor.system.details.level;

  // Calculate Max HP
  const avgHP = config.AVERAGE_HP[level+1];
  let multiplier = hpMod || 1;
  if      (rank === "legendary") multiplier *= 4;
  else if (rank === "epic")      multiplier *= 2;
  else if (rank === "minion")    multiplier *= 0.5;
  const maxHp = Math.ceil(avgHP * multiplier) + flatHpModifier;

  // Calculate Damage
  const [finalDmg, impact, reduceAP] = calculateMonsterDamage(tier, level, dmgMod);
  const maxAp = reduceAP ? 2 : 4;

  // Calculate Healing - there is flat value for now (1.5 * avgDmg) - maybe it will get some more changes in the future
  const avgDmg = config.AVERAGE_DAMAGE[tier][level+1];
  const finalHealing = Math.ceil(avgDmg * 1.5);

  await actor.update({
    system: {
      resources: {
        health: {max: maxHp},
        ap: {max: maxAp}
      },
      scaling: {
        maxHp: maxHp, 
        damage: finalDmg, 
        healing: finalHealing,
        impact: impact
      }
    }
  })
}

async function _removeReactionPoints(actor) {
  const reactionPoints = actor.getItemByKey("reactionPoints");
  if (reactionPoints) await reactionPoints.gmDelete();
}

async function _addReactionPoints(actor) {
  if (actor.getItemByKey("reactionPoints")) return; // Skip if has RP already

  const REACTION_POINTS_UUID = CONFIG.DC20RPG.SYSTEM_CONSTANTS.reactionPoints;
  const reactionPoints = await fromUuid(REACTION_POINTS_UUID);
  if (!reactionPoints) {
    ui.notifications.error(`'Reaction Points' item is missing from the system compendium, cannot find it under the UUID: "${REACTION_POINTS_UUID}"`)
    return;
  }
  await DC20RpgItem.gmCreate(reactionPoints.toObject(), {parent: actor});
}

function _enrichClassObject(actor) {
  actor.class.addSpellSource = async (source) => await _addToSpellList(actor.class, "spellSource", source);
  actor.class.removeSpellSource = async (source) => await _removeFromSpellList(actor.class, "spellSource", source);
  actor.class.addSpellSchool = async (school) => await _addToSpellList(actor.class, "spellSchool", school);
  actor.class.removeSpellSchool = async (school) => await _removeFromSpellList(actor.class, "spellSchool", school); 
  actor.class.addSpellTag = async (tag) => await _addToSpellList(actor.class, "spellTags", tag);
  actor.class.removeSpellTag = async (tag) => await _removeFromSpellList(actor.class, "spellTags", tag);
  actor.class.addClassSpellList = async (classKey) => {};
}

async function _addToSpellList(clazz, type, key) {
  const value = type === "spellTags" ? CONFIG.DC20RPG.DROPDOWN_DATA.spellTags[key] : true;
  await clazz.update({[`system.filters.${type}.${key}`]: value});
}

async function _removeFromSpellList(clazz, type, key) {
  const value = type === "spellTags" ? new foundry.data.operators.ForcedDeletion() : false;
  await clazz.update({[`system.filters.${type}.${key}`]: value});
}

//==================================//==================================
//                           SPECIAL ACTIONS                           =
//==================================//==================================
function _enrichSpecialActions(actor) {
  actor.help = {
    grantDice: async (helpData, targets) => await _grantDice(actor, helpData, targets),
    hasDice: (key) => _hasDice(key, actor),
    getDice: (key) => _getDice(key, actor),
    prepare: async (helpData) => await _prepareHelp(actor, helpData),
    clear: async (key, duration) => await _clearHelp(actor, key, duration),
    getHelpForCheck: (check, save=false) => _getHelpForCheck(actor, check, save)
  }
}

//==================================
//           HELP ACTION           =
//==================================
async function _grantDice(actor, helpData={}, targets) {
  if (!_hasTargets(targets)) targets = [...game.user.targets];
  if (!_hasTargets(targets)) targets = await PDE.TokenSelector.open([], {customMessage: 'Select your help Target'});
  if (!_hasTargets(targets)) {
    ui.notifications.warn("You need to choose the target that you want to help.")
    return;
  }

  let selected = helpData.check;
  if (!selected) {
    const options = _addSaves({...CONFIG.DC20RPG.ROLL_KEYS.allChecks});
    selected = await SimplePopup.select("Select Check you want to help with", options);
  }
  if (!selected) return;

  const [check, save] = selected.split("#");
  helpData.helper = actor;
  helpData.check = check;
  helpData.save = !!save;
  for (const token of targets) {
    const target = token.actor;
    await target.help.prepare(helpData);
  }
}

function _addSaves(options) {
  for (const [key, label] of Object.entries(CONFIG.DC20RPG.ROLL_KEYS.saveTypes)) {
    options[`${key}#save`] = label;
  }
  return options;
}

function _hasTargets(targets) {
  return targets && targets.length !== 0;
}

async function _prepareHelp(actor, helpData={}) {
  const dice = _getValidatedHelpData(helpData, actor);
  if (!dice) return;

  const formula = `d${dice}`;
  const save = helpData.save || false;
  const duration = helpData.duration || "round";
  const check = helpData.check;
  const icon = `fa-dice-d${dice}`;
  const helpObject = {
    save: save,
    check: check,
    formula: formula,
    value: dice,
    duration: duration,
    icon: icon,
    tooltip: _helpDiceTooltip(formula, check, duration, helpData.helper, save),
    ignoreOnePerSourceLimit: !!helpData.ignoreOnePerSourceLimit
  }
  if (helpData.helper) helpObject.source = helpData.helper.uuid;

  const key = helpData.ignoreDiceLimit ? generateKey() : formula;
  await actor.gmUpdate({[`system.help.active.${key}`]: helpObject});
}

function _getValidatedHelpData(helpData, actor) {
  const helper = helpData.helper;

  // Check Key
  if (!helpData.check) {
    ui.notifications.error("You need to specify the check type.");
    return;
  }

  // Dice Value
  let dice = helpData.dice || helper?.system?.help?.maxDice;
  if (!dice) {
    ui.notifications.error("You need to provide dice type or an actor that makes the help action.");
    return;
  }
  if (!helpData.ignoreDiceLimit) {
    while (actor.help.hasDice(`d${dice}`) || dice < 4) {
      if (dice < 4) {
        ui.notifications.error("All available help dice slots were taken.");
        return;
      }
      dice -= 2;
    }
  }

  return dice;
}

function _getDice(key, actor) {
  return actor.system.help.active[key];
}

function _hasDice(key, actor) {
  return !!_getDice(key, actor);
}

function _getHelpForCheck(actor, check, save) {
  return Object.entries(actor.system.help.active)
          .filter(([key, dice]) => dice.check === check && dice.save == save)
          .map(([key, dice]) => {
            dice.key = key;
            return dice;
          });
}

async function _clearHelp(actor, key, duration="round") {
  if (key) {
    await actor.update({[`system.help.active.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  else {
    for (const [key, help] of Object.entries(actor.system.help.active)) {
      if (help.duration === duration) await actor.update({[`system.help.active.${key}`]: new foundry.data.operators.ForcedDeletion()})
    }
  }
}

function _helpDiceTooltip(formula, check, time, helper, isSave) {
  const title = isSave ? CONFIG.DC20RPG.ROLL_KEYS.saveTypes[check] : CONFIG.DC20RPG.ROLL_KEYS.allChecks[check];
  const header = `${game.i18n.localize("dc20rpg.sheet.help.helpDice")} (${formula})`
  const duration = `<i class='fa-solid fa-stopwatch'></i> ${game.i18n.localize("dc20rpg.sheet.help.duration")}: ${game.i18n.localize(`dc20rpg.help.${time}`)}`;
  const roll = `<i class="fa-solid fa-dice"></i> ${game.i18n.localize("dc20rpg.sheet.help.check")}: ${title}`;
  const source = `<i class="fa-solid fa-handshake-angle"></i> ${game.i18n.localize("dc20rpg.sheet.help.source")}: ${helper?.name || "???"}`
  return `<h4 class='margin-top-5'>${header}</h4> <div class='middle-section'><p>${roll}</p><p>${duration}</p><p>${source}</p></div><hr/>${game.i18n.localize("dc20rpg.sheet.help.tip")}`;
} 

//===================================
//            MOVE ACTION           =
//===================================


//===================================
//            HELD ACTION           =
//===================================



//==================================//==================================
//                       REFRESH RESOURCES/ITEMS                       =
//==================================//==================================
function _enrichRefreshResourcesAndItems(actor) {
  actor.refresh = {
    on: async (refreshType, options) => await _refreshOn(refreshType, actor, options)
  }
}

async function _refreshOn(refreshType, actor, options={}) {
  await _refreshResources(refreshType, actor, options.restHistory);

  const items = actor.items.filter(item => item.system.usable);
  for (const item of items) {
    await _refreshItem(refreshType, item);
  }
}

async function _refreshResources(refreshType, actor, restHistory) {
  for (const resource of actor.resources.iterate()) {
    if (!resource.refresh[refreshType]) continue;

    let regainType = refreshType === "halfOnShort" ? "half" : "max";
    if (resource.key === "restPoints" && regainType === "max") {
      regainType = "formula";
    }

    const oldValue = resource.value;
    await resource.regain(regainType);

    if (restHistory) {
      const newValue = this.actor.resources[resource.key].value;
      restHistory.resources[resource.key] = newValue - oldValue;
    }
  }

  if (refreshType === "roundEnd") {
    const stamina = actor.resources.stamina;
    if (stamina?.max > 0) stamina.regain("half");
  }
}

async function _refreshItem(refreshType, item) {
  if (!item.system.usable) return;

  // Reset charges
  if (item.use.hasCharges) {
    const refreshOn = item.system.costs.charges?.refresh || {};
    if (refreshOn[refreshType]) {
      const half = refreshType === "halfOnShort";
      await item.use.regainCharges(half);
    }
  };

  // Reset Magic Property use
  if (item.infusions) {
    for (const infusion of Object.values(item.infusions.active)) {
      const uses = infusion.tags.uses || {};
      if (uses.active && uses.refresh[refreshType]) {
        await infusion.regain();
      }
    }
  }
}

//==================================//==================================
//                      ACTOR SOURCED ENHANCEMENTS                     =
//==================================//==================================
function _enrichEnhancementsObject(actor) {
  actor.enhancements = {
    add: async (data, options) => await _addActorEnhancement(data, options, actor),
    delete: async (key) => await actor.update({[`system.enhancements.${key}`]: new foundry.data.operators.ForcedDeletion()})
  };
}

async function _addActorEnhancement(data={}, options={}, actor) {
  if (!data.copyFor) {
    ui.notifications.error("Cannot create actor enhancement without 'copyFor' field present.");
    return;
  }
  if (data.copyToSheetRoll) {
    ui.notifications.warn("Cannot create actor enhancement cannot use 'copyToSheetRoll' field. Field was removed.");
    delete data.copyToSheetRoll;
  }

  const enhancement = foundry.utils.mergeObject(new Enhancement(), data);
  const key = options.key ? options.key : generateKey();
  await actor.update({[`system.enhancements.${key}`]: {...enhancement}});
}
import { clearSpellList, createNewAdvancement, handleSpellList, removeItemsFromActor, shouldAddFlavorFeature } from "./advancements.mjs";
import { generateKey, toSelectOptions } from "../../../helpers/utils.mjs";
import { SimplePopup } from "../../../dialogs/simple-popup.mjs";
import { validateUserOwnership } from "../../../helpers/compendiumPacks.mjs";
import { runTemporaryMacro } from "../../../helpers/macros.mjs";
import { DC20RpgItem } from "../../../documents/item.mjs";
import { clearOverridenScalingValue } from "../../../helpers/actors/itemsOnActor.mjs";

export function canApplyAdvancement(advancement) {
  if (!advancement.skipPointsLeftCheck && advancement.mustChoose && advancement.pointsLeft !== 0) {
    ui.notifications.warn(" If you wish to bypass this requirement, press 'Apply Advancement' again."); 
    ui.notifications.error(`Spend correct amount of Choice Points! Points Left: ${advancement.pointsLeft}`);
    advancement.skipPointsLeftCheck = true;
    return false;
  }
  if (advancement.progressPath && !advancement.mastery) {
    ui.notifications.error("Choose Spellcaster or Martial Path Progression!");
    return false;
  }
  advancement.skipPointsLeftCheck = false;
  return true;
}

export async function applyAdvancement(advancement, actor, talentType) {
  let selectedItems = advancement.items;
  if (advancement.mustChoose) selectedItems = Object.fromEntries(Object.entries(advancement.items).filter(([key, item]) => item.selected));

  const [extraAdvancements, keywords, tips] = await _addItemsToActor(selectedItems, actor, advancement);
  if (advancement.repeatable) await _addRepeatableAdvancement(advancement, actor);
  if (advancement.progressPath) await _applyPathProgression(advancement, actor);

  await _markAdvancementAsApplied(advancement, actor);
  for (const key of keywords) {
    const keyword = actor.keywords.get(key);
    if (keyword) await keyword.update();
  }
  if (advancement.talent) {
    const flavorSource = shouldAddFlavorFeature(actor);
    if (flavorSource) {
      await _addFlavorFeatureAdvancement(flavorSource, extraAdvancements, advancement);
    }
  }
  return [extraAdvancements.values(), tips];
}

export async function addAdditionalAdvancement(advancement, item, collection, index) {
  advancement.additionalAdvancement = true;

  // Add to advancements
  if (index !== undefined) collection.splice(index, 0, advancement);
  else collection.push(advancement);

  // Update the item itself
  await updateAdvancement(item, advancement);
}

export async function addNewSpellTechniqueAdvancements(actor, item, collection, level) {
  const infuser = actor.system.details.infuser;
  const addedAdvancements = [];
  for (const [key, known] of Object.entries(actor.system.known)) {
    const newKnownAmount = known.max - known.current;
    if (newKnownAmount > 0) {
      if (infuser && key === "spells") {
        const answer = await SimplePopup.input(`Do you want to learn infusion instead of spell? If so, how many (Max ${newKnownAmount}).`);
        let infusions = parseInt(answer) || 0;
        if (infusions > newKnownAmount) infusions = newKnownAmount;
        const spells = newKnownAmount - infusions;

        if (infusions > 0) {
          const advancement = _prepareAdvancementFromKnown("infusions", infusions, item, level);
          await addAdditionalAdvancement(advancement, item, collection);
          addedAdvancements.push(advancement);
        }
        if (spells > 0) {
          const advancement = _prepareAdvancementFromKnown("spells", spells, item, level);
          await addAdditionalAdvancement(advancement, item, collection);
          addedAdvancements.push(advancement);
        }
      }
      else {
        const advancement = _prepareAdvancementFromKnown(key, newKnownAmount, item, level);
        await addAdditionalAdvancement(advancement, item, collection);
        addedAdvancements.push(advancement);
      }
    }
  }
  return addedAdvancements;
}

function _prepareAdvancementFromKnown(key, amount, item, level) {
  const advancement = createNewAdvancement();
  advancement.name = game.i18n.localize(`dc20rpg.known.${key}`);
  advancement.allowToAddItems = true;
  advancement.customTitle = `You gain new ${advancement.name} (${amount})`;
  advancement.level = level;
  advancement.addItemsOptions = {
    helpText: `Add ${advancement.name}`,
    itemLimit: amount
  };
  advancement.img = CONFIG.DC20RPG.ICONS[key];
  advancement.parentItem = item;
  advancement.known = true;
  advancement.key = generateKey();
  _prepareCompendiumFilters(advancement, key);
  return advancement;
}

export async function shouldLearnNewSpellsOrManeuvers(actor, skipRefresh) {
  const shouldLearn = [];
  if (!skipRefresh) await refreshActor(actor); // TODO do we even need to do that? Test
  for (const [key, known] of Object.entries(actor.system.known)) {
    if (known.max - known.current > 0) shouldLearn.push(key);
  }
  return shouldLearn;
}

async function _applyPathProgression(advancement, actor) {
  const parentItem = advancement.parentItem;
  const index = advancement.level -1;
  switch(advancement.mastery) {
    case "martial":
      await _overrideScalingValue(parentItem, index, "martial"); 
      break;

    case "spellcaster":
      const classData = actor.system.details.class;
      const firstTimeSpellcasterPath = !classData.hasSpellList;
      if (firstTimeSpellcasterPath) await _selectSpellList(parentItem, advancement);
      await _overrideScalingValue(parentItem, index, "spellcaster", firstTimeSpellcasterPath); 
      break;
  }
}

async function _overrideScalingValue(item, index, mastery, firstTimeSpellcasterPath=false) {
  if (mastery === "martial") {
    const maneuversKnown = item.system.scaling.maneuversKnown.values;
    const bonusStamina = item.system.scaling.bonusStamina.values;
    const maxHpBonus = item.system.scaling.maxHpBonus.values;
    bonusStamina[index] = 1;
    maneuversKnown[index] = 1;
    maxHpBonus[index] = parseInt(maxHpBonus[index]) + 1;
    await item.update({
      [`system.scaling.bonusStamina.values`]: bonusStamina,
      [`system.scaling.maneuversKnown.values`]: maneuversKnown,
      [`system.scaling.maxHpBonus.values`]: maxHpBonus,
    });
  }
  if (mastery === "spellcaster") {
    const spellsKnown = item.system.scaling.spellsKnown.values;
    const bonusMana = item.system.scaling.bonusMana.values;
    bonusMana[index] = 3;
    spellsKnown[index] = firstTimeSpellcasterPath ? 2 : 1;
    await item.update({
      [`system.scaling.bonusMana.values`]: bonusMana,
      [`system.scaling.spellsKnown.values`]: spellsKnown,
    });
  }
}

async function _addItemsToActor(items, actor, advancement) {
  const extraAdvancements = new Map();
  const tips = [];
  const keywords = new Set();
  const parentItem = advancement.parentItem;

  for (const [key, record] of Object.entries(items)) {
    const item = await fromUuid(record.uuid);
    const createdArr = await DC20RpgItem.gmCreate(item, {parent: actor, fromAdvancement: true});
    const created = createdArr[0];

    // Add tip to advancement
    if (created.system.tip) {
      tips.push({
        name: created.name,
        img: created.img,
        tip: created.system.tip
      })
    }

    // Check if should register keyword
    if (created.system.keyword.key) {
      const key = created.system.keyword.key;
      if (!actor.keywords.has(key)) await actor.keywords.add(created.system.keyword);
      const keyword = actor.keywords.get(key);
      await keyword.addItem(created);
      keywords.add(key);
    }

    // Check if has extra advancements
    const extraAdvancement = _extraAdvancement(created);
    if (extraAdvancement) {
      extraAdvancement.level = advancement.level;
      extraAdvancement.parentItem = parentItem;
      extraAdvancement.createdBy = advancement.key;
      extraAdvancements.set(extraAdvancement.key, extraAdvancement);
    }

    // Add created id to advancement record
    if (record.ignoreKnown || advancement.doNotAddToKnownLimit) created.update({["system.knownLimit"]: false});
    record.createdItemId = created._id;
    advancement.items[key] = record;
  }
  return [extraAdvancements, keywords, tips];
}

async function _markAdvancementAsApplied(advancement, actor) {
  advancement.applied = true;
  advancement.featureSourceItem = ""; // clear filter
  advancement.hideRequirementMissing = false; // clear filter
  advancement.hideOwned = true; // clear filter
  advancement.itemNameFilter = "" // clear filter

  await updateAdvancement(advancement.parentItem, advancement);
  
  if (advancement.macro) runTemporaryMacro(advancement.macro, advancement, {actor: actor, advancement: advancement});
}

function _extraAdvancement(item) {
  // Additional Advancement
  if (item.system.hasAdvancement) {
    const additional = item.system.advancements.default;
    additional.key = generateKey();
    additional.img = item.img;
    return additional;
  }
  return null;
}

async function _addRepeatableAdvancement(oldAdv, actor) {
  let nextLevel = null;
  // Collect next level where advancement should appear
  for (let i = oldAdv.level + 1; i <= 20; i++) {
    const choicePoints = oldAdv.repeatAt[i];
    if (choicePoints > 0) {
      nextLevel = {
        level: i,
        pointAmount: choicePoints
      }
      break;
    }
  }
  if (nextLevel === null) return;

  // If next level advancement was already created before we want to replace it, if not we will create new one
  const advKey = oldAdv.cloneKey || generateKey();
  const newAdv = foundry.utils.deepClone(oldAdv);
  newAdv.pointAmount = nextLevel.pointAmount;
  newAdv.level = nextLevel.level;
  newAdv.additionalAdvancement = false;
  newAdv.cloneKey = null;

  // Remove already added items
  const filteredItems = Object.fromEntries(
    Object.entries(newAdv.items).filter(([key, item]) => {
      if (!item.selected) return true;

      const createdItem = actor.items.get(item.createdItemId);
      if (!createdItem) return true;

      const requirements = createdItem.system.requirements;
      if (!!!requirements?.unique) {
        item.selected = false;
        return true;
      }
      return false;
    })
  );

  oldAdv.cloneKey = advKey;
  newAdv.items = filteredItems;
  newAdv.key = advKey;

  const parentItem = oldAdv.parentItem;
  // We want to clear item list before we add new ones
  if(oldAdv.cloneKey) await parentItem.update({[`system.advancements.${advKey}.items`]: new foundry.data.operators.ForcedDeletion()});
  await updateAdvancement(parentItem, oldAdv);
  await updateAdvancement(parentItem, newAdv);
}

async function _selectSpellList(myClass, advancement) {
  const spellcasters = CONFIG.DC20RPG.SPELLCASTERS;
  const selected = await SimplePopup.select("Which Spellcaster spell list would you like to use?", toSelectOptions(spellcasters, "id", "name"));
  const spellcaster = spellcasters.find(itm => itm.id === selected);
  if (!spellcaster) {
    ui.notifications.warn("Selected class not found. Skipping spell list preparation")
    return;
  }
  advancement.providesSpellList = await handleSpellList(spellcaster, myClass);
  myClass.update({["system.hasSpellList"]: true})
}

function _prepareCompendiumFilters(advancement, key) {
  switch(key) {
    case "infusions":
      advancement.addItemsOptions.itemType = "infusion";
      advancement.addItemsOptions.preFilters = '{"tags": {"artifact": false, "cursed": false, "attunement": null, "charges": null, "uses": null, "consumable": null, "weapon": null, "spellFocus": null, "shield": null, "armor": null}}'
      break;
    case "spells":
      advancement.addItemsOptions.itemType = "spell";
      advancement.addItemsOptions.classSpellFilter = true;
      break;
    case "maneuvers":
      advancement.addItemsOptions.itemType = "maneuver";
      break;
  }
}

async function _addFlavorFeatureAdvancement(source, extraAdvancements, advancement) {
  let img = "icons/magic/defensive/shield-barrier-blades-teal.webp";
  const flavorFeatures = {};
  for (const pack of game.packs) {
    if (pack.documentName === "Item") {
      const items = await pack.getDocuments();
      items.filter(item => item.type === "feature")
            .filter(item => item.system.featureCategory === "flavor")
            .filter(item => item.system.featureSourceItem === source)
            .forEach(item => {
              img = item.img;
              flavorFeatures[item.id] = {
                createdItemId: "",
                description: item.system.description,
                img: item.img,
                mandatory: false,
                name: item.name,
                pointValue: 1,
                selected: Object.values(flavorFeatures).length === 0,
                uuid: item.uuid,
              }
            });
    }
  }
  if (Object.values(flavorFeatures).length === 0) return;

  const label = `Flavor Feature`;
  const key = generateKey();
  const extra = createNewAdvancement(true);
  extra.img = img;
  extra.name = label,
  extra.customTitle = label;
  extra.mustChoose = true;
  extra.level = advancement.level;
  extra.parentItem = advancement.parentItem;
  extra.createdBy = advancement.key;
  extra.items = flavorFeatures;
  extraAdvancements.set(key, extra);
}

export function markItemRequirements(items, actor, advancement) {
  for (const item of items) {
    const requirements = item.system.requirements;
    const requirementMissing = [];

    // Required Level
    const actorLevel = actor.system.details.level;
    if (requirements.level > actorLevel) {
      requirementMissing.push(`Required Level: ${requirements.level}`);
    }

    // Required Item
    if (requirements.items) {
      const itemNames = requirements.items.split(',');
      for (const name of itemNames) {
        const hasItem = actor.items.find(item => item.name === name);
        const itemOnAdvancement = Object.values(advancement.items).filter(item => item.selected).find(item => item.name === name);
        if (!hasItem && !itemOnAdvancement) {
          requirementMissing.push(`Missing Required Item: ${name}`);
        }
      }
    }

    // Multiclass requirements
    const multiclassInfo = actor.multiclassInfo;
    const sourceKey = item.system.featureSourceItem;
    const className = CONFIG.DC20RPG.UNIQUE_ITEM_IDS.class[sourceKey];
    const subclassName = CONFIG.DC20RPG.UNIQUE_ITEM_IDS.subclass[sourceKey];

    // The Level 5 Class Expert Feature of a Class you have a Level 1 Class Feature from.
    if (multiclassInfo && className && requirements.level >= 5) {
      const multiclass = multiclassInfo.class[sourceKey] || [];
      const basicFeature = multiclass.find(feature => feature.category === "basic");
      if (!basicFeature) {
        requirementMissing.push(`Missing Level 1 Class Feature from: ${className}`);
      }
    }

    // The Level 9 Class Master Feature of a Class you have the Level 5 Class Expert Feature from.
    if (multiclassInfo && className && requirements.level >= 9) {
      const multiclass = multiclassInfo.class[sourceKey] || [];
      const expertFeature = multiclass.find(feature => feature.category === "expert");
      if (!expertFeature) {
        requirementMissing.push(`Missing Level 5 Class Expert Feature from: ${className}`);
      }
    }

    // The Level 3 Subclass Feature and Flavor Feature from a Subclass of a Class you have a Level 1 Class Feature from.
    if (multiclassInfo && subclassName && requirements.level >= 3) {
      const parentClassKey = CONFIG.DC20RPG.SUBCLASS_CLASS_LINK[sourceKey];
      const parentMulticlass = multiclassInfo.class[parentClassKey] || []; 
      const basicParentFeature = parentMulticlass.find(feature => feature.category === "basic");
      if (!basicParentFeature) {
        const parentClassName = CONFIG.DC20RPG.UNIQUE_ITEM_IDS.class[parentClassKey];
        requirementMissing.push(`Missing Level 1 Class Feature from: ${parentClassName}`);
      }
    }

    // You gain the Level 7 Subclass Expert Feature of a Subclass you have the Level 3 Subclass Feature from.
    if (multiclassInfo && subclassName && requirements.level >= 7) {
      const multiclass = multiclassInfo.subclass[sourceKey] || [];
      const basicFeature = multiclass.find(feature => feature.category === "basic");
      if (!basicFeature) {
        requirementMissing.push(`Missing Level 3 Subclass Feature from: ${subclassName}`);
      }
    }

    // The Level 10 Subclass Master Feature of a Subclass you have the Level 7 Subclass Expert Feature from.
    if (multiclassInfo && subclassName && requirements.level >= 10) {
      const multiclass = multiclassInfo.subclass[sourceKey] || [];
      const expertFeature = multiclass.find(feature => feature.category === "expert");
      if (!expertFeature) {
        requirementMissing.push(`Missing Level 7 Subclass Feature from: ${subclassName}`);
      }
    }
    
    if (requirementMissing.length > 0) item.requirementMissing = requirementMissing.join(", ");
    else item.requirementMissing = "";
  }
}

export async function collectScalingValues(actor, oldSystemData) {
  await refreshActor(actor);
  const scalingValues = [];

  const resources = actor.system.resources;
  const oldResources = oldSystemData.resources;
  
  // Go over core resources and collect changes
  Object.entries(resources).forEach(([key, resource]) => {
    if (key === "custom") {}
    else if (resource.max !== oldResources[key].max) {
      scalingValues.push({
        resourceKey: key,
        label: game.i18n.localize(`dc20rpg.resource.${key}`),
        previous: oldResources[key].max,
        current: resource.max
      });
    }
  });

  // Go over custom resources
  Object.entries(resources.custom).forEach(([key, custom]) => {    
    if (custom.max !== oldResources.custom[key]?.max) {
      scalingValues.push({
        resourceKey: key,
        custom: true,
        label: custom.label,
        previous: oldResources.custom[key]?.max || 0,
        current: custom.max
      });
    }
  });
  return scalingValues;
}

export async function refreshActor(actor) {
  const counter = actor.flags.dc20rpg.advancementCounter + 1;
  await actor.update({[`flags.dc20rpg.advancementCounter`]: counter});
}

export async function collectSubclassesForClass(classKey) {
  const dialog = new SimplePopup("info", {hideButtons: true, header: "Collecting Subclasses", information: ["Collecting Subclasses... Please wait it might take a while"]});
  await dialog.render(true);

  const hiddenItems = game.dc20rpg.compendiumBrowser.hideItems;
  const matching = [];
  for (const pack of game.packs) {
    if (!validateUserOwnership(pack)) continue;

    if (pack.documentName === "Item") {
      const items = await pack.getDocuments();
      items.filter(item => item.type === "subclass")
            .filter(item => !hiddenItems.has(item.uuid))
            .filter(item => item.system.forClass.classSpecialId === classKey)
            .forEach(item => matching.push(item))
    }
  }
  
  dialog.close();
  return matching;
}

export async function revertAdvancement(actor, advancement, collection) {
  if (advancement.progressPath) await clearOverridenScalingValue(advancement.parentItem, advancement.level - 1);
  if (advancement.providesSpellList) await clearSpellList(advancement.parentItem, advancement);
  await removeItemsFromActor(actor, advancement.items);

  // Mark Advancement as not applied
  advancement.applied = false;
  delete advancement.providesSpellList;
  await advancement.parentItem.update({
    [`system.advancements.${advancement.key}.applied`]: false,
    [`system.advancements.${advancement.key}.providesSpellList`]: new foundry.data.operators.ForcedDeletion()
  });

  const advancementsToDelete = collection.filter(adv => adv.createdBy === advancement.key);
  for (const adv of advancementsToDelete) {
    await removeAdvancement(actor, adv, collection);
  }
}

export async function removeAdvancement(actor, advancement, collection) {
  // Remove from Array
  const index = collection.findIndex(adv => adv.key === advancement.key);
  if (index === -1) return;
  collection.splice(index, 1);

  await advancement.parentItem.update({[`system.advancements.${advancement.key}`]: new foundry.data.operators.ForcedDeletion()});
}

export async function updateAdvancement(item, advancement) {
  // We dont want to persist parent item within the advancement
  const copy = {...advancement};
  delete copy.parentItem; 
  await item.update({[`system.advancements.${advancement.key}`]: copy});
}
import { companionShare } from "../../helpers/actors/companion.mjs";
import { toggleCheck } from "../../helpers/utils.mjs";

/**
 * Copies some data from actor's items to make it easier to access it later.
 */
export function prepareDataFromItems(actor) {
	const features = [];
	const equipment = [];
	const customResources = []; 
	const targetModifiers = [];
	const actorEnhancements = foundry.utils.deepClone(actor.system.enhancements);
	const copyableEnhancements = [];
	const properties = [];

	actor.items.forEach(item => {
		if (item.type === "feature") features.push(item);

		if (item.type === 'equipment' && item.equipped) equipment.push(item);

		// Properties
		if (item.system.properties && item.equipped) {
			if (item.type === 'spellFocus') {
				if (item.system.combatTraining) properties.push(item); // For spell focus you need combat training
			}
			else properties.push(item);
		}

		// Custom Resources
		if (item.system.isResource) customResources.push(item);

		// Target Modifiers
		const tm = item.system.targetModifiers;
		if (tm && Object.keys(tm).length > 0) targetModifiers.push(item);

		// Copies Enhacements - we only need those for reference when we run our checks on new item creation/edit
		if (item.system.copyEnhancements?.copy) copyableEnhancements.push({
			itemId: item.id,
			copyFor: item.system.copyEnhancements.copyFor,
			source: "item"
		});
	});

	// Add actor sourced enhancements 
	for (const [key, enh] of Object.entries(actorEnhancements)) {
		copyableEnhancements.push({
			source: "actor",
			copyFor: enh.copyFor,
			enhKey: key,
		})
	}

	_equipment(equipment, actor);
	_properties(properties, actor);
	_customResources(customResources, actor);
	_targetModifiers(targetModifiers, actor);
	_multiclassInfo(features, actor);
	actor.copyableEnhancements = copyableEnhancements;
}

export function prepareUniqueItemData(actor) {
	if (actor.type === "character") {
		_background(actor);
		_class(actor);
		_ancestry(actor);
		_subclass(actor);
	}
}

export function prepareEquippedItemsFlags(actor) {
	const equippedFlags = {
		armorEquipped: false,
		heavyEquipped: false,
		shieldEquipped: false,
		impactfulUnarmedStries: false,
	}

	actor.items.forEach(item => {
		if (item.type === 'equipment' && item.system.statuses.equipped) {
			equippedFlags.armorEquipped = equippedFlags.armorEquipped || ["light", "heavy"].includes(item.system.equipmentType);
			equippedFlags.heavyEquipped = equippedFlags.heavyEquipped || item.system.equipmentType === "heavy";
			equippedFlags.shieldEquipped = equippedFlags.shieldEquipped || item.system.equipmentType === "shield";

			if (item.system.impactfulUnarmedStries) {
				equippedFlags.impactfulUnarmedStries = true;
			}
		}
	});
	actor.system.details.armor = {
		armorEquipped: equippedFlags.armorEquipped,
		heavyEquipped: equippedFlags.heavyEquipped,
		shieldEquipped: equippedFlags.shieldEquipped,
		impactfulUnarmedStries: equippedFlags.impactfulUnarmedStries,
	}
}

/**
 * Some data is expected to be used in item formulas (ex @prime or @combatMastery). 
 * We need to provide those values before we run calculations on items.
 */
export function prepareRollDataForItems(actor) {
	_combatMatery(actor);
	_tierValue(actor);
	_coreAttributes(actor);
	_primeModifier(actor);
	_modifierAndSaveDC(actor);
	_combatTraining(actor);
}

function _background(actor) {
	const details = actor.system.details;
	const skillPoints = actor.system.skillPoints;

	if (skillPoints.skill.override) skillPoints.skill.max = skillPoints.skill.overridenMax;
	if (skillPoints.trade.override) skillPoints.trade.max = skillPoints.trade.overridenMax;
	if (skillPoints.language.override) skillPoints.language.max = skillPoints.language.overridenMax;

	const background = actor.items.get(details.background.id);
	if (!background) return;

	if (!skillPoints.skill.override) skillPoints.skill.max = background.system.skillPoints || 0;
	if (!skillPoints.trade.override) skillPoints.trade.max = background.system.tradePoints || 0;
	if (!skillPoints.language.override) skillPoints.language.max = background.system.langPoints || 0
}

function _class(actor) {
	const details = actor.system.details;
	const skillPoints = actor.system.skillPoints;
	const attributePoints = actor.system.attributePoints;
	const known = actor.system.known;
	const combatTraining = actor.system.combatTraining;
  const scaling = actor.system.scaling;

	const clazz = actor.items.get(details.class.id);
	if (!clazz) return;

  // Level
  const level = clazz.system.level;
	details.level = level;

	const classScaling = clazz.system.scaling;

  // Resources for Given Level
	details.class.maxHpBonus = _getAllUntilIndex(classScaling.maxHpBonus.values, level - 1);
  details.class.bonusMana = _getAllUntilIndex(classScaling.bonusMana.values, level - 1);
  details.class.bonusStamina = _getAllUntilIndex(classScaling.bonusStamina.values, level - 1);
	details.class.classKey = clazz.system.itemKey;

  // Custom Resources for Given Level
  Object.entries(clazz.system.scaling)
    .forEach(([key, sca]) => scaling[key] = sca.values[level - 1]);

  // Class Category
  details.martial = clazz.system.martial;
	details.spellcaster = clazz.system.spellcaster;

	// Combat Training
	Object.entries(clazz.system.combatTraining).forEach(([key, training]) => combatTraining[key] = training);

	// Skill Points from class 
	skillPoints.skill.max += _getAllUntilIndex(classScaling.skillPoints.values, level - 1);
	skillPoints.trade.max += _getAllUntilIndex(classScaling.tradePoints.values, level - 1);

	// Attribute Point from class
	attributePoints.max += _getAllUntilIndex(classScaling.attributePoints.values, level - 1);

	// Maneuvers and Spells Known
	known.spells.max = _getAllUntilIndex(classScaling.spellsKnown.values, level - 1);
	known.maneuvers.max = _getAllUntilIndex(classScaling.maneuversKnown.values, level - 1);

	// Class Filters
	details.class.filters = clazz.system.filters;
	details.class.hasSpellList = clazz.system.hasSpellList;
}

function _ancestry(actor) {
	const details = actor.system.details;

	const ancestry = actor.items.get(details.ancestry.id);
	if (!ancestry) return;
}

function _subclass(actor) {
	const details = actor.system.details;

	const subclass = actor.items.get(details.subclass.id);
	if (!subclass) return;
}

function _properties(items, actor) {
	const activeProperties = new Map();

	// Collect active properties
	for (const item of items) {
		const properties = item.system.properties;
		for (const [key, property] of Object.entries(properties)) {
			if (!property.active) continue;

			if (activeProperties.has(key)) {
				const arr = activeProperties.get(key);
				arr.push({property: property, item: item});
				activeProperties.set(key, arr)
			}
			else {
				activeProperties.set(key, [{property: property, item: item}]);
			}
		}
	}

	// Run methods for active properties
	for (const [key, array] of activeProperties) {
		const applyProperty = CONFIG.DC20RPG.PROPERTIES[key].applyProperty;
		if (applyProperty) applyProperty(actor, array);
	}
}

function _equipment(items, actor) {
	let lackShieldTraining = false;
	let lackArmorTraining = false;
	let shieldWielded = 0;

	// Collect Equipment Data
	for (const item of items) {
		const type = item.system.equipmentType;
		const combatTraining = item.system.combatTraining;
		if (["light", "heavy"].includes(type)) { 
			if (!combatTraining) lackArmorTraining = true;
		}
		if (["shield"].includes(type)) { 
			if (!combatTraining) lackShieldTraining = true;
			shieldWielded++;
		}
	}

	// Lack Shield Training
	if (lackShieldTraining) {
		actor.system.dynamicRollModifier.onYou.attack.push('"value": 1, "type": "dis", "label": "You lack Combat Training in equipped Shield"');
		actor.system.dynamicRollModifier.onYou.checks.mar.push('"value": 1, "type": "dis", "label": "You lack Combat Training in equipped Shield"');
		actor.system.dynamicRollModifier.onYou.checks.spe.push('"value": 1, "type": "dis", "label": "You lack Combat Training in equipped Shield"');
	}

	// Lack Armor Training
	if (lackArmorTraining) {
		actor.system.dynamicRollModifier.onYou.attack.push('"value": 1, "type": "dis", "label": "You lack Combat Training in equipped Armor"');
		actor.system.dynamicRollModifier.onYou.checks.mar.push('"value": 1, "type": "dis", "label": "You lack Combat Training in equipped Armor"');
		actor.system.dynamicRollModifier.onYou.checks.spe.push('"value": 1, "type": "dis", "label": "You lack Combat Training in equipped Armor"');
	}

	// Wielding Two Shields makes player ignore flanking - TODO: Check if this rule still exist
	if (shieldWielded >= 2) {
		actor.system.globalModifier.ignore.flanking = true;
	}
}

function _customResources(items, actor) {
	const scaling = actor.system.scaling;
	const level = actor.system.details.level;

	items.forEach(item => {
		const resource = item.system.resource;
		scaling[resource.resourceKey] = _getAllUntilIndex(resource.values, level - 1);
	});
}

function _targetModifiers(items, actor) {
	for (const item of items) {
		if (item.type === "infusion") continue; // We want to skip target modifier from infusons
		for (const original of Object.values(item.system.targetModifiers)) {
			const tm = foundry.utils.deepClone(original);
			if (toggleCheck(item, tm.linkWithToggle)) {
				tm.useFor = tm.useFor.replaceAll("#THIS#", `_id=["${item.id}"]`)
				actor.system.targetModifiers.push(tm);
			}
		}
	}
}

function _multiclassInfo(features, actor) {
	if (!actor.class) return;

	const multiclassInfo = {
		class: {},
		subclass: {}
	};
	for (const feature of features) {
		const source = feature.system.featureSourceItem;
		const type = feature.system.featureType;
		const category = feature.system.featureCategory || "basic";
		if (!source || !type) continue;
		if (!multiclassInfo[type]) continue;

		if (!multiclassInfo[type][source]) multiclassInfo[type][source] = [];
		multiclassInfo[type][source].push({
			source: source,
			type: type,
			category: category,
			item: feature,
		});
	}
	actor.multiclassInfo = multiclassInfo;
}

function _combatMatery(actor) {
	if (companionShare(actor, "combatMastery")) {
		actor.system.details.combatMastery = actor.companionOwner.system.details.combatMastery;
	}
	else {
		const level = actor.system.details.level;
		actor.system.details.combatMastery = Math.ceil(level/2);
		if (actor.type === "npc" && level === 0) actor.system.details.combatMastery = 1;
	}
}

function _tierValue(actor) {
	const level = actor.system.details.level;
	actor.system.details.tier = 1 + Math.floor(level/5);
}

function _coreAttributes(actor) {
	const exhaustion = actor.exhaustion;
	const attributes = actor.system.attributes;
	const details = actor.system.details;
	
	for (let [key, attribute] of Object.entries(attributes)) {
		const current = companionShare(actor, `attributes.${key}`) ? actor.companionOwner.system.attributes[key].value : attribute.current;
		
		// Final value (after respecting bonuses) (-2 is a lower limit for characters)
		attribute.value = current + attribute.bonuses.value;
		if (actor.type === "character") attribute.value = Math.max(attribute.value, -2);

		// Save Modifier
		if (companionShare(actor, `saves.${key}`)) {
			attribute.saveMastery = actor.companionOwner.system.attributes[key].saveMastery
		}
		let save = attribute.value + attribute.bonuses.save + attribute.bonuses.points - exhaustion;
		if (attribute.saveMastery) save += details.combatMastery;
		attribute.save = save;

		// Check Modifier
		const check = attribute.value + attribute.bonuses.check - exhaustion;
		attribute.check = check;
	}
}

function _primeModifier(actor) {
	const useMaxPrime = game.settings.get("dc20rpg", "useMaxPrime");
	if (useMaxPrime) {
		const level = actor.system.details.level;
		actor.system.details.prime = 3 + Math.floor(level/5);
	}
	else {
		const attributes = actor.system.attributes;
		let prime = attributes.mig.value;
		let primeAttr = "mig";
		for (const [key, attr] of Object.entries(attributes)) {
			if (attr.value > prime) {
				prime = attr.value;
				primeAttr = key
			}
		}
		actor.system.details.prime = prime;
		actor.system.details.primeAttributeKey = primeAttr;
	}

	// Override if companion share prime with owner
	if (companionShare(actor, "prime")) {
		const owner = actor.companionOwner;
		actor.system.details.prime = owner.system.details.prime;
		actor.system.details.primeAttributeKey = owner.system.details.primeAttributeKey;
	}

	actor.system.details.primeCheck = actor.system.details.prime - actor.exhaustion;
}

function _modifierAndSaveDC(actor) {
	const exhaustion = actor.exhaustion;
	const prime = actor.system.details.prime;
	const CM = actor.system.details.combatMastery;

	// Attack Modifier
	const attackMod = actor.system.attackMod;
	const attack = attackMod.value;
	if (companionShare(actor, "attackMod")) {
		attack.martial = actor.companionOwner.system.attackMod.value.martial + attackMod.bonus.martial;
		attack.spell = actor.companionOwner.system.attackMod.value.spell + attackMod.bonus.spell;
	}
	else if (!attackMod.flat) {
		attack.martial = prime + CM + attackMod.bonus.martial;
		attack.spell = prime + CM + attackMod.bonus.spell;
	}
	attack.martial -= exhaustion;
	attack.spell -= exhaustion;

	// Check Modifier
	const checkMod = actor.system.checkMod;
	const check = checkMod.value;
	if (companionShare(actor, "checkMod")) {
		check.martial = actor.companionOwner.system.checkMod.value.martial + checkMod.bonus.martial;
		check.spell = actor.companionOwner.system.checkMod.value.spell + checkMod.bonus.spell;
	}
	else if (!checkMod.flat) {
		check.martial = prime + CM + checkMod.bonus.martial;
		check.spell = prime + CM + checkMod.bonus.spell;
	}
	check.martial -= exhaustion;
	check.spell -= exhaustion;

	// Save DC
	const saveDC = actor.system.saveDC;
	const save = saveDC.value;
	if (companionShare(actor, "saveDC")) {
		save.martial = actor.companionOwner.system.saveDC.value.martial + saveDC.bonus.martial;
		save.spell = actor.companionOwner.system.saveDC.value.spell + saveDC.bonus.spell;
	}
	else if (!saveDC.flat) {
		save.martial = 10 + prime + CM + saveDC.bonus.martial;
		save.spell = 10 + prime + CM + saveDC.bonus.spell;
	}
	save.martial -= exhaustion;
	save.spell -= exhaustion;
}

function _getAllUntilIndex(table, index) {
	if (table.length <= 0) return 0;

	let sum = 0;
	for (let i = 0; i <= index; i++) {
		sum += parseInt(table[i]);
	}
	return sum;
}

function _combatTraining(actor) {
	if (companionShare(actor, "combatTraining")) {
		actor.system.combatTraining = actor.companionOwner.system.combatTraining;
		return;
	} 

	// Martial/Spellcaster path gives you weapon/spellFocus training
	if (actor.type === "character" && actor.class) {
		const advancements = Object.values(actor.class.system.advancements);
		for (const advancement of advancements) {
			if (!advancement.applied) continue;
			if (advancement.mastery === "spellcaster") actor.system.combatTraining.spellFocuses = true;
			if (advancement.mastery === "martial") {
				actor.system.combatTraining.weapons = true;
				actor.system.combatTraining.shields = true;
				actor.system.combatTraining.heavyArmor = true;
			}
		}
	}
}
import { datasetOf, valueOf } from "../../../helpers/listenerEvents.mjs";
import { createTemporaryMacro } from "../../../helpers/macros.mjs";
import { generateKey, getValueFromPath, setValueForPath } from "../../../helpers/utils.mjs";
import { updateAdvancement } from "./advancement-util.mjs";
import { createNewAdvancement } from "./advancements.mjs";

/**
 * Configuration of advancements on item
 */
export class AdvancementConfiguration extends Dialog {

  constructor(item, key, dialogData={}, options={}) {
    super(dialogData, options);
    this.item = item;
    this.key = key;
    this.advancement = foundry.utils.deepClone(item.system.advancements[this.key]);
  }

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      template: "systems/dc20rpg/templates/dialogs/character-progress/advancement-config-dialog.hbs",
      classes: ["dc20rpg", "dialog"],
      width: 750,
      height: 550,
      resizable: true,
      draggable: true,
    });
  }

  async getData() {
    const advancement = this.advancement;
    if (!advancement.items) advancement.items = {};

    // Collect items that are part of advancement
    Object.values(advancement.items).forEach(async record => {
      const item = await fromUuid(record.uuid);
      record.img = item.img;
      record.name = item.name;

      if (record.mandatory) record.selected = true;
    });

    return {
      ...advancement,
      source: this.item.type,
      compendiumTypes: CONFIG.DC20RPG.DROPDOWN_DATA.advancementItemTypes
    };
  }

   /** @override */
  activateListeners(html) {
    super.activateListeners(html);
    html.find(".save").click((ev) => this._onSave(ev));
    html.find('.activable').click(ev => this._onActivable(datasetOf(ev).path));
    html.find(".selectable").change(ev => this._onValueChange(datasetOf(ev).path, valueOf(ev)));
    html.find(".input").change(ev => this._onValueChange(datasetOf(ev).path, valueOf(ev)));
    html.find(".numeric-input").change(ev => this._onNumericValueChange(datasetOf(ev).path, valueOf(ev)));
    html.find(".numeric-input-nullable").change(ev => this._onNumericValueChange(datasetOf(ev).path, valueOf(ev), true));
    html.find(".repeat-at").change(ev => this._onRepeatedAt(datasetOf(ev).index, valueOf(ev)));
    html.find('.macro-edit').click(ev => this._onEditMacro());

    // Item manipulation
    html.find('.item-delete').click(ev => this._onItemDelete(datasetOf(ev).key)); 

    // Drag and drop events
    html[0].addEventListener('dragover', ev => ev.preventDefault());
    html[0].addEventListener('drop', async ev => await this._onDrop(ev));
  }

  _onSave(event) {
    event.preventDefault();
    // We are not updating the copy so we want to grab macro from original advancement
    const originalMacro = this.item.system.advancements[this.key].macro; 
    this.advancement.macro = originalMacro;
    this.advancement.key = this.key;
    updateAdvancement(this.item, this.advancement);
    this.close();
  }
  _onActivable(pathToValue) {
    let value = getValueFromPath(this.advancement, pathToValue);
    setValueForPath(this.advancement, pathToValue, !value);
    this.render();
  }
  _onValueChange(path, value) {
    setValueForPath(this.advancement, path, value);
    this.render();
  }
  _onNumericValueChange(path, value, nullable) {
    let numericValue = parseInt(value);
    if (nullable && isNaN(numericValue)) numericValue = null;
    setValueForPath(this.advancement, path, numericValue);
    this.render();
  }

  _onRepeatedAt(index, value) {
    if (value === "") value = 0;
    const numericValue = parseInt(value);
    this.advancement.repeatAt[index] = numericValue;
    this.render();
  }

  async _onEditMacro() {
    // We are not updating the copy so we want to grab macro from original advancement
    const originalMacro = this.item.system.advancements[this.key].macro; 
    const advancement = this.advancement;
    const macro = await createTemporaryMacro(originalMacro, this.item, {itemUuid: this.item.uuid, advancement: advancement, updatePath: `system.advancements.${this.key}.macro`});
    macro.canUserExecute = (user) => false;
    macro.sheet.render(true);
  }

  async _onDrop(event) {
    event.preventDefault();
    const droppedData  = event.dataTransfer.getData('text/plain');
    if (!droppedData) return;
    
    const droppedObject = JSON.parse(droppedData);
    if (droppedObject.type !== "Item") return;

    const item = await Item.fromDropData(droppedObject);
    if (!["feature", "maneuver", "infusion", "spell", "weapon", "equipment", "spellFocus"].includes(item.type)) return;

    // Can be counted towards known spell/maneuver
    const canBeCounted = ["maneuver", "infusion", "spell"].includes(item.type);

    // Get item
    this.advancement.items[item.id] = {
      uuid: droppedObject.uuid,
      createdItemId: "",
      selected: false,
      pointValue: item.system.choicePointCost !== undefined ? item.system.choicePointCost : 1,
      mandatory: false,
      canBeCounted: canBeCounted,
      ignoreKnown: false,
    };
    this.render();
  }

  _onItemDelete(itemKey) {
    delete this.advancement.items[itemKey];
    this.item.update({[`system.advancements.${this.key}.items.${itemKey}`] : new foundry.data.operators.ForcedDeletion()});
    this.render();
  }

  setPosition(position) {
    super.setPosition(position);

    this.element.css({
      "min-height": "200px",
      "min-width": "450px",
    })
  }
}

/**
 * Creates AdvancementConfiguration dialog for given item. 
 */
export async function configureAdvancementDialog(item, advancementKey) {
  if (!advancementKey || !!!item.system.advancements[advancementKey]) {
    advancementKey = generateKey();
    const advancement = createNewAdvancement();
    advancement.key = advancementKey;
    await updateAdvancement(item, advancement); 
  }
  const dialog = new AdvancementConfiguration(item, advancementKey, {title: `Configure Advancement`});
  dialog.render(true);
}

export function blueprintAdvancements(item) {
  switch(item.type) {
    case "class": return _classBlueprint(item);
    case "subclass": return _subclassBlueprint(item);
    case "ancestry": return _ancestryBlueprint(item);
    case "background": return _backgroundBlueprint(item);
  }

}

function _classBlueprint(item) {
  const advancements = {};
  advancements[generateKey()] = _baseAdvancement("Class Features", 1, false, false);
  advancements[generateKey()] = _baseAdvancement("Talent, Path Progression", 2, true, true);
  advancements[generateKey()] = _baseAdvancement("Talent, Path Progression", 4, true, true);
  advancements[generateKey()] = _baseAdvancement("Class Expert Feature", 5, false, false);
  advancements[generateKey()] = _baseAdvancement("Talent, Path Progression", 6, true, true);
  advancements[generateKey()] = _baseAdvancement("Talent, Path Progression", 8, true, true);
  advancements[generateKey()] = _baseAdvancement("Class Master Feature", 9, false, false);

  // Prestige Table
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 11, true, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 12, true, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 13, true, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 14, true, true);
  advancements[generateKey()] = _baseAdvancement("Epic Boon", 15, true, false, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 16, true, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 17, true, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 18, true, true);
  advancements[generateKey()] = _baseAdvancement("Prestige Path", 19, true, true);
  advancements[generateKey()] = _baseAdvancement("Epic Boon", 20, true, false, true);
  item.update({["system.advancements"]: advancements});
}

function _subclassBlueprint(item) {
  const advancements = {};
  advancements[generateKey()] = _baseAdvancement("Subclass Feature", 3, false, false);
  advancements[generateKey()] = _baseAdvancement("Subclass Expert Feature", 7, false, false);
  advancements[generateKey()] = _baseAdvancement("Subclass Master Feature", 10, false, false);
  item.update({["system.advancements"]: advancements});
}

function _ancestryBlueprint(item) {
  const advancement = createNewAdvancement();
  advancement.name = `${item.name} Traits`;
  advancement.level = 0;
  advancement.customTitle = "Select Your Ancestry Traits";
  advancement.allowToAddItems = true;
  advancement.addItemsOptions.itemType = "ancestry";
  advancement.addItemsOptions.helpText = "Add more Ancestry Traits";
  advancement.mustChoose = true;
  advancement.pointAmount = 5;
  advancement.repeatable = true;
  advancement.repeatAt = [0,0,0,0,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  item.update({[`system.advancements.${generateKey()}`]: advancement});
}

function _backgroundBlueprint(item) {
  // Nothing to see here yet
}

function _baseAdvancement(name, level, pathProgress, talent, epicBoon) {
  const advancement = createNewAdvancement();

  advancement.name = name;
  advancement.level = level;
  advancement.progressPath = pathProgress;
  if (talent) {
    advancement.allowToAddItems = true;
    advancement.addItemsOptions.itemLimit = 1;
    advancement.addItemsOptions.itemType = "talent";
    advancement.addItemsOptions.helpText = "Add new Talent";
    advancement.talent = true;
  }
  if (epicBoon) {
    advancement.allowToAddItems = true;
    advancement.addItemsOptions.itemLimit = 1;
    advancement.addItemsOptions.itemType = "epic";
    advancement.addItemsOptions.helpText = "Add Epic Boon";
    advancement.talent = false;
  }
  return advancement;
}
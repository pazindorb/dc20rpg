import { addItemToActorInterceptor, modifiyItemOnActorInterceptor, removeItemFromActorInterceptor } from "../helpers/actors/itemsOnActor.mjs";
import { createTemporaryMacro, runTemporaryItemMacro, runTemporaryMacro } from "../helpers/macros.mjs";
import { gmCreate, gmDelete, gmUpdate } from "../helpers/sockets.mjs";
import { translateLabels } from "../helpers/utils.mjs";
import { RollDialog } from "../roll/rollDialog.mjs";
import { Area } from "../subsystems/area/area.mjs";
import { makeCalculations, shouldOverrideActionType } from "./item/item-calculations.mjs";
import { AgainstStatus, TargetModifier, Enhancement, Formula, ItemMacro, RollRequest } from "./item/item-creators.mjs";
import { initFlags } from "./item/item-flags.mjs";
import { enrichWithHelpers } from "./item/item-helpers.mjs";
import { prepareRollData } from "./item/item-rollData.mjs";

/**
 * Extend the basic Item with some very simple modifications.
 * @extends {Item}
 */
export class DC20RpgItem extends Item {

  get itemKey() {
    return this.system.itemKey;
  }

  get isAttack() {
    return this.system.actionType === "attack";
  }

  get isMartialAttack() {
    return this.isAttack && this.system.attack.checkType === "martial";
  }

  get isSpellAttack() {
    return this.isAttack && this.system.attack.checkType === "spell";
  }

  get isCheck() {
    return this.system.actionType === "check";
  }

  get isMonsterTrait() {
    return this.system?.monsterTrait?.traitValue != null && this.system?.featureType === "monster";
  }

  get checkKey() {
    const actionType = this.system.actionType;
    if (actionType === "attack") return "att";
    if (actionType === "check") return this.system.check.checkKey;
    return null;
  }

  get allEffects() {
    const effects = [];
    for (const effect of this.effects) {
      effects.push(effect);
    }
    return effects;
  }

  get allEnhancements() {
    return this.enhancements.all;
  }

  get activeEnhancements() {
    return this.enhancements.active;
  }

  get toggleable() {
    return !!this.system.toggle?.toggleable
  }

  get toggledOn() {
    return this.toggleable && this.system.toggle?.toggledOn;
  }

  get equippable() {
    return this.system?.statuses?.equipped !== undefined;
  }

  get equipped() {
    return !!this.system?.statuses?.equipped;
  }

  get identified() {
    if (!!!this.system.statuses) return true;
    else return this.system.statuses.identified;
  }

  get sdmg() {
    return this.actor?.system?.scaling?.damage || 0;
  }

  get sheal() {
    return this.actor?.system?.scaling?.healing || 0;
  }

  /**
   * Augment the basic Item data model with additional dynamic data.
   */
  prepareData() {
    // As with the actor class, items are documents that can have their data
    // preparation methods overridden (such as prepareBaseData()).
    super.prepareData();
  }

  prepareBaseData() {
    super.prepareBaseData();
    initFlags(this);
  }
 
  prepareDerivedData() {
    makeCalculations(this);
    translateLabels(this);
    enrichWithHelpers(this);
    shouldOverrideActionType(this);
    this.prepared = true; // Mark item as prepared
  }

  /**
   * Prepare a data object which is passed to any Roll formulas which are created related to this Item
   * @private
   */
  getRollData() {
    const data = {...super.getRollData()}
    return prepareRollData(this, data);
  }

  async roll(options={}) {
    return await RollDialog.open(this.actor, this, options);
  }
  
  getEffectById(id) {
    return this.effects.get(id);
  }

  getEffectByName(name) {
    return this.effects.getName(name);
  }

  getEffectByKey(effectKey) {
    return this.effects.find(effect => effect.system.effectKey === effectKey);
  }

  //======================================
  //=           CRUD OPERATIONS          =
  //======================================
  static async gmCreate(data={}, operation={}) {
    return await gmCreate(data, operation, this);
  }

  async gmUpdate(data={}, operation={}) {
    return await gmUpdate(data, operation, this);
  }

  async gmDelete(operation={}) {
    return await gmDelete(operation, this);
  }

  async _preCreate(data, options, user) {
    // Clear equipped and attuned
    if (data?.system?.statuses?.slotLink) {
      this.updateSource({system: {
        statuses: {
          slotLink: {category: "", key: ""},
          equipped: false,
          attuned: false
        }
      }})
    }
    super._preCreate(data, options, user);
  }

  async _onCreate(data, options, userId) {
    const onCreateReturn = super._onCreate(data, options, userId);
    if (userId === game.user.id && this.actor) {
      if (!options.skipMacro) await runTemporaryItemMacro(this, "onCreate", this.actor);
      await addItemToActorInterceptor(this, this.actor);

      // Handle adding keywords
      if (this.system.keyword?.key && !options.fromAdvancement && !!options.skipMacro) {
        await this.actor.keywords.add(this.system.keyword, this);
      }
    }
    return onCreateReturn;
  }

  _onUpdate(changed, options, userId) {
    super._onUpdate(changed, options, userId);
    if (userId === game.user.id && this.actor) {
      modifiyItemOnActorInterceptor(this, changed, this.actor);
    }
  }

  async _preDelete(options={}, user) {
    // We are not removing infusions on transfer as those items are created on another actor
    if (this.infusions?.active && !options.transfer) { 
      for (const infusion of Object.values(this.infusions.active)) {
        await infusion.remove();
      }
    }
    if (this.actor) {
      if (!options.skipMacro) await runTemporaryItemMacro(this, "preDelete", this.actor);
      await removeItemFromActorInterceptor(this, this.actor);

      // Handle removing keywords
      if (this.system.keyword?.key && !options.skipMacro) {
        const keyword = this.actor.keywords.get(this.system.keyword?.key);
        if (keyword) await keyword.removeItem(this.id);
      }
    }
    return await super._preDelete(options, user);
  }

  toDragData() {
    const dragData = super.toDragData();
    if (this.actor) {
      dragData.actorType = this.actor.type;
    }
    return dragData;
  }

  //=========================
  //          AREA          =
  //=========================
  async createArea(area={}, areaKey) {
    return await Area.create(area, {parent: this, key: areaKey});
  }
  async removeArea(key) {
    await this.update({[`system.areas.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getAreaObjectExample() {
    return new Area();
  }

  //=========================
  //        FORMULAS        =
  //=========================
  async createFormula(formula={}, formulaKey) {
    return await Formula.create(formula, {parent: this, key: formulaKey});
  }
  async removeFormula(key) {
    await this.update({[`system.formulas.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getFormulaObjectExample() {
    return new Formula();
  }

  //==========================
  //       ROLL REQUEST      =
  //==========================
  async createRollRequest(rollRequest={}, rollRequestKey) {
    return await RollRequest.create(rollRequest, {parent: this, key: rollRequestKey});
  }
  async removeRollRequest(key) {
    await this.update({[`system.rollRequests.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getRollRequestObjectExample() {
    return new RollRequest();
  }

  //============================
  //       AGAINST STATUS      =
  //============================
  async createAgainstStatus(againstStatus={}, againstStatusKey) {
    return await AgainstStatus.create(againstStatus, {parent: this, key: againstStatusKey});
  }
  async removeAgainstStatus(key) {
    await this.update({[`system.againstStatuses.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getAgainstStatusObjectExample() {
    return new AgainstStatus();
  }

  //==========================
  //       ENHANCEMENTS      =
  //==========================
  async createNewEnhancement(enhancement={}, enhancementKey) {
    return await Enhancement.create(enhancement, {parent: this, key: enhancementKey});
  }
  async removeEnhancement(key) {
    await this.update({[`system.enhancements.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getEnhancementObjectExample() {
    return new Enhancement(this);
  }

  //============================
  //      TARGET MODIFIERS     =
  //============================
  async createNewTargetModifier(targetModifier={}, targetModifierKey) {
    return await TargetModifier.create(targetModifier, {parent: this, key: targetModifierKey});
  }
  async removeTargetModifier(key) {
    await this.update({[`system.targetModifiers.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getTargetModifierObjectExample() {
    return new TargetModifier();
  }

  //==========================
  //        ITEM MACRO       =
  //==========================
  async createNewItemMacro(macroObject={}, macroKey) {
    return await ItemMacro.create(macroObject, {parent: this, key: macroKey});
  }
  async removeItemMacro(key) {
    await this.update({[`system.macros.${key}`]: new foundry.data.operators.ForcedDeletion()});
  }
  getMacroObjectExample() {
    return new ItemMacro();
  }

  editItemMacro(key) {
    const command = this.system.macros[key]?.command;
    if (!command === undefined) return;
    const macro = createTemporaryMacro(command, this, {itemUuid: this.uuid, updatePath: `system.macros.${key}.command`});
    macro.canUserExecute = (user) => false;
    macro.sheet.render(true);
  }

  async callMacro(trigger, additionalFields, preventGlobalCall) {
    await runTemporaryItemMacro(this, trigger, this.actor, additionalFields, preventGlobalCall);
  }

  async callMacroWithKey(key, additionalFields={}) {
    const macro = this.system.macros[key];
    if (!macro || !macro.command) {
      ui.notifications.error(`Macro with '${key}' doesn't exist.`)
      return;
    }
    return await runTemporaryMacro(macro.command, this, {item: this, actor: this.parent, ...additionalFields});
  }

  hasMacroForTrigger(trigger, skipInfusion) {
    if (skipInfusion && this.type === "infusion") return;

    const macros = this.system.macros;
    if (!macros) return false;
    
    for (const macro of Object.values(macros)) {
      if (macro.trigger === trigger && !macro.disabled) return true;
    }
    return false;
  }

  async updateShortInfo(text) {
    return await this.gmUpdate({["system.shortInfo"]: text});
  }

  //==========================
  //       TOGGLE ITEM       =
  //==========================
  async toggle(options={forceOn: false, forceOff: false}) {
    if (!this.system?.toggle?.toggleable) return;

    let newState = !this.system.toggle.toggledOn;
    if (options.forceOn) newState = true;
    else if (options.forceOff) newState = false;

    const fields = {on: newState, off: !newState, equipping: false, stateChange: {prevent: false}};
    await runTemporaryItemMacro(this, "onItemToggle", this.actor, fields);
    if (fields.stateChange.prevent) return;
    await this.gmUpdate({["system.toggle.toggledOn"]: newState});

    // Handle crating linked areas - przenieść to, chyba do tokena 
    if (newState) this.#handleAreaPlacement();
    else this.#handleAreaRemoval();
  }

  async #handleAreaPlacement() {
    if (!this.actor) return;
    const token = this.actor.getActiveTokens()[0];
    if (token) await token.toggleableAreaCheck(this);
  }

  async #handleAreaRemoval() {
    if (!this.actor) return;
    const token = this.actor.getActiveTokens()[0];
    if (!token) return;

    const regions = token.document.regions
            .filter(region => region.attachment?.token?.id === token.id)
            .filter(region => region.flags.dc20rpg.toggledBy === this.id);
    for (const region of regions) await region.delete();
  }

  async equip(options={forceEquip: false, forceUneqip: false}) {
    if (!this.system?.statuses?.hasOwnProperty("equipped")) return;
    
    let newState = !this.system?.statuses?.equipped;
    if (options.forceEquip) newState = true;
    else if (options.forceUneqip) newState = false;

    // If linked with slot use actor method instead
    const slotLink = options.slot || this.system.statuses.slotLink;
    const slotLinkProvided = slotLink?.category && slotLink?.key;
    const hasEquipmentSlots = !!this.actor?.system?.equipmentSlots;

    // If slot link was not provided we want to identify where this item could go
    if (hasEquipmentSlots && slotLink?.predefined && !slotLinkProvided) {
      const slot = this.actor.equipmentSlots[slotLink.predefined].freeSlot();
      await slot.equip(this);
    }
    else if (hasEquipmentSlots && slotLinkProvided) {
      const slot = this.actor.equipmentSlots[slotLink.category].slots[slotLink.key];
      if (newState) await slot.equip(this);
      else await slot.unequip();
    }
    else {
      // Cumbersome: It takes 1 AP to draw, stow, or pick up this Weapon.
      if (this.system.properties?.cumbersome?.active) {
        if (!this.actor.resources.ap.checkAndSpend(1)) return;
      }
      // Reload: Weapon gets unloaded when you take it of
      if (this.system.properties?.reload?.active && newState === false) {
        await this.reloadable.unload();
      }
      // Update equipped stataus
      const fields = {on: newState, off: !newState, equipping: true, stateChange: {prevent: false}};
      await runTemporaryItemMacro(this, "onItemToggle", this.actor, fields);
      if (fields.stateChange.prevent) return;
      await this.update({["system.statuses.equipped"]: newState});
    }
  }
}

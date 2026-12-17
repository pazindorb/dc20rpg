import { prepareActiveEffects, prepareStatusContext } from "../helpers/effects.mjs";
import { duplicateData, prepareCharacterData, prepareCommonData, prepareCompanionData, prepareNpcData, prepareStorageData } from "./actor-sheet/data.mjs";
import { onSortItem, prepareCompanionTraits, prepareItemsForCharacter, prepareItemsForNpc, prepareItemsForStorage, sortMapOfItems } from "./actor-sheet/items.mjs";
import { activateTrait, changeLevel, createTrait, deactivateTrait, deleteTrait, editTrait, handleStackableItem, rerunAdvancement } from "../helpers/actors/itemsOnActor.mjs";
import { fillPdfFrom } from "../helpers/actors/pdfConverter.mjs";
import { SimplePopup } from "../dialogs/simple-popup.mjs";
import { itemTransfer } from "../helpers/actors/storage.mjs";
import { DC20RpgItem } from "../documents/item.mjs";
import { collectWarning, getForActorType } from "./actor-sheet/actor-sheet-helper.mjs";
import { getValueFromPath, toSelectOptions } from "../helpers/utils.mjs";
import { ActionSelect } from "../dialogs/action-select.mjs";
import { RollSelect } from "../dialogs/roll-select.mjs";
import { createItemBrowser } from "../dialogs/compendium-browser/item-browser.mjs";
import DC20RpgActiveEffect from "../documents/activeEffect.mjs";
import { resourceConfigDialog } from "../dialogs/resource-config.mjs";
import { MonsterCreatorDialog } from "../dialogs/monster-creator.mjs";
import { RestDialog } from "../dialogs/rest.mjs";
import { keywordEditor } from "../dialogs/keyword-editor.mjs";
import { createMixAncestryDialog } from "../dialogs/mix-ancestry.mjs";
import { openItemCreator } from "../dialogs/item-creator.mjs";
import { getActorsForUser, userSelector } from "../helpers/users.mjs";
import { createTransferDialog } from "../dialogs/transfer.mjs";
import { openDaExportDialog } from "../npc-pdf-builder-exporter/npc-pdf-export.mjs";

export class DC20RpgActorSheet extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2) {
  sheetFlags = {
    subtab: "skills",
    skillTab: "all",
    editMode: false
  };

  /** @override */
  static DEFAULT_OPTIONS = {
    ...super.DEFAULT_OPTIONS,
    form: {
      submitOnChange: true,
      closeOnSubmit: false
    },
    position: {
      width: 500,
      height: 600
    },
    classes: ["dc20rpg themed actor-v13"],
  }

  /** @override */
  static PARTS = {
    header: {template: "systems/dc20rpg/templates/sheets/actor/header.hbs"},
    pcHeader: {template: "systems/dc20rpg/templates/sheets/actor/pcHeader.hbs", scrollable: [".scrollable"]},
    pcCore: {template: "systems/dc20rpg/templates/sheets/actor/pcCore.hbs", scrollable: [".scrollable"]},
    storageHeader: {template: "systems/dc20rpg/templates/sheets/actor/storageHeader.hbs", scrollable: [".scrollable"]},
    storageCore: {template: "systems/dc20rpg/templates/sheets/actor/storageCore.hbs", scrollable: [".scrollable"]},
    inventory: {template: "systems/dc20rpg/templates/sheets/actor/inventory.hbs", scrollable: [".scrollable"]},
    features: {template: "systems/dc20rpg/templates/sheets/actor/features.hbs", scrollable: [".scrollable"]},
    known: {template: "systems/dc20rpg/templates/sheets/actor/known.hbs", scrollable: [".scrollable"]},
    core: {template: "systems/dc20rpg/templates/sheets/actor/core.hbs", scrollable: [".scrollable", ".custom-resource-wrapper"]},
    effects: {template: "systems/dc20rpg/templates/sheets/actor/effects.hbs", scrollable: [".scrollable"]},
    loot: {template: "systems/dc20rpg/templates/sheets/actor/loot.hbs", scrollable: [".scrollable"]},
    traits: {template: "systems/dc20rpg/templates/sheets/actor/traits.hbs", scrollable: [".scrollable"]},
    config: {template: "systems/dc20rpg/templates/sheets/actor/config.hbs", scrollable: [".scrollable"]},
    pcConfig: {template: "systems/dc20rpg/templates/sheets/actor/pcConfig.hbs", scrollable: [".scrollable"]},
    description: {template: "systems/dc20rpg/templates/sheets/actor/description.hbs", scrollable: [".scrollable"]},
  }

  /** @override */
  static TABS = {
    sheet: {
      tabs: [
        {id: "pcCore", icon: "fa-solid fa-list-ul"},
        {id: "inventory", icon: "fa-solid fa-box"},
        {id: "features", icon: "fa-solid fa-book"},
        {id: "known", icon: "fa-solid fa-hand-sparkles"},
        {id: "core", icon: "fa-solid fa-list-ul"},
        {id: "effects", icon: "fa-solid fa-person-rays"},
        {id: "traits", icon: "fa-solid fa-box"},
        {id: "loot", icon: "fa-solid fa-sack"},
        {id: "description", icon: "fa-solid fa-feather"},
        {id: "pcConfig", icon: "fa-solid fa-gear"},
        {id: "config", icon: "fa-solid fa-gear"},
      ],
      initial: "core",
      labelPrefix: "ACTOR.TABS",
    }
  };

  constructor(options = {}) {
    super(options);
    if (this.actor.type === "character") this.tabGroups.sheet = "pcCore";
    if (this.actor.type === "storage") this.tabGroups.sheet = "storageCore";
  }

  /** @override */
  _initializeApplicationOptions(options) {
    const initialized = super._initializeApplicationOptions(options);
    const colorTheme = game.settings.get("core", "uiConfig").colorScheme.applications;
    initialized.classes.push(`theme-${colorTheme}`);
    initialized.classes.push(options.document.type);
    initialized.window.resizable = true;
    initialized.window.icon = getForActorType(options.document.type, "icon");
    if (options.document.type === "character") {
      initialized.position.width = 700;
      initialized.position.height = 700;
    }

    initialized.actions.keyword = () => keywordEditor(this.actor);
    initialized.actions.rest = () => RestDialog.open(this.actor);
    initialized.actions.heldAction = () => this.actor.heldAction.trigger();
    initialized.actions.monsterCreator = (event) => {event.preventDefault(); MonsterCreatorDialog.open({actor: this.actor});}
    initialized.actions.basicAction = () => ActionSelect.open(this.actor);
    initialized.actions.basicRoll = () => RollSelect.open(this.actor, {basic: true, save: true, attribute: true, skill: true, trade: this.actor.type === "character"});
    initialized.actions.deathSave = () => this.actor.rollDeathSave();
    
    initialized.actions.removeOwner = () => this.actor.update({["system.companionOwnerId"]: ""});
    initialized.actions.addOwner = this._onAddCompanionOwner;
    initialized.actions.levelUp = this._onLevelUp;
    initialized.actions.levelDown = this._onLevelDown;
    initialized.actions.rerun = this._onLevelRerun;

    initialized.actions.help = this._onHelpAction;
    initialized.actions.spend = this._onSpendResource;
    initialized.actions.regain = this._onRegainResource;
    initialized.actions.spendRestPoint = this._onSpendRestPoint;
    initialized.actions.roll = this._onRoll;
    initialized.actions.showImg = this._onShowImg;
    initialized.actions.sheetEdit = this._onEditSheetFlag;
    initialized.actions.createTable = this._onCreateTable;
    initialized.actions.deleteTable = this._onDeleteTable;
    initialized.actions.reorder = this._onReorderTable;
    initialized.actions.compendium = this._onCompendiumBrowser;
    initialized.actions.config = this._onConfig;
    initialized.actions.createItem = this._onItemCreate;

    initialized.actions.rollItem = this._onRollItem;
    initialized.actions.rechargeItem = this._onRechargeItem;
    initialized.actions.triggerKeyword = this._onTriggerKeyword;
    initialized.actions.equip = this._onEquip;
    initialized.actions.toggle = this._onToggle;
    initialized.actions.macro = this._onMacro;
    initialized.actions.edit = this._onEdit;
    initialized.actions.delete = this._onDelete;
    initialized.actions.copy = this._onCopy;
    initialized.actions.trait = this._onTrait;
    initialized.actions.itemCreator = this._onItemCreator;
    initialized.actions.swapRepeatable = this._onSwapRepeatable;

    initialized.actions.expertise = this._onExpertiseToggle;
    initialized.actions.masteryToggle = this._onMasteryToggle;
    initialized.actions.addSkill = this._onAddSkill;
    initialized.actions.removeSkill = this._onRemoveSkill;
    initialized.actions.convert = this._onConvertPoints;
    initialized.actions.attribute = this._onAttribute;
    initialized.actions.savePoint = this._onSavePoint;

    initialized.actions.addResource = this._onAddCustomResource;
    initialized.actions.removeResource = this._onRemoveCustomResource;
    initialized.actions.editResource = this._onEditCustomResource;

    initialized.actions.effectToggle = this._onEffectToggle;
    initialized.actions.manualEffect = this._onManualTrigger;
    initialized.actions.createEffect = this._onEffectCreate;
    initialized.actions.toggleStatus = this._onStatusToggle;

    initialized.actions.addSlot = this._onAddSlot;
    initialized.actions.deleteSlot = this._onDeleteSlot;
    initialized.actions.transfer = this._onTransfer;
    
    return initialized;
  }

  // ================= CONTEXT MENU ===================
  _getHeaderControls() {
    return [
      ...super._getHeaderControls(),
      {
        label: "DC20.PDF",
        icon: "fa-solid fa-file-pdf",
        visible: ["character", "npc", "companion"].includes(this.actor.type),
        onClick: () => {
          if (this.actor.type === "character") {
            fillPdfFrom(this.actor);
          }
          else {
            openDaExportDialog(this.actor);
          }
        }
      }
    ];
  }

  _getContextMenuOptions() { 
    const options = [];
    // Equippment Slots
    if (this.actor.type === "character") this._fillEquipmentSlots(options);

    // Equippable
    options.push({
      label: "dc20rpg.sheet.itemTable.unequipItem",
      icon: '<i class="fa-solid fa-suitcase-rolling"></i>',
      visible: target => {
        if (this.actor.type !== "character") return false;
        const object = this.#getObjectFrom(target.dataset, true);
        if (!(object instanceof Item)) return false;
        if (!object.equippable) return false; 
        return object.equipped;
      },
      onClick: (event, target) => this._onEquip(event, target)
    });
    options.push({
      label: "dc20rpg.sheet.itemTable.equipItem",
      icon: '<i class="fa-solid fa-suitcase-rolling"></i>',
      visible: target => {
        if (this.actor.type !== "character") return false;
        const object = this.#getObjectFrom(target.dataset, true);
        if (!(object instanceof Item)) return false;
        if (!object.equippable) return false; 
        return !object.equipped;
      },
      onClick: (event, target) => this._onEquip(event, target)
    });

    // Favoritable
    options.push({
      label: "dc20rpg.sheet.favoriteAdd",
      icon: '<i class="fa-regular fa-star"></i>',
      visible: target => {
        if (this.actor.type !== "character") return false;
        const object = this.#getObjectFrom(target.dataset, true);
        if (!(object instanceof Item)) return false;
        if (object.system.unique) return false;          
        return !object?.flags?.dc20rpg?.favorite;
      },
      onClick: (event, target) => this._onMarkFavorite(event, target)
    });
    options.push({
      label: "dc20rpg.sheet.favoriteRemove",
      icon: '<i class="fa-solid fa-star"></i>',
      visible: target => {
        if (this.actor.type !== "character") return false;
        const object = this.#getObjectFrom(target.dataset, true);
        if (!(object instanceof Item)) return false;
        if (object.system.unique) return false;    
        return object?.flags?.dc20rpg?.favorite;
      },
      onClick: (event, target) => this._onMarkFavorite(event, target)
    });

    // Default
    options.push({
      label: "dc20rpg.sheet.edit",
      icon: '<i class="fa-solid fa-pen-to-square"></i>',
      visible: target => this.#getObjectFrom(target.dataset, true),
      onClick: (event, target) => this._onEdit(event, target)
    });
    options.push({
      label: "dc20rpg.sheet.copy",
      icon: '<i class="fa-solid fa-copy"></i>',
      visible: target => {
        const object = this.#getObjectFrom(target.dataset, true);
        const isItem = object instanceof Item;
        const unique = object?.system?.unique;
        return isItem && !unique;
      },
      onClick: (event, target) => this._onCopy(event, target)
    });
    options.push({
      label: "dc20rpg.sheet.delete",
      icon: '<i class="fa-solid fa-trash"></i>',
      visible: target => this.#getObjectFrom(target.dataset, true),
      onClick: (event, target) => this._onDelete(event, target)
    });

    return options;
  }

  _fillEquipmentSlots(options) {
    const actor = this.actor;
    const slots = this.actor.equipmentSlots;
    const categories = ["weapon", "head", "neck", "mantle", "body", "waist", "hand", "ring", "feet", "trinket"];

    for (const category of categories) {
      slots[category].getItemsForSlot().forEach(item => 
        options.push({
          label: `${game.i18n.localize("dc20rpg.sheet.itemTable.equip")}: ${item.name}`,
          icon: `<img src=${item.img} / style="width: 20px; height: 20px; margin-right: 3px;">`,
          visible: target => {
            if (this.actor.type !== "character") return false;
            if (!target.classList.contains("slot")) return false;
            if (target.classList.contains("full")) return false;
            return target.dataset.category === category;
          },
          onClick: (event, target) => {
            const dataset = target.dataset;
            actor.equipmentSlots[category].slots[dataset.key].equip(item);
          }
        })
      )
    }
  }

  // ================= CONTEXT MENU ===================

  // ==================== RENDER =====================
  /** @override */
  async _renderFrame(options) {
    const frame = await  super._renderFrame(options);
    if (this.actor.type !== "storage") {
      frame.appendChild(this.#navTabElement());
    }
    frame.appendChild(PDE.TooltipCreator.getTooltipHtml());
    return frame;
  }

  #navTabElement() {
    const tabs = this._prepareTabs("sheet")
    const nav = document.createElement("nav");

    nav.id = "actor-sheet-nav";
    nav.classList.add("actor-sheet-tabs");
    nav.classList.add("tabs");
    nav.setAttribute("data-group", "sheet");
    let innerHTML = ""
    for (const tab of Object.values(tabs)) {
      innerHTML += `
      <a class="tab-element ${tab.cssClass || ''}" data-action="tab" data-group="sheet" data-tab="${tab.id}" data-tooltip="${game.i18n.localize(tab.label)}">
        <i class="${tab.icon}"></i>
      </a>
      `
    }

    nav.innerHTML = innerHTML;
    return nav;
  }

  /** @override */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    const allowed = new Set(getForActorType(this.actor.type, "tabs"));
    return Object.fromEntries(Object.entries(parts).filter(([part]) => allowed.has(part)));
  }

  /** @override */
  changeTab(tab, group, options) {
    if (group !== "sheet") super.changeTab(tab, group, options);
    this.#changeTabCustom(tab, group, options);
  }

  #changeTabCustom(tab, group, {event, navElement, force=false, updatePosition=true}={}) {
    if ( !tab || !group ) throw new Error("You must pass both the tab and tab group identifier");
    if ( (this.tabGroups[group] === tab) && !force ) return;  // No change necessary
    const tabElement = this.element.querySelector(`.tabs [data-group="${group}"][data-tab="${tab}"]`);
    if ( !tabElement ) throw new Error(`No matching tab element found for group "${group}" and tab "${tab}"`);

    // Update tab navigation
    for ( const t of this.element.querySelectorAll(`.tabs [data-group="${group}"]`) ) {
      t.classList.toggle("active", t.dataset.tab === tab);
      if ( t instanceof HTMLButtonElement ) t.ariaPressed = `${t.dataset.tab === tab}`;
    }

    // Update tab contents
    for ( const section of this.element.querySelectorAll(`.tab[data-group="${group}"]`) ) {
      section.classList.toggle("active", section.dataset.tab === tab);
    }
    this.tabGroups[group] = tab;

    // Update automatic width or height
    if ( !updatePosition ) return;
    const positionUpdate = {};
    if ( this.options.position.width === "auto" ) positionUpdate.width = "auto";
    if ( this.options.position.height === "auto" ) positionUpdate.height = "auto";
    if ( !foundry.utils.isEmpty(positionUpdate) ) this.setPosition(positionUpdate);
  }

  /** @override */
  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    if (group !== "sheet") return tabs;

    const allowed = new Set(getForActorType(this.actor.type, "tabs"));
    for (const tab of Object.keys(tabs)) {
      if (!allowed.has(tab)) delete tabs[tab];
    }

    return tabs;
  }


  // ==================== CONTEXT =====================
  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.editMode = this.sheetFlags.editMode;
    context.sheetFlags = this.sheetFlags;

    duplicateData(context, this.actor);
    sortMapOfItems(context, this.actor.items);
    prepareCommonData(context);
    context.sortedAttributes = {
      mig: context.attributes.mig,
      agi: context.attributes.agi,
      cha: context.attributes.cha,
      int: context.attributes.int,
    }

    const actorType = this.actor.type;
    switch (actorType) {
      case "character": 
        context.warning = collectWarning(this.actor);
        prepareCharacterData(context);
        prepareItemsForCharacter(context, this.actor);
        break;
      case "npc": case "companion": 
        prepareNpcData(context);
        prepareItemsForNpc(context, this.actor);
        if (actorType === "npc") {
          context.isNPC = true;
        }
        if (actorType === "companion") {
          prepareCompanionData(context);
          prepareCompanionTraits(context, this.actor);
          context.companionOwner = this.actor.companionOwner;
        }
        break;
      case "storage": 
        this.position.width = 500;
        this.position.height = 600;
        prepareStorageData(context);
        prepareItemsForStorage(context, this.actor);
        break;
    } 
    prepareActiveEffects(this.actor, context);
    prepareStatusContext(this.actor, context);

    // Enrich text editors
    const TextEditor = foundry.applications.ux.TextEditor.implementation;
    context.enriched = {};
    context.enriched.journal = await TextEditor.enrichHTML(context.system.journal, {secrets:true, autoLink:true, lookupObject: this.actor});
    return context;
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this._createContextMenu(this._getContextMenuOptions, ".context-menu", {
      fixed: true,
      onOpen: () => ui.context.menuItems = this._getContextMenuOptions()
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.querySelectorAll('img[data-edit="img"]').forEach(element => {
      element.addEventListener("click", this._onEditImage.bind(this));
    });

    // Description
    this.element.querySelector(".description-box prose-mirror")?.addEventListener("save", () => {
      this.sheetFlags.editDescription = false;
      this.render();
    });

    // Drag and Drop
    new CONFIG.ux.DragDrop({
      dragSelector: ".draggable",
      permissions: {
        dragstart: this._canDragStart.bind(this),
        drop: this._canDragDrop.bind(this)
      },
      callbacks: {
        dragstart: this._onDragStart.bind(this),
        drop: this._onDrop.bind(this)
      }
    }).bind(this.element);
  }

  // ==================== LISTENERS =====================
  _attachFrameListeners() {
    super._attachFrameListeners();
    this.window.content.addEventListener("mouseover", this._onHover.bind(this));
    this.window.content.addEventListener("mouseout", this._onHover.bind(this));
    this.window.content.addEventListener("mousedown", this._onMouseDown.bind(this));
    this.window.content.addEventListener("change", this._onChange.bind(this));
  }

  // ================= LISTENER ACTIONS =================
  async _onMouseDown(event) {
    switch (event.which) {
      case 1: return await this._onLeftClick(event);
      case 2: return await this._onMiddleClick(event);
      case 3: return await this._onRightClick(event);
    }
  }

  async _onLeftClick(event) {
    const target = this.#getTarget(event.target, "ctype");
    const dataset = target.dataset;
    const cType = dataset.ctype;
    const path = dataset.path;
    const object = this.#getObjectFrom(target.dataset);
    if (!object) return;

    switch (cType) {
      case "activable": 
        const value = getValueFromPath(object, path);
        await object.update({[path]: !value});
        break;

      case "numeric-toggle":
        const number = getValueFromPath(object, path);
        await object.update({[path]: (number + 1)});
        break;
    }
  }

  async _onMiddleClick(event) {
    event.preventDefault();
    const target = this.#getTarget(event.target, "middleClick");
    const middleClick = target.dataset.middleClick;
    const object = this.#getObjectFrom(target.dataset);

    switch (middleClick) {
      case "sheet": if (object) object.sheet.render(true); break;
      case "stamina": this.actor.resources.stamina.regain("half"); break;
    }
  }

  async _onRightClick(event) {
    const target = this.#getTarget(event.target, "raction");
    const cTarget = this.#getTarget(event.target, "ctype");
    const dataset = target.dataset;

    switch (dataset.raction) {
      case "help": await this._onRemoveHelpDice(dataset); break;
      case "toggleStatus": await this._onStatusToggle(event, target, true); break;
      case "trait": await this._onTrait(event, target, true); break;
      case "spend": await this._onSpendResource(event, target); break;
      case "mix": await this._onMixAncestry(event, target); break;
      case "masteryToggle": await this._onMasteryToggle(event, target, true); break;
      case "savePoint": await this._onSavePoint(event, target, true); break;
      case "revert": await this._onRevertPoints(event, target); break;
    }

    switch (cTarget.dataset.ctype) {
      case "numeric-toggle":
        const path = cTarget.dataset.path;
        const number = getValueFromPath(this.actor, path);
        await this.actor.update({[path]: (number - 1)});
        break;
    }
  }

  async _onStatusToggle(event, target, down=false) {
    if (down) await this.actor.toggleStatusEffect(target.dataset.statusId, { active: false, extras: {} })
    else      await this.actor.toggleStatusEffect(target.dataset.statusId, { active: true, extras: {} });
  }

  async _onRemoveHelpDice(dataset) {
    const key = dataset.key;
    const confirmed = await SimplePopup.confirm("Do you want to remove that Help Dice?");
    if (confirmed) this.actor.help.clear(key);
  }

  async _onChange(event) {
    const target = this.#getTarget(event.target, "ctype");
    const dataset = target.dataset;
    const modified = this.#getObjectFrom(dataset);
    const cType = dataset.ctype;
    const path = dataset.path;
    const value = target.value;

    switch (cType) {
      case "multi-select": await this._onMultiSelectChange(path, value, target, modified); break;
      case "string": await modified.update({[path]: value}); break;
      case "numeric":  await this._onChangeNumeric(path, value, modified); break;
    }
  }

  async _onChangeNumeric(path, value, object) {
    const numeric = parseInt(value) || 0;
    await object.update({[path]: numeric})
  }
  
  async _onMultiSelectChange(path, value, target, modified) {
    if (!value) return;
    const index = target.options.selectedIndex;
    const label = target.options[index].text;
    const object = getValueFromPath(modified, path);
    object[value] = label;
    await modified.update({[path]: object});
    this.render();
  }

  _onEditImage(event) {
    event.preventDefault();
    event.stopPropagation();
    const path = event.target.dataset.path || "img";
    new FilePicker({
      type: "image",
      displayMode: "tiles",
      current: getValueFromPath(this.actor, path),
      callback: selectedPath => {
        if (selectedPath) this.actor.update({[path]: selectedPath});
      }
    }).render();
  }

  async _onHover(event) {
    const target = this.#getTarget(event.target, "hover");
    const dataset = target.dataset || {};
    const hover = dataset.hover;

    switch (hover) {
      case "tooltip": this._onTooltip(event, target, dataset); break;
    }
  }

  #getTarget(element, targetKey) {
    if (element.className === "window-content" || !element.parentElement) return element;
    if (element.dataset.hasOwnProperty(targetKey)) return element;
    return this.#getTarget(element.parentElement, targetKey);
  }

  #getObjectFrom(dataset, embedded=false) {
    if (dataset.itemId) {
      return this.actor.items.get(dataset.itemId);
    }
    else if (dataset.effectId) {
      return this.actor.getEffectById(dataset.effectId);
    }
    else if (dataset.traitKey) {
      const trait = this.actor.system.traits?.[dataset.traitKey];
      if (trait) return trait;
    }
    else if (embedded) return null; // In that case we dont want to return default (actor)
    return this.actor;
  }

  // ================== TOOLTIP ===================
  async _onTooltip(event, target, dataset) {
    const html = $(this.element);

    if (event.type !== "mouseover") {
      PDE.TooltipCreator.hideTooltip(event, html);
      return;
    }

    const object = await this._getTooltipObject(dataset, event);
    if (!object) return;

    const position = this._getTooltipPosition(event);
    const options = {position: position};

    if (dataset.header) options.header = dataset.header;
    if (dataset.img) options.img = dataset.img;
    PDE.TooltipCreator.showTooltipFor(object, event, html, options);
  }

  async _getTooltipObject(dataset, event) {
    if (dataset.statusId) {
      return await fromUuid(dataset.uuid);
    }
    if (dataset.itemId) {
      return this.actor.items.get(dataset.itemId);
    }
    if (dataset.effectId) {
      return this.actor.getEffectById(dataset.effectId);
    }
    if (dataset.traitKey) {
      const trait = this.actor.system.traits?.[dataset.traitKey];
      if (!trait) return null;
      return new Item(trait.itemData);
    }
    if (dataset.uuid) {
      return await fromUuid(dataset.uuid);
    }
  }
  
  /** 
   * If not provided it will be calcuated automatically.
   */
  _getTooltipPosition(event) {
    return null;
  }
   // ================== TOOLTIP ===================

   // ================== ACTIONS ===================
  _onShowImg(event, target) {
    new foundry.applications.apps.ImagePopout({ 
      src: this.actor.img,
      window: { title: this.actor.name}, 
      uuid: this.actor.uuid
    }).render(true);
  }

  _onEditSheetFlag(event, target) {
    const key = target.dataset.key;
    const textValue = target.dataset.value;
    if (textValue) {
      this.sheetFlags[key] = textValue;
    }
    else {
      const value = !!this.sheetFlags[key];
      this.sheetFlags[key] = !value;
    }
    this.render();
  }

  _onRoll(event, target) {
    const dataset = target.dataset;
    this.actor.roll(dataset.key, dataset.type, {quickRoll: event.shiftKey, customLabel: dataset.label})
  }

  _onSpendResource(event, target) {
    const dataset = target.dataset;
    const amount = parseInt(target.dataset.amount) || 1;
    const resource = this.actor.resources[dataset.resource];
    if (dataset.resource === "health") resource.spend(amount, true);
    else resource.checkAndSpend(amount);
  }

  _onRegainResource(event, target) {
    const dataset = target.dataset;
    const amount = parseInt(target.dataset.amount) || 1;
    const resource = this.actor.resources[dataset.resource];
    resource.regain(amount);
  }

  _onSpendRestPoint(event, target) {
    if (this.actor.resources.restPoints.checkAndSpend(1)) {
      this.actor.resources.health.regain(1);
    }
  }

  _onHelpAction(event, target) {
    if (this.actor.resources.ap.checkAndSpend(1)) {
      this.actor.help.prepare()
    }
  }

  async _onLevelUp(event, target) {
    await changeLevel(true, this.actor.class?.id, this.actor)
  }

  async _onLevelDown(event, target) {
    const confirmed = await SimplePopup.confirm("Do you want to level down?");
    if (confirmed) await changeLevel(false, this.actor.class?.id, this.actor)
  }

  async _onLevelRerun(event, target) {
    await rerunAdvancement(this.actor, this.actor.class?.id)
  }

  async _onMixAncestry(event, target) {
    const data = await createMixAncestryDialog();
    if (data) await DC20RpgItem.create(data, {parent: this.actor});
  }

  async _onAddCompanionOwner(event, target) {
    const options = {};
    game.actors.filter(actor => actor.type === "character" && actor.isOwner).forEach(actor => options[actor.id] = actor.name);

    const selected = await SimplePopup.select("Select Owner", options);
    if (!selected) return;
    this.actor.update({["system.companionOwnerId"]: selected})
  }

  _onCreateTable(event, target) {
    const tab = target.dataset.tab;
    const headers = this.actor.system.sheetData.header.order[tab];
    const order = Object.entries(headers)
                  .sort((a, b) => a[1].order - b[1].order)
                  .map(([a, b]) => b.order)
    const last = order[order.length - 1];
    const key = foundry.utils.randomID();
    const newTable = {name: "New Table", custom: true, order: last + 1}
    this.actor.update({[`system.sheetData.header.order.${tab}.${key}`] : newTable});
  }

  _onDeleteTable(event, target) {
    const tab = target.dataset.tab;
    const table = target.dataset.table;
    this.actor.update({[`system.sheetData.header.order.${tab}.${table}`]: new foundry.data.operators.ForcedDeletion()});
  }

  _onReorderTable(event, target) {
    const dataset = target.dataset;
    const headersOrdering = this.actor.system.sheetData.header.order;

    const currentOrder = headersOrdering[dataset.tab][dataset.current].order;
    const swappedOrder = headersOrdering[dataset.tab][dataset.swapped].order;
    headersOrdering[dataset.tab][dataset.current].order = swappedOrder;
    headersOrdering[dataset.tab][dataset.swapped].order = currentOrder;

    this.actor.update({[`system.sheetData.header.order`]: headersOrdering });
  }

  _onCompendiumBrowser(event, target) {
    const dataset = target.dataset;
    createItemBrowser(dataset.itemType, dataset.unlock !== "true", this.actor.sheet);
  }

  _onConfig(event, target) {
    this.sheetFlags.defenseClosed = true,
    this.sheetFlags.movementClosed = true,
    this.sheetFlags.sensesClosed = true,
    this.sheetFlags.dmgReductionClosed = true,
    this.sheetFlags.statusesClosed = true;
    this.sheetFlags.formulasClosed = true;

    let key = target.dataset.key;
    if (key === "reduction") key = "defense";

    if (["resistance", "immune", "vulnerability"].includes(key)) {
      this.sheetFlags.dmgReductionClosed = false,
      this.sheetFlags.statusesClosed = false;
    }
    else {
      this.sheetFlags[`${key}Closed`] = false;
    }
    
    this.changeTab("pcConfig", "sheet");
    this.render();
  }

  async _onItemCreate(event, target) {
    const tab = target.dataset.tab;
    let selectOptions = CONFIG.DC20RPG.DROPDOWN_DATA.creatableTypes;
    switch(tab) {
      case "inventory":   selectOptions = CONFIG.DC20RPG.DROPDOWN_DATA.inventoryTypes; break;
      case "features":    selectOptions = CONFIG.DC20RPG.DROPDOWN_DATA.featuresTypes; break;
      case "known":   selectOptions = CONFIG.DC20RPG.DROPDOWN_DATA.knownTypes; break;
    }

    const itemType = await SimplePopup.select(game.i18n.localize("dc20rpg.dialog.create.itemType"), selectOptions);
    if (!itemType) return;

    const itemData = {
      type: itemType,
      name: `New ${CONFIG.DC20RPG.DROPDOWN_DATA.creatableTypes[itemType]}`
    }
    DC20RpgItem.create(itemData, {parent: this.actor});
  }

  _onRollItem(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (!item) return;
    if (item.type === "infusion") this._onInfusionRoll(item);
    else item.roll();
  }

  async _onInfusionRoll(infusion) {
    if (this.actor.type !== "character") {
      ui.notifications.warn("Only player character can use infusion");
      return;
    }

    const items = this.actor.getAllItemsWithType(["weapon", "spellFocus", "consumable", "equipment"]);
    const itemId = await SimplePopup.select("Select Item to Infuse", toSelectOptions(items, "id", "name"));
    const item = this.actor.items.get(itemId);
    if (!item) return;
    item.infusions.apply(infusion, this.actor.uuid);
  }
  
  _onRechargeItem(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) item.use.regainCharges()
  }

  _onTriggerKeyword(event, target) {
    const keyword = this.actor.keywords.get(target.dataset.keyword);
    if (keyword) keyword.update(null, true);
  }

  _onEquip(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) item.equip();
  }

  _onToggle(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) item.toggle();
  }

  _onMacro(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) item.callMacro("onDemand");
  }

  _onEdit(event, target) {
    if (target.dataset.traitKey) return this._onEditTrait(target.dataset.traitKey);
    const object = this.#getObjectFrom(target.dataset, true);
    if (object) object.sheet.render(true);
  }

  _onDelete(event, target) {
    if (target.dataset.traitKey) return this._onDeleteTrait(target.dataset.traitKey);
    const object = this.#getObjectFrom(target.dataset, true);
    if (object) object.delete();
  }

  _onCopy(event, target) {
    const object = this.#getObjectFrom(target.dataset, true);
    if (object) DC20RpgItem.gmCreate(object.toObject(), {parent: this.actor});
  }

  _onTrait(event, target, deactivate=false) {
    if (deactivate) deactivateTrait(target.dataset.traitKey, this.actor);
    else activateTrait(target.dataset.traitKey, this.actor);
  }

  _onMarkFavorite(event, target) {
    const object = this.#getObjectFrom(target.dataset, true);
    if (object) {
      const favorite = object?.flags?.dc20rpg?.favorite;
      object.update({["flags.dc20rpg.favorite"]: !favorite});
    }
  }

  _onMasteryToggle(event, target, down=false) {
    const dataset = target.dataset;
    const obj = this.actor.skillAndLanguage[dataset.type][dataset.key];
    if (down) obj.masteryDown();
    else obj.masteryUp();
  }

  _onExpertiseToggle(event, target) {
    const dataset = target.dataset;
    this.actor.skillAndLanguage[dataset.type][dataset.key].expertiseToggle();
  }

  _onAddSkill(event, target) {
    const dataset = target.dataset;
    this.actor.skillAndLanguage.addCustom(dataset.type);
  }

  _onRemoveSkill(event, target) {
    const dataset = target.dataset;
    this.actor.skillAndLanguage.removeCustom(dataset.key, dataset.type);
  }

  _onConvertPoints(event, target) {
    const dataset = target.dataset;
    this.actor.skillAndLanguage.convertPoints(dataset.from, dataset.to, "convert", 2)
  }

  _onRevertPoints(event, target) {
    const dataset = target.dataset;
    this.actor.skillAndLanguage.convertPoints(dataset.to, dataset.from, "revert", 2)
  }

  _onAttribute(event, target) {
    const dataset = target.dataset;
    if (dataset.type === "increase") this.actor.attributes[dataset.key].increase();
    else this.actor.attributes[dataset.key].decrease();
  }

  _onSavePoint(event, target, decrease=false) {
    const dataset = target.dataset;
    if (decrease) this.actor.attributes[dataset.key].saveDecrease();
    else this.actor.attributes[dataset.key].saveIncrease();
  }

  async _onItemCreator(event, target) {
    const itemData = await openItemCreator(target.dataset.type);
    if (itemData) await DC20RpgItem.create(itemData, {parent: this.actor});
  }

  async _onAddSlot(event, target) {
    event.preventDefault();
    const category = await SimplePopup.select("Select Category", CONFIG.DC20RPG.DROPDOWN_DATA.equipmentSlots);
    if (!category) return;
    this.actor.equipmentSlots[category].addSlot();
  }

  _onDeleteSlot(event, target) {
    const dataset = target.dataset;
    this.actor.equipmentSlots[dataset.category].slots[dataset.key].delete();
  }

  async _onTransfer(event, target) {
    // Character version
    if (target.dataset.mode === "character") {
      const user = await userSelector(true);
      const traders = getActorsForUser(true, user);
      createTransferDialog(this.actor, traders, {lockFlexibleTrader: true});
    }

    // Storage version
    if (target.dataset.mode === "storage") {
      createTransferDialog(this.actor, getActorsForUser(true), {currencyOnly: true})
    }
  }

  _onSwapRepeatable(event, target) {
    const traitKey = target.dataset.traitKey
    const trait = this.actor.system?.traits[traitKey];
    if (!trait) return;
    this.actor.update({[`system.traits.${traitKey}.repeatable`]: !trait.repeatable})
  }

  async _onEditTrait(traitKey) {
    editTrait(traitKey, this.actor);
  }

  async _onDeleteTrait(traitKey) {
    deleteTrait(traitKey, this.actor);
  }

  _onEffectCreate(event, target) {
    const creationData = {
      name: this.actor.name,
      img: this.actor.img,
      origin: this.actor.uuid,
      disabled: false,
      flags: {dc20rpg: {}}
    }
    if (target.dataset.effectType === "temporary") creationData.duration = {rounds: 1};
    DC20RpgActiveEffect.create(creationData, {parent: this.actor});
  }

  _onEffectToggle(event, target) {
    const effect = this.actor.getEffectById(target.dataset.effectId);
    if (effect) effect.toggle();
  }

  _onManualTrigger(event, target) {
    const effect = this.actor.getEffectById(target.dataset.effectId);
    if (effect) effect.runManualEvent();
  }

  _onAddCustomResource(event, target) {
    this.actor.resources.createCustomResource();
  }

  _onEditCustomResource(event, target) {
    resourceConfigDialog(this.actor, target.dataset.key)
  }

  _onRemoveCustomResource(event, target) {
    this.actor.resources.removeCustomResource(target.dataset.key);
  }

   // ================== ACTIONS ===================

  // ================== DRAG AND DROP ===================
  _canDragDrop(selector) {
    if (this.actor.type === "storage") return true;
    else return super._canDragDrop(selector);
  }

  _canDragStart(selector) {
    if (this.actor.type === "storage") return true;
    else return super._canDragStart(selector);
  }

  _canRender(options) {
    if (this.actor.type === "storage") return true;
    else return super._canRender(options);
  }

  _onDragStart(event) {
    const dataset = event.currentTarget.dataset;
    if (dataset.type === "resource") {
      const resource = this.actor.system.resources.custom[dataset.key];
      resource.type = "Resource";
      resource.key = dataset.key;
      if (!resource) return;
      event.dataTransfer.setData("text/plain", JSON.stringify(resource));
    }
    if (dataset.type === "help") {
      const key = dataset.key;
      const helpDice = this.actor.system.help.active[key];

      if (helpDice) {
        const dto = {
          key: key,
          formula: helpDice.value,
          type: "help",
          actorId: this.actor.id,
          tokenId: this.actor?.token?.id,
        }
        event.dataTransfer.setData("text/plain", JSON.stringify(dto));
      }
      return;
    }
    if (dataset.effectId) {
      const effect = this.actor.getEffectById(dataset.effectId);
      if (effect) {
        event.dataTransfer.setData("text/plain", JSON.stringify(effect.toDragData()));
      }
      return;
    }
    super._onDragStart(event);
  }

  async _onDrop(event) {
    const droppedData  = event.dataTransfer.getData('text/plain');
    if (!droppedData) return;
    const droppedObject = JSON.parse(droppedData);
    event.actorType = droppedObject?.actorType;

    if (droppedObject?.fromContainer) {
      const container = await fromUuid(droppedObject.containerUuid);
      const itemKey = droppedObject.itemKey;
      await DC20RpgItem.create(droppedObject, {parent: this.actor});
      if (container) await container.update({[`system.contents.${itemKey}`]: new foundry.data.operators.ForcedDeletion()});
    }
    else await super._onDrop(event);
  }

  async _onDropItem(event, item) {
    const actorType = event.actorType;
    if ((this.actor.type === "storage" && actorType !== undefined) || actorType === "storage") {
      await itemTransfer(event, item, this.actor);
      return;
    }

    if (this.actor.type === "storage" && actorType === undefined) {
      if (!CONFIG.DC20RPG.DROPDOWN_DATA.inventoryTypes[item.type]) {
        ui.notifications.error("Storage actor can only store: 'weapons', 'equipment', 'consumables' and 'loot'");
        return;
      }
    }

    const onSelf = item.uuid.includes(this.actor.uuid);
    if (actorType !== undefined && CONFIG.DC20RPG.DROPDOWN_DATA.inventoryTypes[item.type] && !onSelf) {
      const selected = await SimplePopup.open("confirm", {confirmLabel: "Transfer", denyLabel: "Duplicate", message: "Do you want to transfer or duplicate this item?"});
      if (selected) {
        await itemTransfer(event, item, this.actor);
        return;
      }
    }

    // Create companion trait instead of an item
    if (this.actor.type === "companion") {
      const selected = await SimplePopup.open("confirm", {confirmLabel: "Companion Trait", denyLabel: "Standard Item", message: "Do you want to add this item as Companion Trait or Standard Item?"});
      if (selected) {
        const itemData = item.toObject();
        createTrait(itemData, this.actor);
        return;
      }
    }

    // Equipment Slots
    if (this.actor.type === "character") {
      let target = null;
      if (event?.target?.classList.contains("slot")) target = event.target;
      if (event?.target?.parentElement?.classList.contains("slot")) target = event.target.parentElement;
      if (target) {
        const dataset = target.dataset;
        this.actor.equipmentSlots[dataset.category].slots[dataset.key].equip(item);
      }
    }

    const stackable = item.system.stackable;
    if (stackable && onSelf) await handleStackableItem(item, this.actor, event, false);
    else await super._onDropItem(event, item);
  }

  async _onDropActor(event, data) {
    if (this.actor.type === "companion")this._onDropCompanionOwner(data);
    else return await super._onDropActor(event, data);
  }

  async _onDropCompanionOwner(data) {
    if (this.actor.system.companionOwnerId) {
      ui.notifications.warn("Owner of this companion already exist");
      return;
    }
    else {
      if (!data.uuid.startsWith("Actor")) {
        ui.notifications.warn("Owning actor must be stored insde of 'Actors' directory");
        return;
      }
      const companionOwner = await fromUuid(data.uuid);
      if (companionOwner?.type !== "character") {
        ui.notifications.warn("Only Player Character can be selected as an owner");
        return;
      }
      this.actor.update({["system.companionOwnerId"]: companionOwner.id});
    }
  }

  /** @override */
  _onSortItem(event, itemData) {
    onSortItem(event, itemData, this.actor);
  }
}

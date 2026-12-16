export function prepareColorPalette() {
  // Set color Palette
  const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
  let color = colorPalette[game.settings.get("dc20rpg", "selectedColor")];
  if (!color) color = colorPalette["default"];

  const root = document.documentElement.style;
  Object.entries(color).forEach(([key, color]) => root.setProperty(key, color));
}

export async function resetColorPalette() {
  await game.settings.set("dc20rpg", "colorPaletteStore", null);
  await game.settings.set("dc20rpg", "colorPaletteStore", defaultColorPalette());
}

export function defaultColorPalette() {
  return {
    default: _defaultColors(),
    color: _colorCoded(),
  }
}
function _defaultColors() {
  return {
    ['--primary-color']: "#741a89",
    ['--primary-light']: "#917996",
    ['--primary-dark']: "#5a265f",
    ['--primary-darker']: "#3f0344",
    
    ['--secondary-color']: "#c0c0c0",
    ['--secondary-dark']: "#646464",
    ['--secondary-darker']: "#262626",
    ['--secondary-lighter']: "#dfdfdf",
    ['--secondary-light-alpha']: "#dfdfdfcc",

    ['--table-1']: "#5a265f",
    ['--table-2']: "#48034e",

    ['--dark-red']: "#b20000",
    ['--unequipped']: "#c5c5c5a3",
    ['--equipped']: "#88a16f",
    ['--attuned']: "#c7c172",
    ['--activated-effect']: "#77adad",
    ['--item-selected']: "#ac45d5a6",

    ['--action-point']: "#610064",
    ['--stamina']: "#b86b0d",
    ['--mana']: "#124b8b",
    ['--health-point']: "#921a1a",
    ['--health']: "#138241",

    ['--health-bar']: "#6fde75",
    ['--temp-health-bar']: "#ccac7d",
    ['--stamina-bar']: "#e1d676",
    ['--mana-bar']: "#81a3e7",

    ['--crit']: "#0e8b1e",
    ['--crit-background']: "#4f9f5c",
    ['--fail']: "#b10000",
    ['--fail-background']: "#914a4a",

    // NPC Sheet
    ['--npc-main']: "#1f268d",
    ['--npc-main-light']: "#687eaf",
    ['--npc-main-lighter']: "#6876a7",
    ['--npc-main-dark']: "#0e1250",
    ['--npc-secondary']: "#c0c0c0",
    ['--npc-secondary-light']: "#dfdfdf",
    ['--npc-secondary-light-alpha']: "#dfdfdfcc",
    ['--npc-secondary-dark']: "#646464",
    ['--npc-secondary-darker']: "#262626",
    ['--npc-text-color-1']: "#ffffff",
    ['--npc-text-color-2']: "#000000",
    ['--npc-table-1']: "#353a81",
    ['--npc-table-2']: "#030b87",
    ['--npc-header-image-color']: "#2442c9a3",
    ['--npc-sidetab-image-color']: "#2442c9a3",

    // PC Sheet
    ['--pc-main']: "#5d178b",
    ['--pc-main-light']: "#534d69",
    ['--pc-main-lighter']: "#786188",
    ['--pc-main-dark']: "#2b0e50",
    ['--pc-secondary']: "#c0c0c0",
    ['--pc-secondary-light']: "#dfdfdf",
    ['--pc-secondary-light-alpha']: "#dfdfdfcc",
    ['--pc-secondary-dark']: "#646464",
    ['--pc-secondary-darker']: "#262626",
    ['--pc-text-color-1']: "#ffffff",
    ['--pc-text-color-2']: "#000000",
    ['--pc-table-1']: "#573085",
    ['--pc-table-2']: "#4e008f",
    ['--pc-header-image-color']: "#44116ba3",
    ['--pc-header-gradinet-1']: "#1a0335cc",
    ['--pc-header-gradinet-2']: "#4c0085cc",
    ['--pc-sidetab-image-color']: "#431169a3",
    ['--pc-unique-item-color']: "#ac45d5a6",

    // Storage Sheet
    ['--storage-main']: "#2a8d16",
    ['--storage-main-light']: "#82b861",
    ['--storage-main-lighter']: "#adc299",
    ['--storage-main-dark']: "#0f4e0e",
    ['--storage-secondary']: "#c0c0c0",
    ['--storage-secondary-light']: "#dfdfdf",
    ['--storage-secondary-light-alpha']: "#dfdfdfcc",
    ['--storage-secondary-dark']: "#646464",
    ['--storage-secondary-darker']: "#262626",
    ['--storage-text-color-1']: "#ffffff",
    ['--storage-text-color-2']: "#000000",
    ['--storage-table-1']: "#2e6926",
    ['--storage-table-2']: "#194805",
    ['--storage-header-image-color']: "#3c8316a3",
    ['--storage-sidetab-image-color']: "#3c8316a3",

    // Markers
    ['--mig']: "",
    ['--agi']: "",
    ['--cha']: "",
    ['--int']: "",
    ['--att']: "",
    ['--mar']: "",
    ['--spe']: "",
    ['--prime']: "",
    ['--default-damage']: "#7b0505",
    ['--default-healing']: "#01830c",
    ['--bludgeoning']: "#7b0505",
    ['--piercing']: "#7b0505",
    ['--slashing']: "#7b0505",
    ['--corrosion']: "#7b0505",
    ['--cold']: "#7b0505",
    ['--fire']: "#7b0505",
    ['--lightning']: "#7b0505",
    ['--poison']: "#7b0505",
    ['--radiant']: "#7b0505",
    ['--psychic']: "#7b0505",
    ['--umbral']: "#7b0505",
    ['--true']: "#7b0505",
    ['--heal']: "#01830c",
    ['--temporary']: "#01830c",
  }
}
function _colorCoded() {
  return {
    ['--primary-color']: "#741a89",
    ['--primary-light']: "#917996",
    ['--primary-dark']: "#5a265f",
    ['--primary-darker']: "#3f0344",
    
    ['--secondary-color']: "#c0c0c0",
    ['--secondary-dark']: "#646464",
    ['--secondary-darker']: "#262626",
    ['--secondary-lighter']: "#dfdfdf",
    ['--secondary-light-alpha']: "#dfdfdfcc",

    ['--table-1']: "#5a265f",
    ['--table-2']: "#48034e",

    ['--dark-red']: "#b20000",
    ['--unequipped']: "#c5c5c5a3",
    ['--equipped']: "#88a16f",
    ['--attuned']: "#c7c172",
    ['--activated-effect']: "#77adad",
    ['--item-selected']: "#ac45d5a6",

    ['--action-point']: "#610064",
    ['--stamina']: "#b86b0d",
    ['--mana']: "#124b8b",
    ['--health-point']: "#921a1a",
    ['--health']: "#138241",

    ['--health-bar']: "#6fde75",
    ['--temp-health-bar']: "#ccac7d",
    ['--stamina-bar']: "#e1d676",
    ['--mana-bar']: "#81a3e7",

    ['--crit']: "#0e8b1e",
    ['--crit-background']: "#4f9f5c",
    ['--fail']: "#b10000",
    ['--fail-background']: "#914a4a",

    // NPC Sheet
    ['--npc-main']: "#1f268d",
    ['--npc-main-light']: "#687eaf",
    ['--npc-main-lighter']: "#6876a7",
    ['--npc-main-dark']: "#0e1250",
    ['--npc-secondary']: "#c0c0c0",
    ['--npc-secondary-light']: "#dfdfdf",
    ['--npc-secondary-light-alpha']: "#dfdfdfcc",
    ['--npc-secondary-dark']: "#646464",
    ['--npc-secondary-darker']: "#262626",
    ['--npc-text-color-1']: "#ffffff",
    ['--npc-text-color-2']: "#000000",
    ['--npc-table-1']: "#353a81",
    ['--npc-table-2']: "#030b87",
    ['--npc-header-image-color']: "#2442c9a3",
    ['--npc-sidetab-image-color']: "#2442c9a3",

    // PC Sheet
    ['--pc-main']: "#5d178b",
    ['--pc-main-light']: "#534d69",
    ['--pc-main-lighter']: "#786188",
    ['--pc-main-dark']: "#2b0e50",
    ['--pc-secondary']: "#c0c0c0",
    ['--pc-secondary-light']: "#dfdfdf",
    ['--pc-secondary-light-alpha']: "#dfdfdfcc",
    ['--pc-secondary-dark']: "#646464",
    ['--pc-secondary-darker']: "#262626",
    ['--pc-text-color-1']: "#ffffff",
    ['--pc-text-color-2']: "#000000",
    ['--pc-table-1']: "#573085",
    ['--pc-table-2']: "#4e008f",
    ['--pc-header-image-color']: "#44116ba3",
    ['--pc-header-gradinet-1']: "#1a0335cc",
    ['--pc-header-gradinet-2']: "#4c0085cc",
    ['--pc-sidetab-image-color']: "#431169a3",
    ['--pc-unique-item-color']: "#ac45d5a6",

    // Storage Sheet
    ['--storage-main']: "#2a8d16",
    ['--storage-main-light']: "#82b861",
    ['--storage-main-lighter']: "#adc299",
    ['--storage-main-dark']: "#0f4e0e",
    ['--storage-secondary']: "#c0c0c0",
    ['--storage-secondary-light']: "#dfdfdf",
    ['--storage-secondary-light-alpha']: "#dfdfdfcc",
    ['--storage-secondary-dark']: "#646464",
    ['--storage-secondary-darker']: "#262626",
    ['--storage-text-color-1']: "#ffffff",
    ['--storage-text-color-2']: "#000000",
    ['--storage-table-1']: "#2e6926",
    ['--storage-table-2']: "#194805",
    ['--storage-header-image-color']: "#3c8316a3",
    ['--storage-sidetab-image-color']: "#3c8316a3",

    // Markers
    ['--mig']: "#d80808",
    ['--agi']: "#d1b308",
    ['--cha']: "#08b616",
    ['--int']: "#0c79df",
    ['--att']: "#a85bff",
    ['--mar']: "#e4a734",
    ['--spe']: "#1ed191",
    ['--prime']: "#ad03b3",
    ['--default-damage']: "#7b0505",
    ['--default-healing']: "#01830c",
    ['--bludgeoning']: "#080808",
    ['--piercing']: "#080808",
    ['--slashing']: "#080808",
    ['--corrosion']: "#6f440f",
    ['--cold']: "#083b85",
    ['--fire']: "#b54900",
    ['--lightning']: "#0e6559",
    ['--poison']: "#63751d",
    ['--radiant']: "#b19509",
    ['--psychic']: "#ab00a6",
    ['--umbral']: "#2b093d",
    ['--true']: "#7b0505",
    ['--heal']: "#01830c",
    ['--temporary']: "#737373",
  }
}

export class ColorSetting extends FormApplication {

  static async fillMissingPaletteValues() {
    const colorPalette = {...game.settings.get("dc20rpg", "colorPaletteStore")};
    const defaultPalette = defaultColorPalette();

    let anyChanges = false;
    Object.entries(colorPalette).forEach(([palKey, palette]) => {
      const form = defaultPalette[palKey] || defaultPalette.default;

      Object.entries(form).forEach(([colorKey, color]) => {
        if (!palette[colorKey]) {
          palette[colorKey] = color;
          anyChanges = true;
        }
      })
    })

    if (anyChanges) {
      await game.settings.set("dc20rpg", "colorPaletteStore", colorPalette);
      prepareColorPalette();
    }
  }

  constructor(dialogData = {title: "Color Palette Selection"}, options = {}) {
    super(dialogData, options);
    this.selectedKey = game.settings.get("dc20rpg", "selectedColor");
    this.liveRefresh = false;
  }

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      template: "systems/dc20rpg/templates/dialogs/color-settings.hbs",
      classes: ["dc20rpg", "dialog", "flex-dialog"],
      tabs: [{ navSelector: ".navigation", contentSelector: ".body", initial: "core" }],
    });
  }

  getData() {
    let selectedKey = this.selectedKey;
    let selected = this._getColor(selectedKey);
    if (!selected) {
      selectedKey = "default";
      selected = this._getColor(selectedKey);
    }
    return {
      canModify: !["default", "color"].includes(selectedKey), 
      choices: this._getColorChoices(),
      selectedKey: selectedKey,
      selected: this._groupColors(selected),
      userIsGM: game.user.isGM,
      liveRefresh: this.liveRefresh
    };
  }

  _groupColors(selected) {
    const core = {};
    const pc = {};
    const npc = {};
    const storage = {};
    const other = {};

    Object.entries(selected).forEach(([key, color]) => {
      if (key.startsWith("--pc")) pc[key] = color;
      else if (key.startsWith("--npc")) npc[key] = color;
      else if (key.startsWith("--storage")) storage[key] = color;
      else if (key.startsWith("--primary") || key.startsWith("--secondary")) core[key] = color;
      else other[key] = color;
    })
    return {
      core: core,
      pc: pc,
      npc: npc,
      storage: storage,
      other: other
    }
  }

  _getColorChoices() {
    const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
    const keys = {};
    for(let colorKey of Object.keys(colorPalette)) {
      keys[colorKey] = colorKey;
    }
    return keys;
  }

  _getColor(selectedKey) {
    const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
    return colorPalette[selectedKey];
  }

  _updateObject() {}

  _liveUpdateStyles() {
    if (!this.liveRefresh) return;
    const selectedColor = this._getColor(this.selectedKey);
    const root = document.documentElement.style
    Object.entries(selectedColor).forEach(([key, color]) => root.setProperty(key, color));
  }

   /** @override */
  activateListeners(html) {
    super.activateListeners(html);
    html.find(".selectable").change(ev => this._onSelection(ev));
    html.find(".save").click(ev => this._onSave(ev));
    html.find(".update").click(ev => this._onUpdate(ev, html));

    html.find('.add-new').click(ev => this._createNewColor(ev, html));
    html.find('.remove-selected').click(ev => this._removeSelected(ev));
    html.find('.live-refresh').click(ev => this._onLiveRefresh(ev));

    // Export/Import
    html.find('.export').click(() => this._onExport());
    html.find('.import').click(() => this._onImport());
  }

  async _createNewColor(event, html) {
    event.preventDefault();
    const newColorKey = html.find('.new-color-selector')[0].value;
    if (newColorKey && newColorKey !== "default" && newColorKey !== "color") {
      const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
      const dft = this._getColor("default");
      colorPalette[newColorKey] = dft;
      await game.settings.set("dc20rpg", "colorPaletteStore", colorPalette);
      this.selectedKey = newColorKey;
      this.render(true);
    }
    else {
      ui.notifications.error("You need to provide valid key first"); 
    }
  }

  async _removeSelected(event){
    event.preventDefault();
    const selectedKey = event.currentTarget.dataset.key;
    const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
    delete colorPalette[selectedKey];
    await game.settings.set("dc20rpg", "colorPaletteStore", colorPalette);
    this.selectedKey = "default";
    this.render(true);
  }

  _onSelection(event) {
    event.preventDefault();
    this.selectedKey = event.currentTarget.value;
    this._liveUpdateStyles();
    this.render(true);
  }

  async _onSave(event) {
    event.preventDefault();
    await game.settings.set("dc20rpg", "selectedColor", this.selectedKey);
    this.close();
  }

  async _onUpdate(event, html) {
    event.preventDefault();
    const selectedKey = this.selectedKey;
    const selected = this._getColor(selectedKey);
    const inputs = html.find('.update-color-value');

    Object.values(inputs).forEach(input => {
      if (input.dataset) {
        const key = input.dataset.key;
        const value = input.value;
        selected[key] = value;
      }
    })

    const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
    colorPalette[selectedKey] = selected;
    await game.settings.set("dc20rpg", "colorPaletteStore", colorPalette);
    this._liveUpdateStyles();
  }

  _onLiveRefresh(event) {
    event.preventDefault();
    this.liveRefresh = !this.liveRefresh;
    this._liveUpdateStyles();
    this.render(true);
  }

  _onExport() {
    const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
    const toExport = colorPalette[this.selectedKey];
    toExport.paletteKey = this.selectedKey;
    createTextDialog(JSON.stringify(toExport), "Export Palette");
  }

  async _onImport() {
    const toImport = await createTextDialog("", "Import Palette");
    if (toImport) {
      try {
        const newPalette = JSON.parse(toImport);
        const newKey = newPalette.paletteKey;
        delete newPalette.paletteKey;

        const colorPalette = game.settings.get("dc20rpg", "colorPaletteStore");
        if (colorPalette[newKey]) {
          ui.notifications.warn(`Color Palette with key '${newKey}' already exist.`); 
          return;
        }
        colorPalette[newKey] = newPalette;
        await game.settings.set("dc20rpg", "colorPaletteStore", colorPalette);
        this.selectedKey = newKey;
        this.render(true);
      } 
      catch(error) {
        ui.notifications.error(`Cannot import Color Palette - error: ${error}`); 
      }
    }
  }
}

async function createTextDialog(text, title) {
  return new Promise((resolve, reject) => {
    // Create the dialog
    let dialog = new Dialog({
      title: title,
      content: `
        <div>
          <textarea id="input-string" name="input-string" rows="5" style="width: 383px; height: 500px">${text}</textarea>
        </div>
      `,
      buttons: {
        submit: {
          icon: '<i class="fas fa-check"></i>',
          label: title,
          callback: (html) => {
            const userInput = html.find('[name="input-string"]').val();
            resolve(userInput);
          }
        },
      },
      default: "submit", 
    });
    dialog.render(true);
  });
}
export function capitalize(str) {
  if (!str) return "";
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

export function removeWhitespaces(str) {
  return str.replace(/\s/g, "");
}

/**
 * Remove all styles (style="XYZ") from text 
 */
export function clearStyles(text) {
  const regex = /style="[^"]*"/g;
  const clean = text.replace(regex, '');
  return clean;
}

/**
 * Checks if all elements in array are true;
 */
export function arrayOfTruth(array) {
  return array.every(element => element === true);
}

/**
 * Returns label for given key found in object containing keys and label pairs. 
 */
export function getLabelFromKey(key, labels) {
  if (!labels) return key;
  let label = labels[key];
  if (label) return label;
  else return key;
}

export function isParsableJson(string) {
  try {
    JSON.parse(string);
    return true;
  } catch (ignored) {
    return false;
  }
}

export function isPath(string) {
  return !isParsableJson(string) && string.includes(".");
}

/**
 * Returns value under given path for given object.
 * Example path: human.bodyParts.head.nose
 */
export function getValueFromPath(object, pathToValue) {
  for (var i=0, pathToValue=pathToValue.split('.'), length=pathToValue.length; i<length; i++){
    if (object === undefined || object === null) return;
    object = object[pathToValue[i]];
    if (object === undefined) return;
  };
  return object;
}

export function setValueForPath(object, path, value) {
  const keys = path.split('.');
  let currentObject = object;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];

    // If the key doesn't exist in the current object, create an empty object
    currentObject[key] = currentObject[key] || {};
    currentObject = currentObject[key];
  }

  // Set the value at the final key
  currentObject[keys[keys.length - 1]] = value;
}

export async function toggleUpOrDown(pathToValue, which, object, upperLimit, lowerLimit) {
  let value = getValueFromPath(object, pathToValue);

  switch (which) {
    case 1: 
      value = Math.min(++value, upperLimit);
      break;
    case 3: 
      value = Math.max(--value, lowerLimit);
      break;
  }
  await object.update({[pathToValue] : value});
}

/**
 * Changes boolean property to opposite value.
 */
export async function changeActivableProperty(pathToValue, object){
  let value = getValueFromPath(object, pathToValue);
  if (value === undefined) value = false;
  await object.update({[pathToValue] : !value});
}

/**
 * Changes numeric value for given path.
 */
export async function changeNumericValue(value, pathToValue, object, options={}) {
  let changedValue = parseInt(value);
  if (isNaN(changedValue)) changedValue = 0;
  if (options.lowerLimit != null) {
    if (changedValue < options.lowerLimit) changedValue = options.lowerLimit;
  }
  if (options.upperLimit != null) {
    if (changedValue > options.upperLimit) changedValue = options.upperLimit;
  }

  await object.update({[pathToValue] : changedValue});
}

/**
 * Changes value for given path.
 */
export function changeValue(value, pathToValue, object) {
  object.update({[pathToValue] : value});
}

export function kebabCaseToStandard(inputString) {
  return inputString
    .split('-') 
    .map(word => word.charAt(0).toUpperCase() + word.slice(1)) 
    .join(' '); 
}

export function toCamelCase(text) {
  if (!text) return "";

  return text
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      const normalizedWord = word.toLowerCase();
      if (index === 0) return normalizedWord;
      return normalizedWord.charAt(0).toUpperCase() + normalizedWord.slice(1);
    })
    .join("");
}

export function generateKey() {
  return foundry.utils.randomID();
}

export function hasKeys(object) {
  return Object.keys(object).length !== 0;
}

export function parseFromString(string) {
  if (string === undefined) return undefined;
  if (string === null) return null;
  if (string.startsWith('"') && string.endsWith('"')) string = string.substring(1, string.length-1);
  if (string.startsWith("'") && string.endsWith("'")) string = string.substring(1, string.length-1);
  if (string === "") return string;
  if (string === "true") return true;
  if (string === "false") return false;
  if (!isNaN(Number(string))) return Number(string);
  return string;
}

export function mapToObject(map) {
  const object = {};
  map.forEach((value, key) => object[key] = value);
  return object;
}

export function translateLabels(object, visited = new WeakSet()) {
  if (typeof object !== "object" || object === null) return;
  if (visited.has(object)) return;
  visited.add(object);

  for (const key in object) {
    if (Object.prototype.hasOwnProperty.call(object, key)) {
      const value = object[key];

      if (key === "label" && typeof value === "string") object[key] = game.i18n.localize(value) ?? value;
      if (typeof value === "object" && value !== null) translateLabels(value, visited);
    }
  }
}

export function getTokensInsideRegion(regionDocument) {
  return canvas.tokens.placeables
    .filter(token => token.document.testInsideRegion(regionDocument))
    .map(token => token.document);
}

export function roundFloat(float) {
  return Math.round(float * 10)/10;
}

export function arraysHaveCommonString(arr1, arr2) {
  const set1 = new Set(arr1);
  return arr2.some(item => set1.has(item));
}

export function toSelectOptions(objectArray, key, label) {
  const options = {};
  objectArray.forEach(obj => options[obj[key]] = obj[label]);
  return options;
}

export function applyStatusToEffect(effect, statusId) {
  const status = CONFIG.statusEffects.find(s => s.id === statusId);
  if (Array.isArray(effect.statuses)) effect.statuses.push(statusId)
  else effect.statuses.add(statusId)
  status.system.changes.forEach(change => effect.system.changes.push(change));
}

export function toggleCheck(item, itemSpecificCondition) {
  if (item.system.toggle?.toggleable && itemSpecificCondition) return item.system.toggle.toggledOn;
  return true;
}

export function shouldCopyEnhancement(copyConfig, source) {
  if (!toggleCheck(source, copyConfig?.linkWithToggle)) return false;
  if (copyConfig?.hideWhenNoCharges && !source.use.canRemoveCharge(1, {silent: true})) return false;
  return true;
}

export function useCostFormat(cost) {
  let text = "";

  if (cost.ap > 0) text += `${cost.ap} AP, `;
  if (cost.stamina > 0) text += `${cost.stamina} SP, `;
  if (cost.mana > 0) text += `${cost.mana} MP, `;
  if (cost.health > 0) text += `${cost.health} HP, `;
  if (cost.restPoints > 0) text += `${cost.restPoints} RP, `;

  // Prepare Custom resource cost
  if (cost.custom) {
    for (const custom of Object.values(cost.custom)) {
      if (custom.value > 0) text += `${custom.value} ${custom.label}, `
    }
  }

  if (text) {
    text = text.slice(0,-2);
    text = ` (${text})`;
  }
  return text;
}

export function shuffleArray(array) {
  let currentIndex = array.length;
  while (currentIndex != 0) {
    let randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;
    [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
  }
}

export function getColorByKey(key, element = document.documentElement) {
  const property = `--${key}`;
  const value = getComputedStyle(element).getPropertyValue(property).trim();

  return value ? `var(${property}) ` : "";
}

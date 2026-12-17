import { get, cap, escapeDaHtml } from './npc-pdf-utils.mjs';

export function buildResitanxeImmuneTraits(actor) {
  const dts = get(actor, 'system.damageReduction.damageTypes', {});
  const immune = [];
  const resist = [];
  for (const k of Object.keys(dts)) {
    const row = dts[k] || {};
    if (row.immune) immune.push(cap(k));
    else if (row.resistance) resist.push(cap(k));
  }
  const parts = [];
  if (immune.length) parts.push(`<i>${immune.join(', ')} Immune</i>`);
  if (resist.length) parts.push(`<i>${resist.join(', ')} Resistant</i>`);
  return parts.length ? `<div class="trait">${parts.join(' • ')}</div>` : '';
}

// Compute Attack Check = ceil(level/2) + highest attribute (I know this may need to be changed or may need an overide because of value checks)
export function computeDaAttackCheck(actor) {
  const lvl = Number(get(actor, 'system.details.level', 1)) || 1;
  const mig = Number(get(actor, 'system.attributes.mig.current', 1)) || 1;
  const agi = Number(get(actor, 'system.attributes.agi.current', 1)) || 1;
  const cha = Number(get(actor, 'system.attributes.cha.current', 1)) || 1;
  const intt = Number(get(actor, 'system.attributes.int.current', 0)) || 0;
  const highest = Math.max(mig, agi, cha, intt);
  return Math.ceil(lvl / 2) + highest;
}

// Build Resistances/Immunities and Vulnerabilities listing
export function buildResistanceImmummenVulnerableity(actor) {
  const dts = get(actor, 'system.damageReduction.damageTypes', {}) || {};
  const immunities = [];
  const resistances = [];
  const vulnerabilities = [];
  const limited = [];

  for (const k of Object.keys(dts)) {
    const row = dts[k] || {};
    const typeName = cap(k);

    const isImmune = !!row.immune;
    const isResistant = row.resistance && !row.vulnerable;
    const isVulnerable = !row.resistance && row.vulnerable;
    const isLimited = row.limited && !isResistant;

    if (isImmune) {
      immunities.push(`${typeName} (Immune)`);
      continue;
    }

    if (isLimited) {
      limited.push(`${typeName} (Limited)`);
    }

    if (isVulnerable) {
      vulnerabilities.push(typeName)
    }

    if (isResistant) {
      resistances.push(typeName)
    }
  }

  const left = []
    .concat(immunities.length ? [immunities.join(', ')] : [])
    .concat(resistances.length ? [resistances.join(', ')] : [])
    .concat(limited.length ? [limited.join(', ')] : [])
    .join(' • ') || 'None';
  const right = vulnerabilities.length ? vulnerabilities.join(', ') : 'None';

  return `<div class="trait"><b>Resistances/Immunities:</b> ${escapeDaHtml(left)} | <b>Vulnerabilities:</b> ${escapeDaHtml(right)}</div>`;
}

// Condition Resistances/Immunities and Vulnerabilities (ADV/DisADV notation was a bug not anymore)
export function buildConditionResixancesVulrbality(actor) {
  const sr = get(actor, 'system.statusResistances', {}) || {};
  const imm = [];
  const res = [];
  const vul = [];

  for (const k of Object.keys(sr)) {
    const row = sr[k] || {};
    const name = cap(k);
    const isImmune = !!row.immunity;
    const resVal = Number(row.resistance ?? row.advantage ?? 0) || 0;
    const vulVal = Number(row.vulnerability ?? row.disadvantage ?? 0) || 0;

    if (isImmune) {
      imm.push(`${name} (Immune)`);
      continue;
    }
    if (resVal > 0) res.push(`${name} ADV (${resVal})`);
    if (vulVal > 0) vul.push(`${name} DisADV (${vulVal})`);
  }

  const left = []
    .concat(imm.length ? [imm.join(', ')] : [])
    .concat(res.length ? [res.join(', ')] : [])
    .join(' • ') || 'None';
  const right = vul.length ? vul.join(', ') : 'None';

  return `<div class="trait"><b>Condition Resistances/Immunities:</b> ${escapeDaHtml(left)} | <b>Condition Vulnerabilities:</b> ${escapeDaHtml(right)}</div>`;
}

// Senses and other movement speeds
export function buildSensesAndOtherSpeeds(actor) {
  const senses = get(actor, 'system.senses', {}) || {};
  const senseMap = { darkvision: 'Darkvision', blindsight: 'Blindsight', tremorsense: 'Tremorsense', truesight: 'Truesight' };
  const senseParts = [];
  for (const key of Object.keys(senseMap)) {
    const r = Number(get(senses, `${key}.range`, 0)) || 0;
    if (r > 0) senseParts.push(`${senseMap[key]} ${r}`);
  }
  const sensesStr = senseParts.length ? senseParts.join(', ') : 'None';

  const mv = get(actor, 'system.movement', {}) || {};
  const mMap = { climbing: 'Climb', swimming: 'Swim', burrow: 'Burrow', glide: 'Glide', flying: 'Fly' };
  const spdParts = [];
  for (const key of Object.keys(mMap)) {
    const cur = Number(get(mv, `${key}.current`, get(mv, `${key}.value`, 0))) || 0;
    if (cur > 0) spdParts.push(`${mMap[key]} ${cur}`);
  }
  const jump = Number(get(actor, 'system.jump.value', get(actor, 'system.jump.current', 0))) || 0;
  if (jump > 0) spdParts.push(`Jump ${jump}`);
  const otherStr = spdParts.length ? spdParts.join(', ') : 'None';

  return `<div class="trait"><b>Senses:</b> ${escapeDaHtml(sensesStr)} | <b>Other Speeds:</b> ${escapeDaHtml(otherStr)}</div>`;
}

/** @typedef {import('./api-contract').Group} Group */

/** @param {Pick<Group,'id'|'cohortId'>} group */
export function cohortId(group) {
  return group.cohortId ?? group.id;
}

/** @param {Group[]} groups @returns {Array<{id:string,name:string}>} */
export function cohortOptions(groups) {
  const unique = new Map();
  for (const group of groups) {
    const id = cohortId(group);
    if (!unique.has(id)) unique.set(id, { id, name: group.name });
  }
  return [...unique.values()];
}

/** @param {Group[]} groups @param {string} id */
export function cohortMembers(groups, id) {
  const selected = groups.find((group) => group.id === id);
  const canonical = selected ? cohortId(selected) : id;
  return groups.filter((group) => cohortId(group) === canonical);
}

/** @param {Group} group @param {import('./i18n').Locale} locale */
export function streamLabel(group, locale) {
  const numbers = group.subgroupNumbers;
  if (!numbers?.length) return group.name;
  const singular = numbers.length === 1;
  const word =
    locale === 'kk'
      ? singular
        ? 'кіші топ'
        : 'кіші топтар'
      : locale === 'en'
        ? singular
          ? 'subgroup'
          : 'subgroups'
        : singular
          ? 'подгруппа'
          : 'подгруппы';
  return group.name + ' · ' + word + ' ' + numbers.join(', ');
}
// The cohort suffix denotes the teaching language. Users often type it on a Latin keyboard.
export function groupSearchKey(value) {
  return value.normalize('NFKC').toLowerCase().trim()
    .replace(/[‐‑‒–—−]/gu, '-')
    .replace(/(\d)\s*[aа](?=\s|-|$)/gu, '$1а')
    .replace(/(\d)\s*[bб](?=\s|-|$)/gu, '$1б');
}

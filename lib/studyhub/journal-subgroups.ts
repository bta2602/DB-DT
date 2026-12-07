import type { User } from './api-contract';

export function journalSubgroups(roster: User[], requested?: number) {
  const sizes = new Map<number, number>();
  if (roster.length > 25) {
    for (const { subgroup } of roster) {
      if (subgroup) sizes.set(subgroup, (sizes.get(subgroup) ?? 0) + 1);
    }
  }
  const selected = requested && sizes.has(requested) ? requested : 0;
  return {
    choices: [...sizes].sort(([left], [right]) => left - right),
    selected,
    students: selected ? roster.filter((student) => student.subgroup === selected) : roster,
  };
}

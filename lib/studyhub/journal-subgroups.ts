import type { Group, TeachingAssignment, User } from './api-contract';

// The caller provides this teacher's assignments, including for a dean teaching classes.
export function subjectStreams(
  streams: Group[],
  assignments: TeachingAssignment[],
  subjectId: string,
) {
  const assigned = new Set(
    assignments.filter((pair) => pair.subjectId === subjectId).map((pair) => pair.groupId),
  );
  return streams.filter((stream) => assigned.has(stream.id));
}

export function journalSubgroups(roster: User[], requested?: number) {
  const sizes = new Map<number, number>();
  for (const { subgroup } of roster) {
    if (subgroup) sizes.set(subgroup, (sizes.get(subgroup) ?? 0) + 1);
  }
  const selected = requested && sizes.has(requested) ? requested : 0;
  return {
    choices: [...sizes].sort(([left], [right]) => left - right),
    selected,
    students: selected ? roster.filter((student) => student.subgroup === selected) : roster,
  };
}

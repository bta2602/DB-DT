// The original 16 cohorts used FNV and a final avalanche for both marks and visits.
export function originalNoise(...fields) {
  let n = 2166136261;
  for (const ch of fields.join('|')) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function originalMark(student, subject, lesson, day) {
  const ability =
    48 + 31 * originalNoise('profile', student) + 16 * originalNoise('profile-2', student);
  const affinity = 16 * (originalNoise('affinity', subject, student) - 0.5);
  const difficulty = 7 * (originalNoise('difficulty', subject) - 0.5);
  const week = (Date.parse(day) - Date.parse('2026-09-01')) / (7 * 86_400_000);
  const trend = (week / 14) * (12 * originalNoise('progress', student, subject) - 4);
  const session = 7 * (originalNoise('session', lesson) - 0.5);
  const individual = 18 * (originalNoise('mark', student, lesson) - 0.5);
  return Math.max(
    28,
    Math.min(100, Math.round(ability + affinity + difficulty + trend + session + individual)),
  );
}

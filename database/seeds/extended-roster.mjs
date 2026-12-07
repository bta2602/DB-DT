import { academicStudentName } from './academic-data.mjs';
import { splitLegacyName, joinUserName } from '../../lib/studyhub/user-names.mjs';

export function extendedRoster(programs, existing) {
  const people = [],
    groups = [],
    staff = new Map();
  let next = 0;
  function person(role, email, id, language, group_id) {
    const parts = splitLegacyName(academicStudentName(2800 + next++, language));
    people.push({
      id,
      email: email + '@studyhub.test',
      role,
      name: joinUserName(parts),
      family_name: parts.familyName,
      given_name: parts.givenName,
      patronymic: parts.patronymic,
      group_id,
    });
  }
  function enroll(group, count) {
    for (let n = 1; n <= count; n++) {
      const email = 'enrollment.' + group.id + '.' + n;
      person(
        'student',
        email,
        'u26-' + next.toString(36),
        n % 5 === 0 ? 'ru' : group.language === 'kk' || n % 3 === 0 ? 'kk' : 'ru',
        group.id,
      );
    }
  }
  for (const p of [...programs].sort((a, b) => a.code.localeCompare(b.code, 'en'))) {
    const code = p.code.toUpperCase(),
      teachers = [];
    // Each discipline has a primary instructor and an alternate for parallel cohorts.
    for (let n = 0; n < 8; n++) {
      const id = 't26-' + p.code + '-' + n;
      person('teacher', 'faculty.' + p.code + '.' + (n + 1), id, n % 3 ? 'kk' : 'ru', null);
      teachers.push(id);
    }
    staff.set(p.code, teachers);
    const known = existing.filter((g) => g.program === code);
    for (const g of known.filter((g) => g.id.startsWith('aiu-group-'))) {
      enroll(g, Math.max(0, 30 - Number(g.size)));
    }
    const isNewSchoolProgram = p.code !== p.school;
    for (const intake_year of [2026, 2025, 2024, 2023]) {
      for (const admission_track of ['school', 'college']) {
        if (admission_track === 'college' && intake_year === 2023) continue;
        if (isNewSchoolProgram && p.school !== 'ds' && intake_year < 2025) continue;
        for (const language of ['kk', 'ru']) {
          for (
            let section_no = 1;
            section_no <= (p.code === 'ds' && admission_track === 'school' ? 2 : 1);
            section_no++
          ) {
            if (
              known.some(
                (g) =>
                  g.intake_year === intake_year &&
                  g.language === language &&
                  g.admission_track === admission_track &&
                  (g.section_no ?? 1) === section_no,
              )
            )
              continue;
            const id =
              'g26-' +
              p.code +
              '-' +
              String(intake_year).slice(2) +
              (language === 'kk' ? 'a' : 'b') +
              (admission_track === 'school' ? 's' : 'c') +
              section_no;
            const name =
              p.prefix +
              '-' +
              String(intake_year).slice(2) +
              (language === 'kk' ? 'А' : 'Б') +
              (section_no > 1 ? '-' + section_no : '') +
              (admission_track === 'college' ? ' ТиПО' : '');
            const size = 28 + ((groups.length * 7) % 12);
            const group = {
              id,
              name,
              program: code,
              intake_year,
              admission_track,
              language,
              section_no,
              curator_id: teachers[groups.length % teachers.length],
              size,
            };
            groups.push(group);
            enroll(group, size);
          }
        }
      }
    }
  }
  return { people, groups, staff };
}

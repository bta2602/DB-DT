import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleBirthDate, isExperimentSample } from '../database/seeds/experiment-birth-dates.mjs';
import { validBirthDate } from '../lib/studyhub/registration.mjs';

function ageOnSeptember1(iso, year) {
  return year - Number(iso.slice(0, 4)) - Number(iso.slice(5) > '09-01');
}

test('dates are stable, age-appropriate for each program entry route and each staff role', () => {
  const sample = (role, id, other = {}) => ({ role, id, email: 'demo@studyhub.test', ...other });
  const cases = [
    [sample('admin', 'aiu-admin'), 2026, 28, 55],
    [sample('dean', 'aiu-dean-ds'), 2026, 39, 62],
    [sample('teacher', 'aiu-teacher-geo-7'), 2026, 25, 63],
    [sample('teacher', 'x2-aiu-dean-fin'), 2026, 25, 63],
    [sample('teacher', 't26-eco-7'), 2026, 25, 63],
  ];
  for (const year of [2023, 2024, 2025, 2026]) {
    for (let i = 0; i < 365; i++) {
      for (const track of ['school', 'college']) {
        const row = sample('student', 'u26-' + i.toString(36), {
          intake_year: year,
          admission_track: track,
        });
        cases.push([row, year, track === 'school' ? 17 : 19, track === 'school' ? 19 : 22]);
      }
    }
  }
  for (const [row, year, min, max] of cases) {
    const iso = sampleBirthDate(row);
    assert.equal(iso, sampleBirthDate(row));
    assert.ok(validBirthDate(iso, '2026-12-05'));
    const age = ageOnSeptember1(iso, year);
    assert.ok(age >= min && age <= max);
  }
});

test('only known seed identities are filled and real registrations never inherit sample dates', () => {
  assert.ok(isExperimentSample({ role: 'admin', id: 'aiu-admin', email: 'renamed@example.edu' }));
  assert.ok(
    isExperimentSample({
      role: 'student',
      id: 'x1-aiu-group-geo-2-13',
      email: 'cohort@studyhub.test',
    }),
  );
  assert.ok(
    isExperimentSample({
      role: 'student',
      id: 'aiu-student-ds-1-07',
      email: 'renamed@example.edu',
    }),
  );
  for (const row of [
    { role: 'student', id: '168d2117-dfde-40b8-92ab-94915778dc6f', email: 'student@studyhub.test' },
    { role: 'student', id: 'u26-1', email: 'person@example.edu' },
    { role: 'teacher', id: 'aiu-student-ds-1-07', email: 'student@studyhub.test' },
  ]) {
    assert.equal(isExperimentSample(row), false);
    assert.equal(sampleBirthDate(row), null);
  }
});

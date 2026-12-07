import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignSpringSpecialisms,
  springModules,
} from '../database/seeds/experiment-spring-curriculum.mjs';

test('spring modules progress by programme and entrance track, keeping PE in the first two years', () => {
  for (const [program, years] of Object.entries({
    DS: 4,
    IS: 4,
    VTIPO: 4,
    GEO: 4,
    FIN: 4,
    GD: 4,
    AD: 2,
    DM: 2,
    ECO: 2,
  })) {
    const seen = new Set();
    for (let course = 1; course <= years; course++) {
      const plan = springModules(program, course, 'school').map((s) => s.name);
      assert.equal(plan.includes('Физическая культура'), course <= 2);
      assert.equal(plan.length, new Set(plan).size);
      assert(!seen.has(plan.join('|')));
      seen.add(plan.join('|'));
    }
    assert.notDeepEqual(springModules(program, 1, 'school'), springModules(program, 1, 'college'));
  }
});

test('different language tracks share a bilingual specialist; preserve capacity for constrained modules', () => {
  const languages = ['ru', 'kk'];
  const staff = [
    ['one', 'Базы данных', 2],
    ['two', 'Проектирование реляционных моделей', 2],
    ['full', 'Базы данных', 3],
    ['three', 'Городская экология', 1],
  ].flatMap(([teacher_id, name, subject_count]) =>
    languages.map((language) => ({ teacher_id, program: 'IS', name, subject_count, language })),
  );
  const needs = ['schema', 'storage'].flatMap((subject_id) =>
    languages.map((language) => ({ subject_id, language, program: 'IS', anchor: 'Базы данных' })),
  );
  const result = assignSpringSpecialisms(needs, staff);
  assert.deepEqual(result.map((r) => r.teacher_id).sort(), ['one', 'two']);
  assert.deepEqual(result.map((r) => r.subject_id).sort(), ['schema', 'storage']);
  assert.throws(
    () => assignSpringSpecialisms([...needs, { ...needs[0], subject_id: 'extra' }], staff),
    /Missing eligible staff/,
  );
});

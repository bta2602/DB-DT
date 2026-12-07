import assert from 'node:assert/strict';
import test from 'node:test';
import { extendedPrograms } from '../database/seeds/extended-curricula.mjs';
import { recognizeTask, sampleReport } from '../database/seeds/sample-reports.mjs';

test('each of the 108 extended exercises has an individual worked check; edited tasks are preserved', () => {
  let count=0;
  for (const program of extendedPrograms) for (const [index, course] of program.courses.entries()) {
    for (const exercise of course.tasks) {
      const row={id:'cww1-1',subject_id:`sub26-${program.code}-${index}`,title:exercise.title,
        description:exercise.brief,steps_json:JSON.stringify([exercise.brief,'Приложите решение и поясните, как проверили результат.'])};
      const known=recognizeTask(row);
      assert.equal(known.original,exercise.title+'\n'+exercise.answer);
      assert.equal(recognizeTask({...row,description:row.description+' Обновлено.'}),null);
      assert.equal(recognizeTask({...row,steps_json:'["Другое условие"]'}),null);
      const variants=new Set();
      for(let v=1;v<=39;v++) {
        const [inputs,result]=known.workedExample(v);
        assert.ok(inputs && result && !/NaN|undefined/.test(inputs+result),exercise.title);
        variants.add(inputs+'\n'+result);
        const complete=sampleReport(known,v,'reviewed',92);
        assert.ok(complete.includes(exercise.answer) && complete.includes(result));
        assert.ok(!sampleReport(known,v,'revision',null).endsWith(result+'\n'));
      }
      assert.equal(variants.size,39,exercise.title);
      count++;
    }
  }
  assert.equal(count,108);
});

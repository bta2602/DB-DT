import { makeCase } from './aiu-coursework.mjs';
import { extendedPrograms } from './extended-curricula.mjs';
import { courseCheck } from './coursework-checks.mjs';

const programs = new Map(extendedPrograms.map((program) => [program.code, program]));

// Reconstruct the task and the byte-for-byte v1 answer from extended-assessments.sql.
export function recognizeTask(row) {
  const id = /^cww[0-9a-z]+-([1-9a-f])$/.exec(row.id);
  if (!id) return null;
  const week = parseInt(id[1], 36);
  const extended = /^sub26-([a-z]+)-(\d+)$/.exec(row.subject_id);
  let workedExample;
  let answer, steps;
  if (extended) {
    const [, program, course] = extended;
    const tasks = programs.get(program)?.courses[Number(course)]?.tasks;
    const index = tasks?.findIndex((task) => task.title === row.title && task.brief === row.description) ?? -1;
    if (index < 0) return null;
    answer = tasks[index].answer;
    steps = [tasks[index].brief, 'Приложите решение и поясните, как проверили результат.'];
    workedExample = (variant) => courseCheck(program, Number(course), index, variant);
  } else {
    const code = /^aiu-subject-((?:ds|gd|fin|geo)-[1-4])$/.exec(row.subject_id)?.[1];
    if (!code) return null;
    const original = makeCase(code, 1, week);
    if (row.description !== original.source || !['Разбор задачи', 'Проверка метода', 'Итоговый кейс'].some((phase) => row.title === original.title + ' · ' + phase)) return null;
    answer = original.answer + ' ' + original.check;
    steps = [original.instruction, 'Приведите способ независимой проверки и поясните ограничения решения.', 'Сдайте отчёт с результатом и выводами.'];
    workedExample = (variant) => {
      const task = makeCase(code, variant + 1, week);
      return [task.source, task.answer + ' ' + task.check];
    };
  }
  if (JSON.stringify(JSON.parse(row.steps_json)) !== JSON.stringify(steps)) return null;
  return { title: row.title, answer, workedExample, original: row.title + '\n' + answer };
}

export function sampleReport(task, variant, status, grade) {
  const [inputs, conclusion] = task.workedExample(variant);
  const heading = task.title + '\nКонтрольный пример №' + variant;
  // The submitted example always uses the same published inputs in the main answer.
  // Its second case varies the inputs and can be incomplete when returned for revision.
  const sections = [heading, task.answer, inputs];
  if (status !== 'revision') {
    if (grade != null && grade < 75) {
      // Keep the main calculation, leaving the extra check as a proposed test.
      sections[2] = 'Дополнительный случай для проверки: ' + inputs;
    } else sections.push(conclusion);
  }
  return sections.join('\n\n') + '\n';
}

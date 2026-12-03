import { PolicyError } from './policy.mjs';
import { isPeriodScore } from './final-grade.mjs';

export const periodPhases = ['rk1', 'rk2', 'examScore'];
const identityFields = ['groupId', 'subjectId', 'academicYear', 'semester'];
export const periodMarksFields = [...identityFields, 'studentId', 'phase', 'score', 'version'];

function invalid(field, message) {
  throw new PolicyError(422, 'INVALID_PERIOD_MARKS', message, { [field]: message });
}

function validateId(input, field) {
  if (typeof input[field] !== 'string' || !input[field] || input[field].length > 100)
    invalid(field, 'Выберите существующие группу, предмет и студента.');
}

export function validateJournalPeriod(input) {
  for (const field of ['groupId', 'subjectId']) validateId(input, field);
  if (
    !Number.isInteger(input.academicYear) ||
    input.academicYear < 1900 ||
    input.academicYear > 9998
  )
    invalid('academicYear', 'Укажите год начала учебного года.');
  if (![1, 2].includes(input.semester)) invalid('semester', 'Выберите первый или второй семестр.');
}

export function validatePeriodMarks(input) {
  const unsupported = Object.keys(input).find((field) => !periodMarksFields.includes(field));
  if (unsupported) invalid(unsupported, 'Выберите один этап и передайте балл за него.');
  validateJournalPeriod(input);
  validateId(input, 'studentId');
  if (!periodPhases.includes(input.phase))
    invalid('phase', 'Выберите первый, второй рубежный контроль или экзамен.');
  if (input.score !== null && !isPeriodScore(input.score))
    invalid('score', 'Введите балл от 0 до 100 с точностью до двух знаков или очистите поле.');
  if (!Number.isSafeInteger(input.version) || input.version < 0)
    invalid('version', 'Передайте версию записи, для новой записи — 0.');
  return input;
}

export const studyProgramPrefixes = Object.freeze({
  IS: 'ИС',
  VTIPO: 'ВТиПО',
  DS: 'DS',
  FIN: 'ФИН',
  GEO: 'ГЕО',
  GD: 'ГД',
  DM: 'ДМ',
  ECO: 'ЭКО',
  AD: 'АД',
});

/** @param {unknown} value @returns {value is keyof typeof studyProgramPrefixes} */
export function isStudyProgram(value) {
  return typeof value === 'string' && Object.hasOwn(studyProgramPrefixes, value);
}

export const studyProgramCheck = `CHECK(program IN (${Object.keys(studyProgramPrefixes)
  .map((code) => `'${code}'`)
  .join(',')}))`;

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

/** A cohort is shared by all students on the same program, intake, language and admission route. */
export function groupDisplayName(program, intakeYear, language, admissionTrack = 'school') {
  if (
    !isStudyProgram(program) ||
    !Number.isInteger(intakeYear) ||
    intakeYear < 2000 ||
    intakeYear > 9998 ||
    !['kk', 'ru'].includes(language) ||
    !['school', 'college'].includes(admissionTrack)
  )
    return '';
  return (
    studyProgramPrefixes[program] +
    '-' +
    String(intakeYear).slice(-2) +
    (language === 'kk' ? 'А' : 'Б') +
    (admissionTrack === 'college' ? ' ТиПО' : '')
  );
}

export const studyProgramCheck = `CHECK(program IN (${Object.keys(studyProgramPrefixes)
  .map((code) => `'${code}'`)
  .join(',')}))`;

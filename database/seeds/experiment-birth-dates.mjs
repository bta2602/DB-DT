import { createHash } from 'node:crypto';

const originalPrograms = '(?:ds|fin|geo|gd)';
const originalIds = {
  admin: /^aiu-admin$/,
  dean: new RegExp('^aiu-dean-' + originalPrograms + '$'),
  teacher: new RegExp('^aiu-teacher-' + originalPrograms + '-[1-7]$'),
  student: new RegExp('^aiu-student-' + originalPrograms + '-[1-4]-[0-9]{2}$'),
};
const waveStaff = new RegExp(
  '^x[12]-aiu-(?:dean-' + originalPrograms + '|teacher-' + originalPrograms + '-[1-7])$',
);
const waveStudent = new RegExp('^x[12]-aiu-group-' + originalPrograms + '-[1-4]-[1-9][0-9]?$');
const termStaff = /^t26-(?:ds|is|vtipo|fin|dm|geo|eco|gd|ad)-[0-7]$/;

// Public sign-up allocates UUIDs. Only seed-owned identifiers are eligible, even on a test domain.
export function isExperimentSample({ id, role, email }) {
  if (typeof id !== 'string' || !Object.hasOwn(originalIds, role)) return false;
  if (originalIds[role].test(id)) return true;
  if (typeof email !== 'string' || !email.toLowerCase().endsWith('@studyhub.test')) return false;
  if (role === 'teacher') return waveStaff.test(id) || termStaff.test(id);
  if (role === 'student') return waveStudent.test(id) || /^u26-[0-9a-z]+$/.test(id);
  return false;
}

const entryAges = {
  school: [17, 17, 18, 18, 18, 19],
  college: [19, 19, 20, 20, 21, 22],
};
const staffAges = { teacher: [25, 63], dean: [39, 62], admin: [28, 55] };
const day = 86400000;

// Synthetic dates are tied to the fixed 2026 demonstration term, so reruns and restores agree.
export function sampleBirthDate(row) {
  if (!isExperimentSample(row)) return null;
  const bits = createHash('sha256')
    .update('studyhub-journal-2026:birthday:' + row.id)
    .digest();
  let age, referenceYear;
  if (row.role === 'student') {
    referenceYear = row.intake_year;
    if (
      !Number.isInteger(referenceYear) ||
      referenceYear < 2000 ||
      referenceYear > 2026 ||
      !Object.hasOwn(entryAges, row.admission_track)
    )
      throw Error('Sample student has no valid admission cohort.');
    const ages = entryAges[row.admission_track];
    age = ages[bits.readUInt32LE(0) % ages.length];
  } else {
    referenceYear = 2026;
    const [min, max] = staffAges[row.role];
    age = min + (bits.readUInt32LE(0) % (max - min + 1));
  }
  const earliest = Date.UTC(referenceYear - age - 1, 8, 2);
  const latest = Date.UTC(referenceYear - age, 8, 1);
  const offset = bits.readUInt32LE(4) % ((latest - earliest) / day + 1);
  return new Date(earliest + offset * day).toISOString().slice(0, 10);
}

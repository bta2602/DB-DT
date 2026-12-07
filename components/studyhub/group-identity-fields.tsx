'use client';
import { useState } from 'react';
import type { Group } from '@/lib/studyhub/api-contract';
import { groupDisplayName } from '@/lib/studyhub/campus-filters';
import { campusLabels } from '@/lib/studyhub/campus-labels';
import { campusDate, lessonPeriod } from '@/lib/studyhub/lesson-rules.mjs';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Field } from './shared';

export function readGroupIdentity(fields: FormData) {
  return {
    name: String(fields.get('name') ?? ''),
    program: fields.get('program'),
    language: fields.get('language'),
    admissionTrack: fields.get('admissionTrack'),
    sectionNo: Number(fields.get('sectionNo')),
    intakeYear: Number(fields.get('intakeYear')),
    course: Number(fields.get('course')),
  };
}

export function GroupIdentityFields({ group }: { group?: Group }) {
  const { now } = useStudyHub();
  const { locale } = useI18n();
  const labels = campusLabels[locale];
  const academicYear = lessonPeriod(campusDate(now)).academicYear;
  const [program, setProgram] = useState(group?.program || '');
  const [intakeYear, setIntakeYear] = useState(
    String(group?.intakeYear || academicYear - (group?.course ?? 1) + 1),
  );
  const [language, setLanguage] = useState(group?.language || '');
  const [admissionTrack, setAdmissionTrack] = useState(group?.admissionTrack ?? 'school');
  const [sectionNo, setSectionNo] = useState(String(group?.sectionNo ?? 1));
  const name =
    group &&
    program === group.program &&
    Number(intakeYear) === group?.intakeYear &&
    language === group?.language &&
    Number(sectionNo) === (group?.sectionNo ?? 1) &&
    admissionTrack === (group?.admissionTrack ?? 'school')
      ? group?.name
      : groupDisplayName(program, Number(intakeYear), language, admissionTrack, Number(sectionNo));
  const course = academicYear - Number(intakeYear) + 1;
  return (
    <>
      <input type="hidden" name="name" value={name || ''} />
      <input type="hidden" name="course" value={course} />
      <div className="control-grid">
        <Field label={labels.program}>
          <select
            name="program"
            value={program}
            required
            onChange={(event) => setProgram(event.target.value as typeof program)}
          >
            <option value="">{labels.select}</option>
            {Object.entries(labels.programs).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={labels.intake}>
          <input
            type="number"
            min={academicYear - 5}
            max={academicYear}
            step={1}
            required
            name="intakeYear"
            value={intakeYear}
            onChange={(event) => setIntakeYear(event.target.value)}
          />
        </Field>
        <Field label={labels.section}>
          <input
            type="number"
            name="sectionNo"
            min={1}
            max={99}
            step={1}
            required
            value={sectionNo}
            onChange={(event) => setSectionNo(event.target.value)}
          />
        </Field>
        <Field label={labels.admission}>
          <select
            name="admissionTrack"
            value={admissionTrack}
            onChange={(event) => setAdmissionTrack(event.target.value as typeof admissionTrack)}
          >
            <option value="school">{labels.afterSchool}</option>
            <option value="college">{labels.afterCollege}</option>
          </select>
        </Field>
        <Field label={labels.language}>
          <select
            required
            name="language"
            value={language}
            onChange={(event) => setLanguage(event.target.value as typeof language)}
          >
            <option value="">{labels.select}</option>
            <option value="kk">{labels.kk}</option>
            <option value="ru">{labels.ru}</option>
          </select>
        </Field>
      </div>
      <p>
        <strong>{name || group?.name}</strong>
        {name && Number.isInteger(course) && course >= 1 && course <= 6
          ? ` · ${labels.course}: ${course}`
          : ''}
      </p>
    </>
  );
}

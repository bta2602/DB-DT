'use client';

import { Select } from './select';
import { cohortMembers, cohortOptions, streamLabel } from '@/lib/studyhub/group-cohorts.mjs';
import { ScheduleStreamSelect } from './schedule-stream-select';
import { useState, type FormEvent } from 'react';
import { formatFullDate } from '@/lib/studyhub/client-utils';
import { campusDate, lessonPeriod, lessonSlots } from '@/lib/studyhub/lesson-rules.mjs';
import { draftLabels } from '@/lib/studyhub/schedule-draft-labels';
import { useI18n } from './preferences';
import { useStudyHub } from './context';
import { Field, Icon, Modal } from './shared';
import styles from './ai-schedule-generator.module.css';

type Kind = 'lecture' | 'practice' | 'srsp';
type Row = {
  key: string;
  groupId: string;
  group: string;
  building: string | null;
  date: string;
  kind: Kind;
  slotId: string | null;
  subject: string;
  teacher: string;
  room: string | null;
};
type Skip = {
  groupId: string;
  group: string;
  week: string;
  subject: string;
  kind: Kind;
  reason: 'room' | 'teacher' | 'busy' | 'practice';
};
type Preview = {
  draftId: string | null;
  source: 'gemini' | 'algorithm';
  strategy: 'balanced' | 'compact' | 'early';
  rows: Row[];
  skips: Skip[];
  covered: number;
  totalRows: number;
  totalSkips: number;
  groupSummary: { groupId: string; group: string; planned: number; skipped: number }[];
};
const kindText = { lecture: 'Лекция', practice: 'Практика', srsp: 'СРСП' } as const;
function toggle<T>(items: T[], item: T) {
  return items.includes(item) ? items.filter((entry) => entry !== item) : [...items, item];
}

export function AiScheduleGenerator() {
  const { user, data, now, request, refresh, notify } = useStudyHub();
  const { locale, t } = useI18n(),
    l = draftLabels[locale];
  const groups = user?.role === 'dean' ? data.groups.filter((g) => g.inDeanSchool) : data.groups;
  const today = campusDate(now);
  const term = lessonPeriod(today);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [scope, setScope] = useState<'school' | 'group'>('group');
  const [school, setSchool] = useState('');
  const [group, setGroup] = useState('');
  const [stream, setStream] = useState('');
  const [year, setYear] = useState(term.academicYear);
  const [semester, setSemester] = useState(term.semester);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [limitedDates, setLimitedDates] = useState(false);
  const [start, setStart] = useState(''),
    [end, setEnd] = useState('');
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [slots, setSlots] = useState([1, 2, 3, 4, 5, 6, 7, 8]);
  const [goal, setGoal] = useState<'balanced' | 'compact' | 'early'>('balanced');
  if (user?.role !== 'admin' && user?.role !== 'dean') return null;
  const schools = new Map(
    groups.filter((g) => g.schoolId && g.schoolName).map((g) => [g.schoolId!, g.schoolName!]),
  );
  const schoolId = schools.has(school) ? school : schools.keys().next().value || '';
  const scopedGroups = scope === 'school' ? groups.filter((g) => g.schoolId === schoolId) : groups;
  const options = cohortOptions(groups);
  const selectedCohort = options.some((g) => g.id === group) ? group : options[0]?.id || '';
  const members = cohortMembers(groups, selectedCohort);
  const groupId =
    members.length === 1 ? members[0].id : members.find((g) => g.id === stream)?.id || '';
  const streamNames = new Map(groups.map((g) => [g.id, streamLabel(g, locale)]));
  const groupIds = new Set(scope === 'school' ? scopedGroups.map((g) => g.id) : [groupId]);
  const curriculum = data.groupSubjects.filter((g) => groupIds.has(g.groupId));
  const years = [
    ...new Set([
      term.academicYear,
      term.academicYear + 1,
      ...curriculum.map((s) => s.academicYear),
    ]),
  ].sort((a, b) => a - b);
  const subjectIds = new Set(
    curriculum
      .filter((c) => c.academicYear === year && c.semester === semester)
      .map((c) => c.subjectId),
  );
  const subjects = data.subjects.filter((s) => subjectIds.has(s.id));
  const selected =
    selection === null ? [...subjectIds] : selection.filter((id) => subjectIds.has(id));
  const canPreview =
    (scope === 'school' ? schoolId : groupId) && selected.length && slots.length && days.length;
  const semesterStart = semester === 1 ? year + '-09-01' : year + 1 + '-01-01';
  const semesterEnd = semester === 1 ? year + '-12-31' : year + 1 + '-08-31';
  const earliest = today > semesterStart ? today : semesterStart;
  function resetPeriod() {
    setStart('');
    setEnd('');
    setSelection(null);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    setError('');
    try {
      if (preview?.draftId) {
        const result = await request<{ count: number }>(
          '/api/schedule-drafts/' + encodeURIComponent(preview.draftId) + '/confirm',
          { method: 'POST', body: {} },
        );
        notify(l.saved + ' · ' + result.count);
        setOpen(false);
        setPreview(null);
        await refresh();
        return;
      }
      const variant = await request<Preview>('/api/schedule-drafts', {
        method: 'POST',
        body: {
          scope,
          ...(scope === 'school' ? { schoolId } : { groupId }),
          academicYear: year,
          semester,
          subjectIds: selected.length === subjectIds.size ? [] : selected,
          ...(limitedDates ? { start, end } : {}),
          weekdays: days,
          slotIndexes: slots,
          firstSlot: Math.min(...slots),
          lastSlot: Math.max(...slots),
          goal,
        },
      });
      setPreview(variant);
    } catch (e) {
      setError(
        e instanceof Error ? t(e.message) : t('Не удалось выполнить действие. Попробуйте ещё раз.'),
      );
    } finally {
      setWorking(false);
    }
  }
  const date = (value: string) => formatFullDate(value, locale);
  return (
    <>
      <button
        type="button"
        className="button"
        onClick={() => {
          setError('');
          setPreview(null);
          setOpen(true);
        }}
      >
        <Icon name="calendar" className="sm" />
        {l.title}
      </button>
      {open && (
        <Modal title={l.title} closeDisabled={working} onClose={() => setOpen(false)}>
          <form onSubmit={submit} className={styles.form} aria-busy={working}>
            {!preview ? (
              <fieldset className={styles.options} disabled={working}>
                <p className={styles.description}>{l.intro}</p>
                <div className={styles.fields}>
                  <Field label={l.scope}>
                    <Select
                      value={scope}
                      onChange={(e) => {
                        setScope(e.target.value as typeof scope);
                        setSelection(null);
                      }}
                    >
                      <option value="group">{l.oneGroup}</option>
                      <option value="school" disabled={!schools.size}>
                        {l.wholeSchool}
                      </option>
                    </Select>
                  </Field>
                  {scope === 'school' ? (
                    <Field label={l.school}>
                      <Select
                        value={schoolId}
                        required
                        onChange={(e) => {
                          setSchool(e.target.value);
                          setSelection(null);
                        }}
                      >
                        {[...schools].map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ) : (
                    <Field label={l.group}>
                      <Select
                        value={selectedCohort}
                        required
                        onChange={(e) => {
                          setGroup(e.target.value);
                          setStream('');
                          setSelection(null);
                        }}
                      >
                        {options.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {scope === 'group' && (
                    <ScheduleStreamSelect
                      members={members}
                      value={groupId}
                      onChange={(value) => {
                        setStream(value);
                        setSelection(null);
                      }}
                    />
                  )}
                  <Field label={l.year}>
                    <Select
                      value={year}
                      onChange={(e) => {
                        setYear(Number(e.target.value));
                        resetPeriod();
                      }}
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y} / {y + 1}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={l.semester}>
                    <Select
                      value={semester}
                      onChange={(e) => {
                        setSemester(Number(e.target.value));
                        resetPeriod();
                      }}
                    >
                      <option value={1}>1</option>
                      <option value={2}>2</option>
                    </Select>
                  </Field>
                </div>
                <fieldset className={styles.choices}>
                  <legend>{l.subjects}</legend>
                  {subjects.length ? (
                    <>
                      <label className={styles.check}>
                        <input
                          type="checkbox"
                          checked={selected.length === subjectIds.size}
                          ref={(el) => {
                            if (el)
                              el.indeterminate =
                                selected.length > 0 && selected.length < subjectIds.size;
                          }}
                          onChange={(e) => setSelection(e.target.checked ? null : [])}
                        />
                        {l.allSubjects}
                      </label>
                      <div className={styles.subjectGrid}>
                        {subjects.map((subject) => (
                          <label className={styles.check} key={subject.id}>
                            <input
                              type="checkbox"
                              checked={selected.includes(subject.id)}
                              onChange={() => setSelection(toggle(selected, subject.id))}
                            />
                            {subject.name}
                          </label>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p role="status" className={styles.description}>
                      {l.noPlan}
                    </p>
                  )}
                </fieldset>
                <fieldset className={styles.days}>
                  <legend>{l.slots}</legend>
                  {lessonSlots.map((slot, i) => (
                    <label key={slot.id}>
                      <input
                        type="checkbox"
                        checked={slots.includes(i + 1)}
                        onChange={() => setSlots(toggle(slots, i + 1))}
                      />
                      {i + 1} · {slot.start}
                    </label>
                  ))}
                </fieldset>
                <fieldset className={styles.days}>
                  <legend>{l.days}</legend>
                  {l.daysShort.map((label, i) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        checked={days.includes(i + 1)}
                        onChange={(e) =>
                          setDays(
                            e.target.checked ? [...days, i + 1] : days.filter((n) => n !== i + 1),
                          )
                        }
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={limitedDates}
                    onChange={(e) => setLimitedDates(e.target.checked)}
                  />
                  {l.limitDates}
                </label>
                {limitedDates && (
                  <div className={styles.fields}>
                    <Field label={l.from}>
                      <input
                        type="date"
                        min={earliest}
                        max={semesterEnd}
                        value={start}
                        required
                        onChange={(e) => {
                          setStart(e.target.value);
                          if (end && end < e.target.value) setEnd(e.target.value);
                        }}
                      />
                    </Field>
                    <Field label={l.to}>
                      <input
                        type="date"
                        min={start || earliest}
                        max={semesterEnd}
                        value={end}
                        required
                        onChange={(e) => setEnd(e.target.value)}
                      />
                    </Field>
                  </div>
                )}
                <Field label={l.priority}>
                  <Select value={goal} onChange={(e) => setGoal(e.target.value as typeof goal)}>
                    {(['balanced', 'compact', 'early'] as const).map((id) => (
                      <option key={id} value={id}>
                        {l[id]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </fieldset>
            ) : (
              <>
                <h3>{l.heading}</h3>
                <p className={styles.summary}>
                  {scope === 'school' ? schools.get(schoolId) : streamNames.get(groupId)} · {year}/
                  {year + 1} · {l.semester} {semester}
                  {limitedDates && (
                    <>
                      {' '}
                      · {date(start)} – {date(end)}
                    </>
                  )}
                </p>
                <p className={styles.description}>
                  {l[preview.source]} · {l[preview.strategy]}
                  <br />
                  {l.covered} {preview.covered} · {l.blocked} {preview.totalSkips}
                </p>
                {scope === 'school' && preview.groupSummary.length > 0 && (
                  <details className={styles.skips}>
                    <summary>{l.byGroup}</summary>
                    <ul>
                      {preview.groupSummary.map((g) => (
                        <li key={g.groupId}>
                          {streamNames.get(g.groupId) ?? g.group} · {l.meetings}: {g.planned} ·{' '}
                          {l.blocked}: {g.skipped}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {preview.rows.length < preview.totalRows && (
                  <p>
                    {l.shown} {preview.rows.length} / {preview.totalRows}
                  </p>
                )}
                {preview.rows.length ? (
                  <div className={styles.scroll} tabIndex={0}>
                    <table>
                      <thead>
                        <tr>
                          {[l.date, l.time, l.group, l.subject, l.type, l.who, l.room].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[...preview.rows]
                          .sort(
                            (a, b) =>
                              a.date.localeCompare(b.date) ||
                              (Number(a.slotId?.slice(1)) || 99) -
                                (Number(b.slotId?.slice(1)) || 99),
                          )
                          .map((row) => (
                            <tr key={row.key}>
                              <td>{date(row.date)}</td>
                              <td>
                                {row.slotId
                                  ? lessonSlots.find((s) => s.id === row.slotId)?.start
                                  : l.linked}
                              </td>
                              <td>{streamNames.get(row.groupId) ?? row.group}</td>
                              <td>{row.subject}</td>
                              <td>{t(kindText[row.kind])}</td>
                              <td>{row.teacher}</td>
                              <td>{row.room ?? '—'}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>{l.empty}</p>
                )}
                {preview.skips.length > 0 && (
                  <details className={styles.skips}>
                    <summary>
                      {l.explain} ({preview.skips.length} / {preview.totalSkips})
                    </summary>
                    <ul>
                      {preview.skips.map((s, i) => (
                        <li key={i}>
                          {l.week} {date(s.week)} · {streamNames.get(s.groupId) ?? s.group} ·{' '}
                          {s.subject} · {t(kindText[s.kind])} —{' '}
                          {l[s.reason === 'room' ? 'noRoom' : s.reason]}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="form-error error-text">
                {error}
              </p>
            )}
            <div className={styles.actions}>
              {preview && (
                <button
                  className="button"
                  disabled={working}
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setError('');
                  }}
                >
                  {l.back}
                </button>
              )}
              {(!preview || preview.draftId) && (
                <button
                  type="submit"
                  className="button primary"
                  disabled={working || (!preview && !canPreview)}
                >
                  {working
                    ? preview
                      ? l.saving
                      : l.working
                    : preview
                      ? confirmLabel(locale, preview.totalRows)
                      : l.preview}
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
function confirmLabel(locale: 'ru' | 'en' | 'kk', count: number) {
  if (locale === 'kk') return String(count) + ' сабақты растау';
  if (locale === 'en') return 'Confirm ' + count + (count === 1 ? ' class' : ' classes');
  const form = new Intl.PluralRules('ru').select(count);
  return (
    'Подтвердить ' +
    count +
    ' ' +
    (form === 'one' ? 'занятие' : form === 'few' ? 'занятия' : 'занятий')
  );
}

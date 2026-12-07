'use client';

import { useState, type FormEvent } from 'react';
import { campusDate, lessonSlots } from '@/lib/studyhub/lesson-rules.mjs';
import { draftLabels } from '@/lib/studyhub/schedule-draft-labels';
import { useI18n } from './preferences';
import { useStudyHub } from './context';
import { Field, Icon, Modal } from './shared';
import styles from './ai-schedule-generator.module.css';

type Kind = 'lecture' | 'practice' | 'srsp';
type Row = {
  key: string;
  date: string;
  kind: Kind;
  slotId: string | null;
  subject: string;
  teacher: string;
  room: string | null;
};
type Skip = {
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
};
const kindText = { lecture: 'Лекция', practice: 'Практика', srsp: 'СРСП' } as const;
const plusDays = (date: string, days: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

export function AiScheduleGenerator() {
  const { user, data, now, request, refresh, notify } = useStudyHub();
  const { locale, t } = useI18n(),
    l = draftLabels[locale];
  const groups = user?.role === 'dean' ? data.groups.filter((g) => g.inDeanSchool) : data.groups;
  const buildings = [
    ...new Map(
      data.rooms
        .filter((r) => r.buildingId && (user?.role !== 'dean' || r.inDeanBuilding))
        .map((r) => [r.buildingId!, r.buildingName || r.buildingId!]),
    ).entries(),
  ];
  const today = campusDate(now),
    initialStart = plusDays(today, (8 - new Date(today + 'T12:00:00Z').getUTCDay()) % 7);
  const [open, setOpen] = useState(false),
    [working, setWorking] = useState(false),
    [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [group, setGroup] = useState(''),
    [building, setBuilding] = useState('');
  const [start, setStart] = useState(initialStart),
    [end, setEnd] = useState(plusDays(initialStart, 4));
  const [days, setDays] = useState([1, 2, 3, 4, 5]),
    [first, setFirst] = useState(1),
    [last, setLast] = useState(8),
    [goal, setGoal] = useState<'balanced' | 'compact' | 'early'>('balanced');
  if (user?.role !== 'admin' && user?.role !== 'dean') return null;
  const groupId = groups.some((g) => g.id === group) ? group : groups[0]?.id || '',
    buildingId = buildings.some(([id]) => id === building) ? building : buildings[0]?.[0] || '';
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
          groupId,
          buildingId,
          start,
          end,
          weekdays: days,
          firstSlot: first,
          lastSlot: last,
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
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(value + 'T12:00:00Z'));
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
                  <Field label={l.group}>
                    <select value={groupId} onChange={(e) => setGroup(e.target.value)} required>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={l.building}>
                    <select
                      value={buildingId}
                      onChange={(e) => setBuilding(e.target.value)}
                      required
                    >
                      {buildings.map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={l.from}>
                    <input
                      type="date"
                      min={today}
                      value={start}
                      required
                      onChange={(e) => {
                        setStart(e.target.value);
                        if (e.target.value && end < e.target.value)
                          setEnd(plusDays(e.target.value, 4));
                      }}
                    />
                  </Field>
                  <Field label={l.to}>
                    <input
                      type="date"
                      min={start}
                      max={start ? plusDays(start, 183) : undefined}
                      value={end}
                      required
                      onChange={(e) => setEnd(e.target.value)}
                    />
                  </Field>
                  <Field label={l.first}>
                    <select
                      value={first}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setFirst(n);
                        if (last < n) setLast(n);
                      }}
                    >
                      {lessonSlots.map((s, i) => (
                        <option key={s.id} value={i + 1}>
                          {i + 1} · {s.start}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={l.last}>
                    <select value={last} onChange={(e) => setLast(Number(e.target.value))}>
                      {lessonSlots.map(
                        (s, i) =>
                          i + 1 >= first && (
                            <option key={s.id} value={i + 1}>
                              {i + 1} · {s.end}
                            </option>
                          ),
                      )}
                    </select>
                  </Field>
                </div>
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
                <Field label={l.priority}>
                  <select value={goal} onChange={(e) => setGoal(e.target.value as typeof goal)}>
                    {(['balanced', 'compact', 'early'] as const).map((id) => (
                      <option key={id} value={id}>
                        {l[id]}
                      </option>
                    ))}
                  </select>
                </Field>
              </fieldset>
            ) : (
              <>
                <h3>{l.heading}</h3>
                <p className={styles.summary}>
                  {groups.find((g) => g.id === groupId)?.name} ·{' '}
                  {buildings.find(([id]) => id === buildingId)?.[1]} · {date(start)} – {date(end)}
                </p>
                <p className={styles.description}>
                  {l[preview.source]} · {l[preview.strategy]}
                  <br />
                  {l.covered} {preview.covered} · {l.blocked} {preview.skips.length}
                </p>
                {preview.rows.length ? (
                  <div className={styles.scroll} tabIndex={0}>
                    <table>
                      <thead>
                        <tr>
                          {[l.date, l.time, l.subject, l.type, l.who, l.room].map((h) => (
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
                      {l.explain} ({preview.skips.length})
                    </summary>
                    <ul>
                      {preview.skips.map((s, i) => (
                        <li key={i}>
                          {l.week} {date(s.week)} · {s.subject} · {t(kindText[s.kind])} —{' '}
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
                  disabled={working || !groupId || !buildingId || !days.length}
                >
                  {working
                    ? preview
                      ? l.saving
                      : l.working
                    : preview
                      ? confirmLabel(locale, preview.rows.length)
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

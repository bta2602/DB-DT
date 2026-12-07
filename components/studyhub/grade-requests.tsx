'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Field, PageHeading, EmptyState } from './shared';
import { gradeRequestLabels } from '@/lib/studyhub/grade-request-labels';
import { formatDate, lessonKindLabel } from '@/lib/studyhub/client-utils';
import { ApprovedGradeEditor, type GradeRequestRecord } from './approved-grade-editor';
import styles from './grade-requests.module.css';

export function GradeRequests() {
  const params = useSearchParams();
  const { user, data, request } = useStudyHub();
  const { locale, t } = useI18n();
  const copy = gradeRequestLabels[locale];
  const [rows, setRows] = useState<GradeRequestRecord[] | null>(null),
    [revision, setRevision] = useState(0);
  const [error, setError] = useState(''),
    [feedback, setFeedback] = useState(''),
    [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState<GradeRequestRecord | null>(null);
  const student = params.get('student') || '',
    lesson = params.get('lesson'),
    assignment = params.get('assignment');
  const group = params.get('group'),
    subject = params.get('subject'),
    year = Number(params.get('year')),
    semester = Number(params.get('semester')),
    phase = params.get('phase');
  const source = lesson ? data.lessons.find((l) => l.id === lesson) : undefined;
  const work = assignment ? data.assignments.find((a) => a.id === assignment) : undefined;
  const learner = data.users.find((u) => u.id === student && u.role === 'student');
  const subjectName = data.subjects.find(
    (s) => s.id === (source?.subjectId || work?.subjectId || subject),
  )?.name;
  const description = source
    ? [t(lessonKindLabel(source.kind)), formatDate(source.date, locale)].join(' · ')
    : work
      ? work.title
      : phase === 'rk1'
        ? 'РК1'
        : phase === 'rk2'
          ? 'РК2'
          : t('Экзамен');
  const phaseTarget =
    !!group && !!subject && Number.isInteger(year) && [1, 2].includes(semester) && !!phase;
  const canRequest =
    !!learner &&
    learner.groupId === (source?.groupId || work?.groupId || group) &&
    user?.role !== 'admin' &&
    (!!source || !!work || phaseTarget);
  useEffect(() => {
    let active = true;
    request<GradeRequestRecord[]>('/api/grade-requests')
      .then((result) => {
        if (active) {
          setRows(result);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request, user?.id, revision]);
  const awaitingDecision = rows?.some(
    (row) => row.teacherId === user?.id && row.status === 'pending',
  );
  useEffect(() => {
    if (!awaitingDecision) return;
    let lastRefresh = 0;
    const refreshVisible = () => {
      const now = Date.now();
      if (document.visibilityState !== 'visible' || now - lastRefresh < 1000) return;
      lastRefresh = now;
      setRevision((value) => value + 1);
    };
    const timer = window.setInterval(refreshVisible, 30000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
    };
  }, [awaitingDecision]);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (busy || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      const target = lesson
        ? { lesson }
        : assignment
          ? { assignment }
          : { group, subject, year, semester, phase };
      const result = await request<{ status: string }>('/api/grade-requests', {
        method: 'POST',
        body: { student, ...target, reason },
      });
      setFeedback(result.status === 'approved' ? copy.already : copy.requested);
      setReason('');
      setRevision((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function decide(id: string, decision: 'approved' | 'denied') {
    if (busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await request('/api/grade-requests/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: { decision },
      });
      setRevision((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.page}>
      <PageHeading
        title={copy.title}
        action={
          <button
            type="button"
            className="button"
            onClick={() => setRevision((v) => v + 1)}
            disabled={busy}
          >
            {copy.refresh}
          </button>
        }
      />
      {student &&
        (canRequest ? (
          <form onSubmit={send} className={'card card-pad ' + styles.form}>
            <h2>{copy.target}</h2>
            <strong>{learner.name}</strong>
            <span>
              {[subjectName, description, phaseTarget ? year + '–' + (year + 1) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <Field label={copy.reason}>
              <textarea
                required
                maxLength={600}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={copy.hint}
              />
            </Field>
            <button className="button primary" disabled={busy || !reason.trim()}>
              {copy.send}
            </button>
          </form>
        ) : (
          <p role="alert">{copy.invalid}</p>
        ))}
      {error && (
        <p role="alert" className="form-error">
          {t(error)}
        </p>
      )}
      {feedback && <p role="status">{feedback}</p>}
      {rows === null && !error && <p role="status">{t('Загрузка раздела…')}</p>}
      {rows?.length === 0 && (
        <EmptyState
          title={copy.empty}
          description={user?.role === 'admin' ? copy.reviewHint : copy.createHint}
        />
      )}
      {rows?.map((row) => (
        <article className={'card card-pad ' + styles.card} key={row.id}>
          <div>
            <span className="small muted">
              {new Intl.DateTimeFormat(locale, {
                dateStyle: 'medium',
                timeZone: 'Asia/Qyzylorda',
              }).format(new Date(row.date + 'T12:00:00Z'))}{' '}
              · {row.groupName}
            </span>
            <span className={styles.state} data-status={row.status}>
              {copy[row.status]}
            </span>
          </div>
          <h3>{row.student}</h3>
          <p>
            {row.subject} · {t(row.target)}
          </p>
          <p>{row.teacher}</p>
          <blockquote>{row.reason}</blockquote>
          {row.decidedBy && (
            <small>
              {copy.approvedBy} · {row.decidedBy}
            </small>
          )}
          {row.status === 'approved' && row.edit && row.teacherId === user?.id && (
            <footer>
              <button type="button" className="button primary" onClick={() => setEditing(row)}>
                {copy.edit}
              </button>
            </footer>
          )}
          {row.status === 'pending' &&
            row.teacherId !== user?.id &&
            (user?.role === 'admin' || user?.role === 'dean') && (
              <footer>
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() => decide(row.id, 'approved')}
                >
                  {copy.approve}
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => decide(row.id, 'denied')}
                >
                  {copy.deny}
                </button>
              </footer>
            )}
        </article>
      ))}
      {editing && (
        <ApprovedGradeEditor
          row={editing}
          onClose={() => {
            setEditing(null);
            setRevision((v) => v + 1);
          }}
        />
      )}
      {user?.role !== 'admin' && (
        <Link className="text-link" href="/journal">
          {copy.journal}
        </Link>
      )}
    </div>
  );
}

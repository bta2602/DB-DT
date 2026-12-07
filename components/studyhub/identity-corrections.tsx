'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type {
  IdentityCorrection,
  IdentityInboxItem,
  IdentityValues,
} from '@/lib/studyhub/api-contract';
import { localeTag, type Locale } from '@/lib/studyhub/i18n';
import { campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { ApiError, useStudyHub } from './context';
import { correctionCopy } from './identity-correction-copy';
import { useI18n } from './preferences';
import { Field, Modal } from './shared';
import { UserNameFields, readUserName } from './user-name-fields';
import styles from './identity-corrections.module.css';

const endpoint = '/api/profile/corrections';
const inbox = endpoint + '/inbox';
const fields = {
  familyName: 'Фамилия',
  givenName: 'Имя',
  patronymic: 'Отчество (если есть)',
  birthDate: 'Дата рождения',
} as const;
const keys = Object.keys(fields) as (keyof IdentityValues)[];

function displayDate(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(localeTag[locale], {
    dateStyle: 'medium',
    timeZone: 'Asia/Almaty',
  }).format(new Date(value));
}

function useCorrections<T>(path: string) {
  const { request } = useStudyHub();
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ revision: number; data?: T; failed?: boolean }>();
  useEffect(() => {
    let active = true;
    request<T>(path).then(
      (data) => {
        if (active) setState({ revision, data });
      },
      () => {
        if (active) setState({ revision, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [request, path, revision]);
  return {
    data: state?.revision === revision ? state.data : undefined,
    failed: state?.revision === revision && state.failed,
    reload: () => setRevision((v) => v + 1),
  };
}

function CorrectionDetails({ item }: { item: IdentityCorrection }) {
  const { t, locale } = useI18n();
  const copy = correctionCopy[locale];
  const show = (key: keyof IdentityValues, value: string | null) =>
    !value ? t('Не указано') : key === 'birthDate' ? displayDate(value, locale) : value;
  return (
    <div className={styles.details}>
      <p className={styles.meta}>
        <strong>{copy[item.status]}</strong>
        <span>
          {copy.createdAt}{' '}
          <time dateTime={item.submittedAt}>{displayDate(item.submittedAt, locale)}</time>
        </span>
        {item.reviewedAt && (
          <span>
            {copy.decidedAt}{' '}
            <time dateTime={item.reviewedAt}>{displayDate(item.reviewedAt, locale)}</time>
          </span>
        )}
      </p>
      <table className={styles.changes}>
        <thead>
          <tr>
            <th scope="col">{copy.field}</th>
            <th scope="col">{copy.before}</th>
            <th scope="col">{copy.after}</th>
          </tr>
        </thead>
        <tbody>
          {keys
            .filter((key) => item.previous[key] !== item.proposed[key])
            .map((key) => (
              <tr key={key}>
                <th scope="row">{t(fields[key])}</th>
                <td>{show(key, item.previous[key])}</td>
                <td>{show(key, item.proposed[key])}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {item.comment && (
        <p className={styles.reply}>
          <strong>{copy.reply}</strong>
          <br />
          {item.comment}
        </p>
      )}
    </div>
  );
}

function CorrectionDialog({
  onClose,
  trigger,
}: {
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { request, now, notify } = useStudyHub();
  const { t, locale } = useI18n();
  const copy = correctionCopy[locale];
  const { data, failed, reload } = useCorrections<{
    current: IdentityValues;
    items: IdentityCorrection[];
  }>(endpoint);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const dateErrorId = useId();
  const moveToResult = useRef(false);
  const result = useRef<HTMLDivElement>(null);
  const pending = data?.items.find((item) => item.status === 'pending');
  const history = data?.items.filter((item) => item.status !== 'pending');
  useEffect(() => {
    if (pending && moveToResult.current) {
      result.current?.focus();
      moveToResult.current = false;
    }
  }, [pending]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!data || busy || pending) return;
    const form = new FormData(event.currentTarget);
    const proposed: IdentityValues = {
      ...readUserName(form),
      birthDate: String(form.get('birthDate') || '') || null,
    };
    setFieldErrors({});
    if (keys.every((key) => proposed[key] === data.current[key])) {
      setError(copy.unchanged);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request(endpoint, { method: 'POST', body: proposed });
      moveToResult.current = true;
      notify(copy.submitted);
      reload();
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : copy.writeFailed);
      if (cause instanceof ApiError) setFieldErrors(cause.fields);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={copy.title}
      onClose={onClose}
      closeDisabled={busy}
      returnFocusRef={trigger}
      className={styles.dialog}
    >
      <div className={styles.stack}>
        {failed ? (
          <p className="error-text" role="alert">
            {copy.failed}
          </p>
        ) : !data ? (
          <p role="status">{copy.loading}</p>
        ) : pending ? (
          <div ref={result} tabIndex={-1}>
            <CorrectionDetails item={pending} />
          </div>
        ) : (
          <form className={styles.form} onSubmit={submit} aria-busy={busy}>
            <p className="muted">{copy.guide}</p>
            <UserNameFields
              user={{ ...data.current, name: '' }}
              errors={fieldErrors}
              disabled={busy}
            />
            <Field label={t('Дата рождения')}>
              <input
                type="date"
                name="birthDate"
                autoComplete="bday"
                defaultValue={data.current.birthDate ?? ''}
                max={campusDate(now)}
                required={Boolean(data.current.birthDate)}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.birthDate)}
                aria-describedby={fieldErrors.birthDate ? dateErrorId : undefined}
              />
              {fieldErrors.birthDate && (
                <span id={dateErrorId} className="auth-field-error">
                  {t(fieldErrors.birthDate)}
                </span>
              )}
            </Field>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <button className="button primary" type="submit" disabled={busy}>
              {copy.send}
            </button>
          </form>
        )}
        {Boolean(history?.length) && (
          <details className={styles.history}>
            <summary>{copy.history}</summary>
            {history?.map((item) => (
              <CorrectionDetails key={item.id} item={item} />
            ))}
          </details>
        )}
        {(failed || pending || error) && (
          <button
            className={`text-link ${styles.inline}`}
            type="button"
            disabled={busy}
            onClick={() => {
              setError('');
              setFieldErrors({});
              reload();
            }}
          >
            {copy.refresh}
          </button>
        )}
      </div>
    </Modal>
  );
}

export function IdentityCorrectionControl() {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        type="button"
        className={`text-link ${styles.inline}`}
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {correctionCopy[locale].open}
      </button>
      {open &&
        createPortal(
          <CorrectionDialog trigger={trigger} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function InboxEntry({ item, onDecision }: { item: IdentityInboxItem; onDecision: () => void }) {
  const { request } = useStudyHub();
  const { t, locale } = useI18n();
  const copy = correctionCopy[locale];
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(status: 'approved' | 'rejected') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request(inbox, {
        method: 'PATCH',
        body: { id: item.id, status, comment: comment.trim() },
      });
      onDecision();
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : copy.writeFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className={styles.entry}>
      <h3>{item.name}</h3>
      <p className={styles.email}>{item.email}</p>
      <CorrectionDetails item={item} />
      {item.status === 'pending' &&
        (item.canReview ? (
          <>
            <Field label={copy.note}>
              <textarea
                rows={2}
                maxLength={1000}
                value={comment}
                disabled={busy}
                onChange={(event) => setComment(event.target.value)}
              />
            </Field>
            <div className={styles.actions}>
              <button
                type="button"
                className="button primary"
                disabled={busy}
                onClick={() => void decide('approved')}
              >
                {copy.approve}
              </button>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => void decide('rejected')}
              >
                {copy.reject}
              </button>
            </div>
          </>
        ) : (
          <p className="muted">{copy.otherAdmin}</p>
        ))}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function InboxList({
  filter,
  page,
  setPage,
}: {
  filter: 'pending' | 'reviewed';
  page: number;
  setPage: (page: number) => void;
}) {
  const { notify, refresh } = useStudyHub();
  const { locale } = useI18n();
  const copy = correctionCopy[locale];
  const { data, failed, reload } = useCorrections<{ items: IdentityInboxItem[]; hasMore: boolean }>(
    inbox + '?status=' + filter + '&page=' + page,
  );
  function afterDecision() {
    notify(copy.saved);
    if (page > 0 && data?.items.length === 1) setPage(page - 1);
    else reload();
    void refresh().catch(() => {});
  }
  return (
    <div className={styles.list}>
      {failed ? (
        <p role="alert" className="error-text">
          {copy.failed}
        </p>
      ) : !data ? (
        <p role="status">{copy.loading}</p>
      ) : data.items.length ? (
        data.items.map((item) => (
          <InboxEntry key={item.id} item={item} onDecision={afterDecision} />
        ))
      ) : (
        <p role="status">{copy.empty}</p>
      )}
      <div className={styles.actions}>
        <button className="button small" type="button" onClick={reload}>
          {copy.refresh}
        </button>
        {(page > 0 || data?.hasMore) && (
          <>
            <button
              className="button small"
              type="button"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              {copy.previous}
            </button>
            <button
              className="button small"
              type="button"
              disabled={!data?.hasMore}
              onClick={() => setPage(page + 1)}
            >
              {copy.next}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function IdentityCorrectionInbox() {
  const { user } = useStudyHub();
  const { locale } = useI18n();
  const copy = correctionCopy[locale];
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'pending' | 'reviewed'>('pending');
  const [page, setPage] = useState(0);
  if (user?.role !== 'admin') return null;
  return (
    <details
      className={`card card-pad ${styles.inbox}`}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{copy.inbox}</summary>
      {open && (
        <>
          <div className={styles.actions}>
            {(['pending', 'reviewed'] as const).map((status) => (
              <button
                type="button"
                key={status}
                className="button small"
                aria-pressed={filter === status}
                onClick={() => {
                  setFilter(status);
                  setPage(0);
                }}
              >
                {copy[status]}
              </button>
            ))}
          </div>
          <InboxList key={filter + page} filter={filter} page={page} setPage={setPage} />
        </>
      )}
    </details>
  );
}

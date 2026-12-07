'use client';

import { LegalLink } from './legal-dialog-context';
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon, Modal } from './shared';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { deletionCopy } from './deletion-copy';
import styles from './deletion-requests.module.css';

type Status = 'submitted' | 'reviewing' | 'answered';
type Item = {
  id: string;
  status: Status;
  submittedAt: string;
  updatedAt: string;
  response: string;
  version: number;
};
type InboxItem = Item & { name: string; email: string };
type Inbox = { items: InboxItem[]; hasMore: boolean };
const ownPath = '/api/privacy/deletion';
const inboxPath = ownPath + '/inbox';

function RequestStatus({ item }: { item: Item }) {
  const { locale } = useI18n(),
    copy = deletionCopy[locale];
  const stamp = (date: string) =>
    new Date(date).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Almaty',
    });
  return (
    <>
      <p>
        <strong>{copy[item.status]}</strong>
      </p>
      <p className="muted">
        {copy.sentAt} · <time dateTime={item.submittedAt}>{stamp(item.submittedAt)}</time>
      </p>
      {item.status !== 'submitted' && (
        <p className="muted">
          {copy.updated} · <time dateTime={item.updatedAt}>{stamp(item.updatedAt)}</time>
        </p>
      )}
      {item.response && (
        <div>
          <strong>{copy.reply}</strong>
          <p className={styles.answer}>{item.response}</p>
        </div>
      )}
    </>
  );
}

export function DataDeletionPanel({ anchor = false }: { anchor?: boolean }) {
  const { locale } = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const [challenge, setChallenge] = useState<[number, number] | null>(null);
  return (
    <>
      <button
        id={anchor ? 'data-deletion' : undefined}
        className={styles.trigger}
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() =>
          setChallenge([1 + Math.floor(Math.random() * 4), 1 + Math.floor(Math.random() * 4)])
        }
      >
        <Icon name="shield" className="sm" />
        {deletionCopy[locale].heading}
      </button>
      {challenge &&
        createPortal(
          <DeletionRequestDialog
            challenge={challenge}
            trigger={trigger}
            onClose={() => setChallenge(null)}
          />,
          document.body,
        )}
    </>
  );
}

function DeletionRequestDialog({
  challenge,
  trigger,
  onClose,
}: {
  challenge: [number, number];
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { request } = useStudyHub();
  const { locale } = useI18n();
  const copy = deletionCopy[locale];
  const [item, setItem] = useState<Item | null | undefined>(undefined);
  const [answer, setAnswer] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const canRequest = item === null || item?.status === 'answered';

  useEffect(() => {
    let active = true;
    request<{ item: Item | null }>(ownPath).then(
      (result) => {
        if (active) setItem(result.item);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [request, revision]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canRequest) return;
    if (answer.trim() !== String(challenge[0] + challenge[1])) {
      setInvalid(true);
      input.current?.focus();
      input.current?.select();
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const result = await request<{ item: Item }>(ownPath, {
        method: 'POST',
        body: { previousId: item?.id ?? null },
      });
      setItem(result.item);
      setAnswer('');
      requestAnimationFrame(() => status.current?.focus());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={copy.heading}
      className={styles.dialog}
      onClose={onClose}
      closeDisabled={busy}
      returnFocusRef={trigger}
    >
      <div className={styles.content}>
        <p>{copy.detail}</p>
        <div className={styles.status} aria-live="polite" ref={status} tabIndex={-1}>
          {item && <RequestStatus item={item} />}
          {item === undefined && !failed && <p>{copy.loading}</p>}
        </div>
        {failed && (
          <p className="error-text" role="alert">
            {copy.failed}
          </p>
        )}
        {canRequest && (
          <form className={styles.confirm} onSubmit={submit}>
            <label>
              <span>{copy.solve}</span>
              <span className={styles.equation}>
                <span>
                  {challenge[0]} + {challenge[1]} =
                </span>
                <input
                  ref={input}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  maxLength={3}
                  value={answer}
                  disabled={busy}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? errorId : undefined}
                  onChange={(event) => {
                    setAnswer(event.target.value);
                    setInvalid(false);
                  }}
                />
              </span>
            </label>
            {invalid && (
              <p id={errorId} role="alert" className="error-text">
                {copy.wrongAnswer}
              </p>
            )}
            <div className={styles.controls}>
              <button type="button" className="button" disabled={busy} onClick={onClose}>
                {copy.cancel}
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {item ? copy.newRequest : copy.send}
              </button>
            </div>
          </form>
        )}
        <div className={styles.links}>
          <LegalLink className="text-link" page="privacy">
            {copy.policy}
          </LegalLink>
          {(item || failed) && (
            <button
              type="button"
              className="text-link"
              disabled={busy}
              onClick={() => {
                setItem(undefined);
                setFailed(false);
                setInvalid(false);
                setAnswer('');
                reload((v) => v + 1);
              }}
            >
              {copy.retry}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function InboxEntry({ item, finish }: { item: InboxItem; finish: () => void }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { request } = useStudyHub(),
    { locale } = useI18n(),
    copy = deletionCopy[locale];
  const [replying, setReplying] = useState(false),
    [response, setResponse] = useState(''),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  async function save(status: 'reviewing' | 'answered') {
    setBusy(true);
    setFailed(false);
    try {
      await request(inboxPath, {
        method: 'PATCH',
        body: {
          id: item.id,
          version: item.version,
          status,
          ...(status === 'answered' ? { response } : {}),
        },
      });
      finish();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className={styles.item}>
      <h3>{item.name}</h3>
      <p>{item.email}</p>
      <RequestStatus item={item} />
      {item.status !== 'answered' && (
        <div className={styles.controls}>
          {item.status === 'submitted' && !replying && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => save('reviewing')}
            >
              {copy.review}
            </button>
          )}
          {!replying && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => {
                setReplying(true);
                requestAnimationFrame(() => input.current?.focus());
              }}
            >
              {copy.answer}
            </button>
          )}
        </div>
      )}
      {replying && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (response.trim()) void save('answered');
          }}
        >
          <label>
            {copy.replyText}
            <textarea
              ref={input}
              required
              maxLength={1000}
              rows={3}
              value={response}
              onChange={(e) => setResponse(e.target.value)}
            />
          </label>
          <div className={styles.controls}>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => setReplying(false)}
            >
              {copy.cancel}
            </button>
            <button type="submit" className="button primary" disabled={busy || !response.trim()}>
              {copy.post}
            </button>
          </div>
        </form>
      )}
      {failed && (
        <p className="error-text" role="alert">
          {copy.failed}
        </p>
      )}
    </article>
  );
}

export function DeletionInbox() {
  const { request, user } = useStudyHub(),
    { locale } = useI18n(),
    copy = deletionCopy[locale];
  const [open, setOpen] = useState(false),
    [filter, setFilter] = useState<'open' | 'answered'>('open'),
    [page, setPage] = useState(0),
    [revision, reload] = useState(0);
  const [result, setResult] = useState<Inbox | null>(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || user?.role !== 'admin') return;
    let active = true;
    request<Inbox>(inboxPath + '?status=' + filter + '&page=' + page).then(
      (r) => {
        if (active) {
          setResult(r);
          setFailed(false);
        }
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [open, user?.role, request, filter, page, revision]);
  function refresh() {
    setResult(null);
    setFailed(false);
    reload((v) => v + 1);
  }
  if (user?.role !== 'admin') return null;
  return (
    <details
      id="deletion-inbox"
      className={styles.panel + ' ' + styles.inbox + ' card card-pad'}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{copy.inbox}</summary>
      <div className={styles.list}>
        <div className={styles.controls}>
          {(['open', 'answered'] as const).map((key) => (
            <button
              key={key}
              type="button"
              className="button"
              aria-pressed={filter === key}
              onClick={() => {
                if (key !== filter) {
                  setFilter(key);
                  setPage(0);
                  refresh();
                }
              }}
            >
              {key === 'open' ? copy.open : copy.closed}
            </button>
          ))}
          <button type="button" className="button" onClick={refresh}>
            {copy.retry}
          </button>
        </div>
        {failed ? (
          <p role="alert" className="error-text">
            {copy.failed}
          </p>
        ) : !result ? (
          <p role="status">{copy.loading}</p>
        ) : result.items.length ? (
          result.items.map((item) => (
            <InboxEntry key={item.id + '-' + item.version} item={item} finish={refresh} />
          ))
        ) : (
          <p role="status">{copy.empty}</p>
        )}
        {(page > 0 || result?.hasMore) && (
          <div className={styles.controls}>
            <button
              type="button"
              className="button"
              disabled={page === 0}
              onClick={() => {
                setPage((p) => p - 1);
                refresh();
              }}
            >
              {copy.previous}
            </button>
            <span>
              {copy.page} {page + 1}
            </span>
            <button
              type="button"
              className="button"
              disabled={!result?.hasMore}
              onClick={() => {
                setPage((p) => p + 1);
                refresh();
              }}
            >
              {copy.next}
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

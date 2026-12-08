'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon, Modal } from './shared';
import { notificationCopy, type NotificationKind } from './notification-copy';
import styles from './notifications.module.css';

type Notice = {
  key: string;
  kind: NotificationKind;
  at: string;
  detail: string;
  extra: string;
  read: boolean;
  href: string | null;
};
type Inbox = { items: Notice[] };
const endpoint = '/api/notifications';

export function NotificationCenter({
  sidebar,
  onNavigate,
}: {
  sidebar: HTMLElement | null;
  onNavigate: () => void;
}) {
  const { request } = useStudyHub();
  const { locale } = useI18n();
  const router = useRouter();
  const copy = notificationCopy[locale];
  const [items, setItems] = useState<Notice[] | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const version = useRef(0);
  const writing = useRef(false);
  const refresh = useCallback(async () => {
    if (writing.current || document.visibilityState === 'hidden') return;
    const next = ++version.current;
    try {
      const inbox = await request<Inbox>(endpoint);
      if (next === version.current) {
        setItems(inbox.items);
        setFailed(false);
      }
    } catch {
      if (next === version.current) setFailed(true);
    }
  }, [request]);
  useEffect(() => {
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 60_000);
    const generation = version;
    document.addEventListener('visibilitychange', refresh);
    return () => {
      generation.current++;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);

  async function mark(keys: string[], href?: string) {
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    const next = ++version.current;
    try {
      if (keys.length) {
        const inbox = await request<Inbox>(endpoint, { method: 'POST', body: { keys } });
        if (version.current !== next) return;
        setItems(inbox.items);
      }
      setFailed(false);
      if (href) {
        setOpen(false);
        onNavigate();
        router.push(href);
      }
    } catch {
      if (next === version.current) setFailed(true);
    } finally {
      writing.current = false;
      if (next === version.current) setSaving(false);
    }
  }

  const unread = items?.filter((item) => !item.read) ?? [];
  const bellLabel = unread.length ? `${copy.title}. ${copy.unread}: ${unread.length}` : copy.title;
  const dates = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Almaty',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  function openInbox(event: MouseEvent<HTMLButtonElement>) {
    trigger.current = event.currentTarget;
    setOpen(true);
    void refresh();
  }
  return (
    <>
      <button
        type="button"
        className={`icon-btn ${styles.bell}`}
        aria-label={bellLabel}
        title={bellLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openInbox}
      >
        <Icon name="bell" />
        {unread.length > 0 && <span className={styles.dot} />}
      </button>
      {sidebar &&
        createPortal(
          <button
            type="button"
            className="nav-item"
            aria-label={bellLabel}
            title={bellLabel}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={openInbox}
          >
            <span className="nav-icon">
              <Icon name="bell" />
            </span>
            <span className="nav-title">{copy.title}</span>
            {unread.length > 0 && <span className="nav-count">{unread.length}</span>}
          </button>,
          sidebar,
        )}
      {open && (
        <Modal
          title={copy.title}
          className={styles.dialog}
          returnFocusRef={trigger}
          onClose={() => setOpen(false)}
        >
          {failed && (
            <div className={styles.toolbar} role="alert">
              <span>{copy.failure}</span>
              <button type="button" className="button small" onClick={() => void refresh()}>
                {copy.retry}
              </button>
            </div>
          )}
          {items === null ? (
            !failed && <p role="status">{copy.loading}</p>
          ) : !items.length ? (
            <p role="status">{copy.empty}</p>
          ) : (
            <>
              <div className={styles.toolbar}>
                <span role="status">
                  {copy.unread} · {unread.length}
                </span>
                {unread.length > 0 && (
                  <button
                    type="button"
                    className="button small"
                    disabled={saving}
                    onClick={() => void mark(unread.map((item) => item.key))}
                  >
                    {copy.markAll}
                  </button>
                )}
              </div>
              <ul aria-label={copy.recent} className={styles.list}>
                {items.map((item) => (
                  <li key={item.key} data-unread={!item.read}>
                    <div className={styles.meta}>
                      <span>{copy[item.kind]}</span>
                      <time dateTime={item.at}>{dates.format(new Date(item.at))}</time>
                    </div>
                    <strong>{item.kind === 'welcome' ? copy.welcomeDetail : item.detail}</strong>
                    {item.extra && <p>{item.extra}</p>}
                    <div className={styles.actions}>
                      {item.href && (
                        <Link
                          href={item.href}
                          onClick={(event) => {
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                              return;
                            event.preventDefault();
                            void mark(item.read ? [] : [item.key], item.href!);
                          }}
                        >
                          {copy.open} <Icon name="arrow" className="sm" />
                        </Link>
                      )}
                      {!item.read && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void mark([item.key])}
                        >
                          <Icon name="check" className="sm" /> {copy.mark}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

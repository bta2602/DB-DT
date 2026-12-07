'use client';

import { useEffect, useState } from 'react';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { recoveryCopy } from './recovery-copy';
import { Modal } from './shared';
import styles from './identity-corrections.module.css';

type Item = { id: string; name: string; email: string };
const path = '/api/auth/recovery/inbox';

export function RecoveryInbox() {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <details
      className={`card card-pad ${styles.inbox}`}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{recoveryCopy[locale].inbox}</summary>
      {open && <RecoveryQueue />}
    </details>
  );
}

function RecoveryQueue() {
  const { locale, t } = useI18n();
  const copy = recoveryCopy[locale];
  const { request } = useStudyHub();
  const [items, setItems] = useState<Item[] | null>(null);
  const [revision, refresh] = useState(0);
  const [selected, setSelected] = useState<Item | null>(null);
  const [verified, setVerified] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let active = true;
    request<{ items: Item[] }>(path).then(
      (r) => {
        if (active) {
          setItems(r.items);
          setLoadError('');
        }
      },
      (cause) => {
        if (active) setLoadError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, [request, revision]);
  function close() {
    setSelected(null);
    setVerified(false);
    setCode('');
    setError('');
  }
  async function review(action: 'issue' | 'dismiss') {
    if (!selected || busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await request<{ code?: string }>(path, {
        method: 'POST',
        body: { userId: selected.id, action, verified },
      });
      if (result.code) setCode(result.code);
      else close();
      refresh((n) => n + 1);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Не удалось выполнить запрос. Повторите попытку позже.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.stack}>
      <div>
        <button type="button" className="button small" onClick={() => refresh((n) => n + 1)}>
          {t('Обновить')}
        </button>
      </div>
      {loadError ? (
        <p className="error-text" role="alert">
          {t(loadError)}
        </p>
      ) : items === null ? (
        <p role="status">{t('Загрузка…')}</p>
      ) : items.length ? (
        <div className={styles.list}>
          {items.map((item) => (
            <div className={styles.entry} key={item.id}>
              <h3>{item.name}</h3>
              <span className={styles.email}>{item.email}</span>
              <div>
                <button type="button" className="button small" onClick={() => setSelected(item)}>
                  {t('Рассмотреть')}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p>{copy.empty}</p>
      )}
      {selected && (
        <Modal title={copy.inbox} onClose={close} closeDisabled={busy} className={styles.dialog}>
          <div className={styles.stack}>
            <p>
              <strong>{selected.name}</strong>
              <br />
              {selected.email}
            </p>
            {code ? (
              <>
                <p>{copy.handoff}</p>
                <label className="field">
                  {copy.code}
                  <input
                    readOnly
                    value={code}
                    autoComplete="off"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </label>
                <button type="button" className="button" onClick={close}>
                  {copy.done}
                </button>
              </>
            ) : (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => setVerified(e.target.checked)}
                  />{' '}
                  {copy.verify}
                </label>
                {error && (
                  <p className="error-text" role="alert">
                    {t(error)}
                  </p>
                )}
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy || !verified}
                    onClick={() => review('issue')}
                  >
                    {copy.issue}
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => review('dismiss')}
                  >
                    {copy.dismiss}
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

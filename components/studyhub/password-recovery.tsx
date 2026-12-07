'use client';

import { passwordHint, passwordMaxLength, passwordMinLength, passwordPattern } from '@/lib/studyhub/password-policy.mjs';

import { useState, type FormEvent } from 'react';
import { projectMail } from '@/lib/studyhub/legal-documents';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Modal } from './shared';
import { PasswordVisibilityButton } from './password-visibility-button';
import { recoveryCopy } from './recovery-copy';
import styles from './identity-corrections.module.css';

export function RecoveryDialog({ close }: { close: () => void }) {
  const { locale, t } = useI18n();
  const copy = recoveryCopy[locale];
  const { request, ready } = useStudyHub();
  const [step, setStep] = useState<'request' | 'redeem' | 'done'>('request');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !ready) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (step === 'request') {
        await request('/api/auth/recovery', { method: 'POST', body: { email } });
        setSent(true);
        setStep('redeem');
      } else {
        if (form.get('password') !== form.get('confirm'))
          throw new Error(t('Пароли не совпадают.'));
        await request('/api/auth/recovery', {
          method: 'POST',
          body: { email, code: form.get('code'), password: form.get('password') },
        });
        setStep('done');
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? t(cause.message)
          : t('Не удалось выполнить запрос. Повторите попытку позже.'),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={copy.title} onClose={close} className={styles.dialog} closeDisabled={busy}>
      {step === 'done' ? (
        <div className={styles.stack}>
          <p role="status">{copy.success}</p>
          <button type="button" className="button primary" onClick={close}>
            {copy.back}
          </button>
        </div>
      ) : (
        <form className={styles.form} onSubmit={submit} aria-busy={busy}>
          {step === 'request' ? (
            <p>{copy.intro}</p>
          ) : (
            <>
              {sent && (
                <p role="status">
                  {copy.sent}{' '}
                  <a className="text-link" href={'mailto:' + projectMail}>
                    {projectMail}
                  </a>
                </p>
              )}
              <p>{copy.hint}</p>
            </>
          )}
          <label className="field">
            {t('Электронная почта')}
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {step === 'redeem' && (
            <>
              <label className="field">
                {copy.code}
                <input
                  name="code"
                  autoComplete="one-time-code"
                  required
                  maxLength={40}
                  spellCheck={false}
                  autoCapitalize="characters"
                />
              </label>
              <div className="field">
                <label htmlFor="recovery-password">{copy.newPassword}</label>
                <div className="auth-password-control">
                  <input
                    id="recovery-password"
                    name="password"
                    type={visible ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={passwordMinLength}
                    pattern={passwordPattern}
                    title={t(passwordHint)}
                    maxLength={passwordMaxLength}
                    required
                    aria-describedby="recovery-password-hint"
                  />
                  <PasswordVisibilityButton
                    inputId="recovery-password"
                    visible={visible}
                    onToggle={() => setVisible(!visible)}
                  />
                </div>
                <small id="recovery-password-hint">
                  {t(passwordHint)}
                </small>
              </div>
              <label className="field">
                {t('Повторите пароль')}
                <input
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  maxLength={passwordMaxLength}
                  required
                />
              </label>
            </>
          )}
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <button type="submit" className="button primary" disabled={busy || !ready}>
              {step === 'request' ? copy.send : copy.save}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => {
                setStep(step === 'request' ? 'redeem' : 'request');
                setError('');
                setSent(false);
                setVisible(false);
              }}
            >
              {step === 'request' ? copy.haveCode : copy.requestCode}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

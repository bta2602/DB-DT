'use client';

import { passwordHint, passwordMaxLength, passwordMinLength, passwordPattern } from '@/lib/studyhub/password-policy.mjs';

import { useI18n } from './preferences';
import Link from 'next/link';
import { LegalLink } from './legal-dialog-context';
import legalStyles from './legal-page.module.css';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { canOpenSection, homeSection, workspaceMenu } from '@/lib/studyhub/client-utils';
import { BirthDateField } from './birth-date-field';
import { birthDateValue } from '@/lib/studyhub/registration.mjs';
import { campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { ApiError, useStudyHub } from './context';
import { Brand, Icon } from './shared';
import { shellLabels } from '@/lib/studyhub/shell-labels';
import { PreferenceControls } from './preference-controls';
import { RegistrationDocuments } from './registration-documents';
import { PasswordVisibilityButton } from './password-visibility-button';
import { RecoveryDialog } from './password-recovery';
import { recoveryCopy } from './recovery-copy';
import { readUserName, UserNameFields } from './user-name-fields';

function AuthField({
  name,
  label,
  type = 'text',
  hint,
  error,
  children,
  ...props
}: {
  name: string;
  label: string;
  type?: string;
  hint?: string;
  error?: string;
  children?: ReactNode;
  autoComplete?: string;
  minLength?: number;
  pattern?: string;
  title?: string;
  maxLength?: number;
  max?: string;
  placeholder?: string;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const password = type === 'password';
  return (
    <div className="field auth-field">
      <label htmlFor={`auth-${name}`}>{label}</label>
      <div className={password ? 'auth-password-control' : 'auth-input-control'}>
        <input
          id={`auth-${name}`}
          name={name}
          type={password && visible ? 'text' : type}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={`auth-${name}-error${hint ? ` auth-${name}-hint` : ''}`}
          {...props}
        />
        {name === 'email' && (
          <span className="campus-input-icon" aria-hidden="true">
            <Icon name="mail" />
          </span>
        )}
        {password && (
          <PasswordVisibilityButton
            inputId={`auth-${name}`}
            visible={visible}
            confirmation={name === 'passwordConfirmation'}
            onToggle={() => setVisible((value) => !value)}
          />
        )}
      </div>
      {hint && (
        <small className="auth-field-hint" id={`auth-${name}-hint`}>
          {hint}
        </small>
      )}
      <span
        id={`auth-${name}-error`}
        className="auth-field-error"
        aria-live="polite"
        hidden={!error}
      >
        {error ? t(error) : null}
      </span>
      {children}
    </div>
  );
}
export function AuthPage({
  register = false,
  returnPath = '/',
}: {
  register?: boolean;
  returnPath?: string;
}) {
  const { t, locale } = useI18n();
  const { authenticate, reloadSession, ready, now, switchingRole, error: sessionError } = useStudyHub();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || switchingRole || !ready) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') || '').trim(),
      password = String(form.get('password') || '');
    const passwordConfirmation = String(form.get('passwordConfirmation') || '');
    setError('');
    setFields({});
    setBusy(true);
    try {
      if (register && password !== passwordConfirmation)
        throw new ApiError(t('Пароли не совпадают.'), 422, {
          passwordConfirmation: t('Повторите тот же пароль.'),
        });
      const session = await authenticate(register, register
          ? {
              ...readUserName(form),
              birthDate: birthDateValue(form.get('birthDate')),
              privacyVersion: form.get('privacyVersion'),
              termsVersion: form.get('termsVersion'),
              email,
              password,
              passwordConfirmation,
            }
          : { email, password });
      const home = '/' + homeSection(session.user?.role, session.user?.groupId);
      const canReturn =
        !register &&
        session.user &&
        canOpenSection(returnPath.slice(1), workspaceMenu(session.user.role, session.user.groupId));
      // The auth route redirects through the shell as soon as the session is published.
      if (returnPath !== '/' && !canReturn) router.replace(home);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Не удалось войти.'));
      if (cause instanceof ApiError) setFields(cause.fields);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      id="main"
      tabIndex={-1}
      className={`publication-login hallmark-auth campus-auth ${register ? 'registration-page' : ''}`}
    >
      <header className="hallmark-auth-header">
        <Brand />
        <div className="auth-preferences">
          <PreferenceControls />
        </div>
      </header>
      <div className="hallmark-auth-layout">
        <section className="login-form-panel" aria-labelledby="auth-title">
          <div className="login-form-inner">
            <h1 id="auth-title" tabIndex={-1} data-skip-target>{register ? t('Создать аккаунт') : shellLabels[locale].login}</h1>
            {sessionError && (
              <div className="publication-error" role="alert">
                <span>{t(sessionError)}</span>
                <button
                  type="button"
                  className="button small"
                  onClick={() => void reloadSession().catch((cause) => setError(cause.message))}
                >
                  {t('Повторить')}
                </button>
              </div>
            )}
            <form
              className="auth-form"
              onSubmit={submit}
              aria-labelledby="auth-title"
              aria-busy={busy}
            >
              {register && <UserNameFields errors={fields} disabled={busy} optionalPatronymicHint />}
              {register && (
                <BirthDateField max={campusDate(now)} error={fields.birthDate} disabled={busy} />
              )}
              <AuthField
                name="email"
                label={t('Электронная почта')}
                type="email"
                autoComplete="username"
                maxLength={254}
                error={fields.email}
                placeholder="name@example.com"
              />
              <AuthField
                name="password"
                label={t('Пароль')}
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={register ? passwordMinLength : undefined}
                pattern={register ? passwordPattern : undefined}
                title={register ? t(passwordHint) : undefined}
                maxLength={passwordMaxLength}
                error={fields.password}
                hint={
                  register
                    ? t(passwordHint)
                    : undefined
                }
              >
                {!register && (
                  <button
                    type="button"
                    className="text-link forgot-password-link"
                    aria-haspopup="dialog"
                    onClick={() => setRecoveryOpen(true)}
                  >
                    {recoveryCopy[locale].forgot}
                  </button>
                )}
              </AuthField>
              {register && (
                <AuthField
                  name="passwordConfirmation"
                  label={t('Повторите пароль')}
                  type="password"
                  autoComplete="new-password"
                  maxLength={passwordMaxLength}
                  error={fields.passwordConfirmation}
                />
              )}
              {register && <RegistrationDocuments errors={fields} disabled={busy} />}
              <p className="error-text" role="alert" hidden={!error}>
                {t(error)}
              </p>
              <button
                className="button primary full"
                type="submit"
                disabled={busy || switchingRole || !ready}
              >
                {busy
                  ? register
                    ? t('Создаём аккаунт…')
                    : t('Входим…')
                  : register
                    ? t('Создать аккаунт')
                    : t('Войти')}
                <Icon name="arrow" className="sm" />
              </button>
            </form>
            <p className="auth-switch-help">
              {register ? t('Уже есть аккаунт?') : t('Ещё нет аккаунта?')}{' '}
              <Link className="text-link" href={register ? '/login' : '/register'}>
                {register ? t('Войти') : t('Зарегистрироваться')}
              </Link>
            </p>
            {register && (
              <p className="login-help">
                {t(
                  'После регистрации вы сможете познакомиться с AIU. Учебный кабинет откроется, когда администратор назначит вам группу.',
                )}
              </p>
            )}
          </div>
        </section>
        <section className="login-story" aria-labelledby="auth-story-title">
          {/* AIU photography: aiu.kz/banners/banner_1.jpeg (detail) and aiu.kz/media/photos/2022/03/04/1H7A7990_1-min.jpg (wide). */}
          <picture>
            <source media="(max-width: 43rem)" srcSet="/studyhub/aiu-campus-wide.webp" />
            <Image
              className="auth-campus-photo"
              src="/studyhub/aiu-campus-facade.webp"
              alt={shellLabels[locale].mainBuilding}
              fill
              unoptimized
              loading="eager"
              fetchPriority="high"
            />
          </picture>
          <div className="login-story-copy">
            <span className="campus-story-institution">Astana International University</span>
            <h2 id="auth-story-title">{t('Учебное пространство')}</h2>
            <p>{t('Расписание, задания и единый журнал оценок в одном учебном пространстве.')}</p>
          </div>
        </section>
      </div>
      <nav aria-label={t('Документы и контакты')} className={legalStyles.authLink}>
            <LegalLink page="privacy">{t('Правовая информация')}</LegalLink>
            <LegalLink page="contacts">{t('Контакты')}</LegalLink>
          </nav>
      {recoveryOpen && <RecoveryDialog close={() => setRecoveryOpen(false)} />}
    </main>
  );
}

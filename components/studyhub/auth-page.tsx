'use client';

import { useI18n } from './preferences';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { homeSection, teachingMenu } from '@/lib/studyhub/client-utils';
import { ApiError, useStudyHub } from './context';
import { Brand, Icon } from './shared';
import { PreferenceControls } from './preference-controls';
import { readUserName, UserNameFields } from './user-name-fields';

function AuthField({
  name,
  label,
  type = 'text',
  hint,
  error,
  ...props
}: {
  name: string;
  label: string;
  type?: string;
  hint?: string;
  error?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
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
        {password && (
          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setVisible(!visible)}
            aria-pressed={visible}
            aria-label={t(
              name === 'passwordConfirmation'
                ? visible
                  ? 'Скрыть повтор пароля'
                  : 'Показать повтор пароля'
                : visible
                  ? 'Скрыть пароль'
                  : 'Показать пароль',
            )}
          >
            {visible ? t('Скрыть') : t('Показать')}
          </button>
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
  const { t } = useI18n();
  const { request, reloadSession, ready, switchingRole, error: sessionError } = useStudyHub();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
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
      await request(`/api/auth/${register ? 'register' : 'login'}`, {
        method: 'POST',
        body: register
          ? { ...readUserName(form), email, password, passwordConfirmation }
          : { email, password },
      });
      const session = await reloadSession();
      const home = '/' + homeSection(session.user?.role);
      const unavailableForDean =
        session.user?.role === 'dean' &&
        returnPath !== '/profile' &&
        !teachingMenu.some(([section]) => '/' + section === returnPath);
      router.replace(
        returnPath === '/' || unavailableForDean ? home : returnPath + window.location.search,
      );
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
      className={`publication-login hallmark-auth ${register ? 'registration-page' : ''}`}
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
            <nav className="auth-mode-switch" aria-label={t('Доступ к аккаунту')}>
              <Link
                href="/login"
                className={!register ? 'active' : ''}
                aria-current={!register ? 'page' : undefined}
              >
                {t('Вход')}
              </Link>
              <Link
                href="/register"
                className={register ? 'active' : ''}
                aria-current={register ? 'page' : undefined}
              >
                {t('Регистрация')}
              </Link>
            </nav>
            <h1 id="auth-title">{register ? t('Создать аккаунт') : t('Войти в StudyHUB')}</h1>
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
              {register && <UserNameFields errors={fields} disabled={busy} />}
              <AuthField
                name="email"
                label={t('Электронная почта')}
                type="email"
                autoComplete="username"
                maxLength={254}
                error={fields.email}
                placeholder="name@college.kz"
              />
              <AuthField
                name="password"
                label={t('Пароль')}
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={register ? 12 : undefined}
                maxLength={128}
                error={fields.password}
                hint={
                  register
                    ? t('От 12 до 128 символов. Можно использовать слова и пробелы.')
                    : undefined
                }
              />
              {register && (
                <AuthField
                  name="passwordConfirmation"
                  label={t('Повторите пароль')}
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                  error={fields.passwordConfirmation}
                />
              )}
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
              </button>
            </form>
            <p className="auth-switch-help">
              {register ? t('Уже есть аккаунт?') : t('Ещё нет аккаунта?')}{' '}
              <Link className="text-link" href={register ? '/login' : '/register'}>
                {register ? t('Войти') : t('Зарегистрироваться')}
              </Link>
            </p>
            <p className="login-help">
              {register
                ? t(
                    'После регистрации откроется личный кабинет студента. Группу и доступ преподавателя назначает администратор.',
                  )
                : t(
                    'Войдите с почтой и паролем своего аккаунта. Если вы преподаватель, права доступа назначает администратор.',
                  )}
            </p>
          </div>
        </section>
        <section className="login-story" aria-labelledby="auth-story-title">
          <div className="login-story-copy">
            <h2 id="auth-story-title">{t('Учебное пространство')}</h2>
            <p>{t('Расписание, задания и единый журнал оценок в одном учебном пространстве.')}</p>
            <ul className="login-benefits">
              {(
                [
                  ['calendar', 'Расписание'],
                  ['tasks', 'Задания'],
                  ['chart', 'Результаты'],
                ] as const
              ).map(([icon, label]) => (
                <li key={icon}>
                  <Icon name={icon} />
                  {t(label)}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </main>
  );
}

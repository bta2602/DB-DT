'use client';

import { useState, type FormEvent } from 'react';
import type { User } from '@/lib/studyhub/api-contract';
import { initials, roles } from '@/lib/studyhub/client-utils';
import { ApiError, useStudyHub } from './context';
import { useI18n } from './preferences';
import { Field } from './shared';
import { readUserName, UserNameFields } from './user-name-fields';

export function ProfileForm({ user }: { user: User }) {
  const { t } = useI18n();
  const { data, mutate, notify, accountEmail } = useStudyHub();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nameErrors, setNameErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = readUserName(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    setNameErrors({});
    try {
      await mutate('PATCH', '/api/profile', { ...name, version: user.version });
      notify(t('Профиль сохранён.'));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t('Не удалось выполнить действие. Попробуйте ещё раз.'),
      );
      if (failure instanceof ApiError) setNameErrors(failure.fields);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card card-pad profile-form" aria-busy={busy}>
      <header className="profile-form-summary">
        <span className="avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <div>
          <strong>{user.name}</strong>
          <p className="muted">
            {t(roles[user.role])}
            {user.groupId
              ? ` · ${data.groups.find((item) => item.id === user.groupId)?.name || t('Группа не указана')}`
              : ''}
          </p>
        </div>
      </header>
      <UserNameFields user={user} errors={nameErrors} disabled={busy} />
      <Field label={t('Электронная почта')}>
        <input type="email" value={accountEmail ?? user.email} disabled />
      </Field>
      <p className="form-error error-text" role="alert">
        {t(error)}
      </p>
      <button className="button primary mt" type="submit" disabled={busy}>
        {busy ? t('Сохраняем…') : t('Сохранить')}
      </button>
    </form>
  );
}

'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { OwnProfile, User } from '@/lib/studyhub/api-contract';
import { formatFullDate, roles } from '@/lib/studyhub/client-utils';
import { splitLegacyName } from '@/lib/studyhub/user-names.mjs';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';
import { IdentityCorrectionControl } from './identity-corrections';
import { ProfileAvatar } from './profile-avatar';
import { ProfilePhotoCropDialog } from './profile-photo-crop-dialog';
import styles from './profile-photo.module.css';

export function ProfileForm({ user }: { user: User }) {
  const { t, locale } = useI18n();
  const { data, saveProfilePhoto, notify, accountEmail, request } = useStudyHub();
  const [personal, setPersonal] = useState<OwnProfile | null>(null);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    void request<OwnProfile>('/api/profile').then(
      (profile) => {
        if (active) setPersonal(profile);
      },
      () => {
        if (active) setProfileUnavailable(true);
      },
    );
    return () => {
      active = false;
    };
  }, [request, user.id, user.version]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const photoHintId = useId();
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [resetPhoto, setResetPhoto] = useState(false);
  const names = user.familyName || user.givenName ? user : splitLegacyName(user.name);
  const birthDate = personal?.birthDate;

  async function restorePhoto() {
    if (busy || !resetPhoto) return;
    setBusy(true);
    setError('');
    try {
      await saveProfilePhoto(user, null);
      setResetPhoto(false);
      notify(t('Фото профиля сохранено.'));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t('Не удалось выполнить действие. Попробуйте ещё раз.'),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card card-pad profile-form" aria-busy={busy}>
      <header className="profile-form-summary">
        <button
          type="button"
          ref={avatarButton}
          className={styles.photoButton}
          aria-label={t('Изменить фото')}
          title={t('Изменить фото')}
          aria-describedby={photoHintId}
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <ProfileAvatar user={resetPhoto ? { ...user, photoId: undefined } : user} size={72} />
          <span className={styles.pencil}>
            <Icon name="edit" />
          </span>
        </button>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          ref={fileInput}
          onChange={(event) => {
            const next = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (next) {
              setError('');
              setResetPhoto(false);
              setCropSource(next);
            }
          }}
        />
        <div>
          <strong>{user.name}</strong>
          <p className="muted">
            {t(roles[user.role])}
            {user.groupId
              ? ` · ${data.groups.find((item) => item.id === user.groupId)?.name || t('Группа не указана')}`
              : ''}
          </p>
          <small id={photoHintId} className={styles.hint}>
            {t(
              resetPhoto
                ? 'Нажмите «Сохранить», чтобы применить фото.'
                : 'JPG, PNG или WebP, до 12 МБ.',
            )}
          </small>
          {user.photoId && !resetPhoto && (
            <button
              type="button"
              className={`text-link ${styles.photoAction}`}
              disabled={busy}
              onClick={() => {
                setResetPhoto(true);
                setError('');
              }}
            >
              {t('Вернуть стандартное фото')}
            </button>
          )}
        </div>
      </header>
      {resetPhoto && (
        <div className={styles.photoActions}>
          <button className="button primary" type="button" disabled={busy} onClick={restorePhoto}>
            {busy ? t('Сохраняем…') : t('Сохранить')}
          </button>
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => {
              setResetPhoto(false);
              setError('');
              avatarButton.current?.focus();
            }}
          >
            {t('Отмена')}
          </button>
        </div>
      )}
      {error && (
        <p className="form-error error-text" role="alert">
          {t(error)}
        </p>
      )}
      <dl className={styles.details}>
        <div>
          <dt>{t('Фамилия')}</dt>
          <dd>{names.familyName || '—'}</dd>
        </div>
        <div>
          <dt>{t('Имя')}</dt>
          <dd>{names.givenName || '—'}</dd>
        </div>
        <div>
          <dt>{t('Отчество (если есть)')}</dt>
          <dd>{names.patronymic || '—'}</dd>
        </div>
        <div>
          <dt>{t('Дата рождения')}</dt>
          <dd aria-busy={!personal && !profileUnavailable}>
            {birthDate ? (
              <time dateTime={birthDate}>{formatFullDate(birthDate, locale, 'long')}</time>
            ) : !personal && !profileUnavailable ? (
              '…'
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className={styles.email}>
          <dt>{t('Электронная почта')}</dt>
          <dd>{accountEmail ?? user.email}</dd>
        </div>
      </dl>
      {profileUnavailable && (
        <p role="alert" className="form-error error-text">
          {t('Не удалось загрузить дату рождения.')}
        </p>
      )}
      <IdentityCorrectionControl key={user.version} />
      {cropSource && (
        <ProfilePhotoCropDialog
          file={cropSource}
          returnFocusRef={avatarButton}
          onCancel={() => setCropSource(null)}
          onSave={async (file) => {
            await saveProfilePhoto(user, file);
            setCropSource(null);
            notify(t('Фото профиля сохранено.'));
          }}
        />
      )}
    </section>
  );
}

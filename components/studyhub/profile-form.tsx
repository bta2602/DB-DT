'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { OwnProfile, User } from '@/lib/studyhub/api-contract';
import { roles } from '@/lib/studyhub/client-utils';
import { splitLegacyName } from '@/lib/studyhub/user-names.mjs';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';
import { IdentityCorrectionControl } from './identity-corrections';
import { ProfileAvatar } from './profile-avatar';
import { ProfilePhotoCropDialog, type ProfilePhotoCrop } from './profile-photo-crop-dialog';
import styles from './profile-photo.module.css';

export function ProfileForm({ user }: { user: User }) {
  const { t, locale } = useI18n();
  const { data, mutate, notify, accountEmail, request } = useStudyHub();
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
  }, [request, user.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const editCropButton = useRef<HTMLButtonElement>(null);
  const photoHintId = useId();
  const [photo, setPhoto] = useState<{
    source: File;
    crop: ProfilePhotoCrop;
    file: File;
    url: string;
  } | null>(null);
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [resetPhoto, setResetPhoto] = useState(false);
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo],
  );
  const names = user.familyName || user.givenName ? user : splitLegacyName(user.name);
  const birthDate = personal?.birthDate;

  async function savePhoto() {
    if (busy || (!photo && !resetPhoto)) return;
    setBusy(true);
    setError('');
    try {
      if (photo) {
        const upload = new FormData();
        upload.set('version', String(user.version));
        upload.set('file', photo.file);
        await mutate('PATCH', '/api/profile', upload);
      } else {
        await mutate('PATCH', '/api/profile', {
          version: user.version,
          resetPhoto: true,
        });
      }
      notify(t('Профиль сохранён.'));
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
          <ProfileAvatar
            user={resetPhoto ? { ...user, photoId: undefined } : user}
            preview={photo?.url}
            size={72}
          />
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
              photo || resetPhoto
                ? 'Нажмите «Сохранить», чтобы применить фото.'
                : 'JPG, PNG или WebP, до 12 МБ.',
            )}
          </small>
          {photo && (
            <button
              type="button"
              ref={editCropButton}
              className={`text-link ${styles.photoAction}`}
              disabled={busy}
              onClick={() => setCropSource(photo.source)}
            >
              {t('Изменить кадр')}
            </button>
          )}
          {(photo || (user.photoId && !resetPhoto)) && (
            <button
              type="button"
              className={`text-link ${styles.photoAction}`}
              disabled={busy}
              onClick={() => {
                setPhoto(null);
                setResetPhoto(Boolean(user.photoId));
                setError('');
              }}
            >
              {t('Вернуть стандартное фото')}
            </button>
          )}
        </div>
      </header>
      {(photo || resetPhoto) && (
        <div className={styles.photoActions}>
          <button className="button primary" type="button" disabled={busy} onClick={savePhoto}>
            {busy ? t('Сохраняем…') : t('Сохранить')}
          </button>
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => {
              setPhoto(null);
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
              <time dateTime={birthDate}>
                {new Intl.DateTimeFormat(locale, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(new Date(birthDate))}
              </time>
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
      <IdentityCorrectionControl />
      {cropSource && (
        <ProfilePhotoCropDialog
          file={cropSource}
          initialCrop={photo?.source === cropSource ? photo.crop : undefined}
          returnFocusRef={photo?.source === cropSource ? editCropButton : avatarButton}
          onCancel={() => setCropSource(null)}
          onApply={(file, crop) => {
            setPhoto({ source: cropSource, crop, file, url: URL.createObjectURL(file) });
            setResetPhoto(false);
            setError('');
            setCropSource(null);
          }}
        />
      )}
    </section>
  );
}

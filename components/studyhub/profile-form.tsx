'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { OwnProfile, User } from '@/lib/studyhub/api-contract';
import { formatFullDate, roles } from '@/lib/studyhub/client-utils';
import { studentGpa } from '@/lib/studyhub/grade-scale.mjs';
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
  const { data, saveProfilePhoto, notify, accountEmail, ownBirthDate, request } = useStudyHub();
  const [personal, setPersonal] = useState<OwnProfile | null>(null);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  useEffect(() => {
    if (user.role !== 'teacher' && ownBirthDate !== undefined) return;
    let active = true;
    void request<OwnProfile>('/api/profile').then(
      (profile) => {
        if (active) {
          setPersonal(profile);
          setProfileUnavailable(false);
        }
      },
      () => {
        if (active) setProfileUnavailable(true);
      },
    );
    return () => {
      active = false;
    };
  }, [request, user.id, user.role, user.version, ownBirthDate]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const uploadId = useId();
  const chooseFile = useRef<HTMLButtonElement>(null);
  const [choosingPhoto, setChoosingPhoto] = useState(false);
  useEffect(() => {
    if (choosingPhoto) chooseFile.current?.focus();
  }, [choosingPhoto]);
  function closeChoice() {
    setChoosingPhoto(false);
    avatarButton.current?.focus();
  }
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [resetPhoto, setResetPhoto] = useState(false);
  const names = user.familyName || user.givenName ? user : splitLegacyName(user.name);
  const birthDate = ownBirthDate !== undefined ? ownBirthDate : personal?.birthDate;
  const teaching = personal?.teaching;
  const awaitingProfile = !personal && !profileUnavailable;
  const pendingValue = awaitingProfile ? '…' : '—';
  const teachingSchools = teaching?.schoolNames ?? [];
  const group = data.groups.find((item) => item.id === user.groupId);
  const subgroup = data.users.find((item) => item.id === user.id)?.subgroup;
  const gpa = user.role === 'student'
    ? studentGpa(user.id, data.periodMarks, data.archivedResults)
    : null;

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
          aria-expanded={choosingPhoto}
          aria-controls={choosingPhoto ? uploadId : undefined}
          disabled={busy}
          onClick={() => {
            setResetPhoto(false);
            setError('');
            setChoosingPhoto((open) => !open);
          }}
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
              setChoosingPhoto(false);
              setError('');
              setResetPhoto(false);
              setCropSource(next);
            }
          }}
        />
        <div>
          <strong>{user.name}</strong>
          <p className="muted">{t(roles[user.role])}</p>
          {resetPhoto && (
            <small className={styles.hint}>{t('Нажмите «Сохранить», чтобы применить фото.')}</small>
          )}
          {user.photoId && !resetPhoto && !choosingPhoto && (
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
      {choosingPhoto && (
        <div
          id={uploadId}
          className={styles.uploadChoice}
          role="group"
          aria-label={t('Изменить фото')}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              closeChoice();
            }
          }}
        >
          <p id={uploadId + '-formats'}>{t('JPG, PNG или WebP, до 12 МБ.')}</p>
          <div className={styles.photoActions}>
            <button
              ref={chooseFile}
              type="button"
              className="button small primary"
              aria-describedby={uploadId + '-formats'}
              onClick={() => fileInput.current?.click()}
            >
              {t('Выбрать фото')}
            </button>
            <button type="button" className="button small" onClick={closeChoice}>
              {t('Отмена')}
            </button>
          </div>
        </div>
      )}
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
        {user.role === 'student' && (
          <div>
            <dt>{t('GPA по итоговым оценкам')}</dt>
            <dd>
              {gpa === null
                ? '—'
                : new Intl.NumberFormat(locale, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).format(gpa) + ' / 4'}
              <br />
              <small>{t('Все дисциплины имеют одинаковый вес')}</small>
            </dd>
          </div>
        )}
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
          <dd aria-busy={birthDate === undefined && awaitingProfile}>
            {birthDate ? (
              <time dateTime={birthDate}>{formatFullDate(birthDate, locale, 'long')}</time>
            ) : birthDate === undefined && awaitingProfile ? (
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
        {user.role === 'teacher' && (
          <>
            <div className={styles.email}>
              <dt>
                {t(
                  teachingSchools.length > 1
                    ? 'Высшие школы по учебной нагрузке'
                    : 'Высшая школа по учебной нагрузке',
                )}
              </dt>
              <dd aria-busy={awaitingProfile}>
                {teachingSchools.map((school) => (
                  <div key={school}>{school}</div>
                ))}
                {!teaching && pendingValue}
                {teaching &&
                  !teachingSchools.length &&
                  t(
                    teaching.groupCount ? 'Школа не указана' : 'Учебная нагрузка пока не назначена',
                  )}
              </dd>
            </div>
            <div>
              <dt>{t('Количество групп')}</dt>
              <dd aria-busy={awaitingProfile}>{teaching?.groupCount ?? pendingValue}</dd>
            </div>
            <div>
              <dt>{t('Количество предметов')}</dt>
              <dd aria-busy={awaitingProfile}>{teaching?.subjectCount ?? pendingValue}</dd>
            </div>
          </>
        )}
        {user.role === 'student' && (
          <>
            <div>
              <dt>{t('Курс')}</dt>
              <dd>{group?.course ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('Группа')}</dt>
              <dd>{group?.name ?? t('Группа пока не назначена')}</dd>
            </div>
            {subgroup != null && <div>
              <dt>{t('Подгруппа')}</dt><dd>{subgroup}</dd>
            </div>}
            <div className={styles.email}>
              <dt>{t('Код образовательной программы')}</dt>
              <dd>{group?.officialProgramCode ?? '—'}</dd>
            </div>
          </>
        )}
      </dl>
      {profileUnavailable && (
        <p role="alert" className="form-error error-text">
          {t(
            user.role === 'teacher'
              ? 'Не удалось загрузить данные профиля.'
              : 'Не удалось загрузить дату рождения.',
          )}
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

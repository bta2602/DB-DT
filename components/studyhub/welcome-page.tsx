'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@/lib/studyhub/api-contract';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';
import styles from './welcome.module.css';

const resources = [
  {
    title: 'Студенческая жизнь',
    detail: 'Клубы, студенческий парламент и дом студентов',
    path: '/life-at-aiu',
    icon: 'users',
  },
  {
    title: 'Документы университета',
    detail: 'Академическая политика и правила для студентов',
    path: '/students/documents',
    icon: 'book',
  },
  {
    title: 'Психологическая служба',
    detail: 'Консультации и запись на встречу',
    path: '/students/psychological-counseling',
    icon: 'user',
  },
];

export function WelcomePage() {
  const { t, locale } = useI18n();
  const { user, request, reloadSession } = useStudyHub();
  const checking = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const check = useCallback(
    async (manual = false) => {
      if (checking.current) return;
      checking.current = true;
      if (manual) {
        setBusy(true);
        setStatus('');
      }
      try {
        const session = await request<Session>('/api/session');
        if (
          !session.user ||
          session.user.id !== user?.id ||
          session.user.role !== 'student' ||
          session.user.groupId
        )
          await reloadSession();
        else if (manual) setStatus('Проверено. Группа пока не назначена.');
      } catch {
        if (manual) setStatus('Не удалось проверить статус. Попробуйте ещё раз.');
      } finally {
        checking.current = false;
        if (manual) setBusy(false);
      }
    },
    [user, request, reloadSession],
  );
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    onVisible();
    const timer = window.setInterval(onVisible, 45000);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [check]);
  return (
    <div className={styles.welcome}>
      <div className={styles.hero}>
        <div>
          <span lang="en">Astana International University</span>
          <h1>{t('Добро пожаловать в AIU')}</h1>
          <p>
            {t(
              'Здесь появятся ваше расписание, задания и журнал успеваемости. Пока можно познакомиться с университетом или настроить свой профиль.',
            )}
          </p>
          <Link href="/profile">
            {t('Мой профиль')} <Icon name="arrow" className="sm" />
          </Link>
        </div>
        <div aria-hidden="true" className={styles.photo} />
      </div>
      <section className={styles.status} aria-labelledby="group-status">
        <Icon name="clock" />
        <div>
          <h2 id="group-status">{t('Ожидаем назначения группы')}</h2>
          <p>
            {t('Администратор добавит вас в учебную группу. Эта страница обновится автоматически.')}
          </p>
        </div>
        <button
          type="button"
          className="button secondary small"
          disabled={busy}
          onClick={() => void check(true)}
        >
          {t(busy ? 'Проверяем…' : 'Проверить статус')}
        </button>
        {status && <small role="status">{t(status)}</small>}
      </section>
      <section className={styles.resources} aria-labelledby="university-links">
        <h2 id="university-links">{t('Знакомство с университетом')}</h2>
        {resources.map((resource) => (
          <a
            href={'https://aiu.kz' + resource.path + '?lang=' + locale}
            target="_blank"
            rel="noopener noreferrer"
            key={resource.path}
          >
            <Icon name={resource.icon} />
            <span>
              <strong>{t(resource.title)}</strong>
              <small>{t(resource.detail)}</small>
            </span>
            <b aria-hidden="true">↗</b>
          </a>
        ))}
      </section>
    </div>
  );
}

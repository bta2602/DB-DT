'use client';

import Link from 'next/link';
import { LegalLink } from './legal-dialog-context';
import legalStyles from './legal-page.module.css';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Fragment,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { formatDate, dateKey, homeSection, roles, teachingMenu } from '@/lib/studyhub/client-utils';
import type { Role } from '@/lib/studyhub/api-contract';
import { isInstructorRole } from '@/lib/studyhub/roles.mjs';
import { useStudyHub } from './context';
import { AuthPage } from './auth-page';
import { AinaMark } from './aina-mark';
import { ProfileForm } from './profile-form';
import { DataDeletionPanel } from './deletion-requests';
import { ProfileAvatar } from './profile-avatar';
import { RoleControl } from './role-control';
import { Brand, EmptyState, Icon, Modal } from './shared';
import { useI18n } from './preferences';
import { navigateSidebar, PreferenceControls } from './preference-controls';
import { campusLabels } from '@/lib/studyhub/campus-labels';
import { shellLabels } from '@/lib/studyhub/shell-labels';

const mobileNavigation = '(max-width: 60rem)';

function subscribeNavigation(onChange: () => void) {
  const media = window.matchMedia(mobileNavigation);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

const isCompactNavigation = () => window.matchMedia(mobileNavigation).matches;
const isCompactOnServer = () => false;

const titles: Record<string, string> = {
  today: 'Сегодня',
  overview: 'Обзор занятий',
  schedule: 'Расписание',
  rooms: 'Аудитории',
  people: 'Пользователи и группы',
  journal: 'Журнал',
  review: 'Проверка работ',
  assignments: 'Мои задания',
  subjects: 'Журнал (ЖТУ)',
  gradeTools: 'Калькулятор и прогноз',
  documents: 'Справки и транскрипт',
  statistics: 'Статистика',
  support: 'Айна',
  welcome: 'Знакомство с университетом',
  'grade-requests': 'Запросы на изменение оценок',
  tasks: 'Задания',
  profile: 'Профиль',
  academic: 'Учебные настройки',
};
const menus: Record<Role, [string, string][]> = {
  dean: [...teachingMenu, ['statistics', 'chart']],
  admin: [
    ['overview', 'grid'],
    ['statistics', 'chart'],
    ['schedule', 'calendar'],
    ['rooms', 'building'],
    ['people', 'users'],
    ['academic', 'book'],
  ],
  teacher: [...teachingMenu, ['statistics', 'chart']],
  student: [
    ['today', 'home'],
    ['schedule', 'calendar'],
    ['subjects', 'book'],
    ['gradeTools', 'math'],
    ['tasks', 'tasks'],
    ['documents', 'file'],
  ],
};

// Pages pass their content to this shell, so navigation can load each route separately.
export function StudyHubApp({
  section = '',
  children,
}: {
  section?: string;
  children?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { user, data, ready, error, now, request, reloadSession, refresh, notify, switchingRole } =
    useStudyHub();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [menu, setMenu] = useState(false);
  const compact = useSyncExternalStore(subscribeNavigation, isCompactNavigation, isCompactOnServer);
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const accountButton = useRef<HTMLButtonElement>(null);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const mobileCloseButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const accountReturnFocus = useRef<HTMLElement | null>(null);
  const home = homeSection(user?.role, user?.groupId);
  const pendingGroup = home === 'welcome';
  const page = section || home;
  const mustOpenHome = Boolean(user && !['register', 'login', 'profile', 'support'].includes(page) &&
    (pendingGroup ? page !== 'welcome' : page === 'welcome'));
  useEffect(() => {
    if (mustOpenHome) router.replace('/' + home);
  }, [mustOpenHome, home, router]);
  const activeNav =
    page === 'subjects' && searchParams.get('tools') === 'grades' ? 'gradeTools' : page;
  const refreshLabel = t('Обновить данные');

  useEffect(() => {
    document.title = `StudyHUB · ${page === 'academic' ? campusLabels[locale].academic : t(titles[page] || (page === 'register' ? 'Регистрация' : 'Вход'))}`;
  }, [page, t, locale]);

  const closeMenu = useCallback(() => {
    setMenu(false);
    requestAnimationFrame(() => mobileMenuButton.current?.focus());
  }, []);

  useEffect(() => {
    if (!menu) return;
    mobileCloseButton.current?.focus();
    const breakpoint = window.matchMedia(mobileNavigation);
    const resize = (event: MediaQueryListEvent) => {
      if (!event.matches) setMenu(false);
    };
    const navigate = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
      if (event.key === 'Escape' && !accountOpen) {
        event.preventDefault();
        closeMenu();
      }
      if (event.key !== 'Tab' || !navigation.current) return;
      const items = navigation.current.querySelectorAll<HTMLElement>('button, a[href]');
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    breakpoint.addEventListener('change', resize);
    document.addEventListener('keydown', navigate);
    return () => {
      breakpoint.removeEventListener('change', resize);
      document.removeEventListener('keydown', navigate);
    };
  }, [menu, accountOpen, closeMenu]);

  function openAccount(trigger: HTMLElement) {
    accountReturnFocus.current = menu ? mobileMenuButton.current : trigger;
    setMenu(false);
    setAccountOpen(true);
  }

  useEffect(() => {
    const legacy = window.location.hash.slice(1);
    if (titles[legacy] || legacy === 'register') router.replace('/' + legacy);
  }, [router]);

  async function logout() {
    setBusy(true);
    setLoggingOut(true);
    try {
      await request('/api/auth/logout', { method: 'POST', body: {} });
      await reloadSession();
      setAccountOpen(false);
      router.replace('/login');
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Не удалось выйти.');
    } finally {
      setBusy(false);
      setLoggingOut(false);
    }
  }

  async function refreshData() {
    setBusy(true);
    try {
      await refresh();
      notify('Данные обновлены.');
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Не удалось обновить данные.');
    } finally {
      setBusy(false);
    }
  }

  if (!user) {
    return (
      <AuthPage
        key={section === 'register' ? 'register' : 'login'}
        register={section === 'register'}
        returnPath={section && !['login', 'register'].includes(section) ? '/' + section : '/'}
      />
    );
  }
  if (!ready || mustOpenHome || ['login', 'register'].includes(section)) {
    return (
      <main id="main" tabIndex={-1} className="boot-state" role="status">
        {t('Открываем StudyHUB…')}
      </main>
    );
  }

  const nav = pendingGroup ? [['welcome', 'building']] : [
    ...menus[user.role],
    ...(user.role === 'student' ? [] : [['grade-requests', 'edit']]),
  ];
  const allowed = nav.some(([item]) => item === page) || page === 'profile' || page === 'support';
  const waiting = data.submissions.filter((submission) => submission.status === 'submitted').length;
  const pageHasDate =
    page === 'today' || page === 'overview' || (user.role === 'dean' && page === 'schedule');

  const profileActions = (anchor: boolean) => (
    <div className="account-actions">
      <button
        type="button"
        className="button danger full"
        disabled={busy || switchingRole}
        onClick={() => void logout()}
      >
        <Icon name="logout" className="sm" />
        {t(loggingOut ? 'Выходим…' : 'Выйти из аккаунта')}
      </button>
      <DataDeletionPanel key={user.id} anchor={anchor} />
    </div>
  );

  return (
    <>
      <button
        type="button"
        className={`mobile-nav-shade hub-nav-shade ${menu ? 'open' : ''}`}
        onClick={closeMenu}
        aria-hidden="true"
        tabIndex={-1}
      />
      <aside
        onKeyDown={navigateSidebar}
        className={`sidebar hub-navigation ${menu ? 'open' : ''}`}
        ref={navigation}
        id="main-navigation"
        role={menu ? 'dialog' : undefined}
        aria-modal={menu || undefined}
        inert={(compact && !menu) || undefined}
        aria-label={t('Главная навигация')}
      >
        <div className="hub-navigation-header">
          <Brand />
          <button
            ref={mobileCloseButton}
            type="button"
            className="icon-btn mobile-menu hub-nav-close"
            aria-label={t('Закрыть меню')}
            onClick={closeMenu}
          >
            <Icon name="close" />
          </button>
        </div>
        <nav className="nav-list" aria-label={t('Главная навигация')}>
          {nav.map(([item, icon]) => (
            <Link
              key={item}
              href={item === 'gradeTools' ? '/subjects?tools=grades' : '/' + item}
              className={`nav-item ${activeNav === item ? 'active' : ''}`}
              aria-current={activeNav === item ? 'page' : undefined}
              onClick={() => setMenu(false)}
            >
              <span className="nav-icon">
                <Icon name={icon} />
              </span>
              <span className="nav-title">
                {item === 'overview'
                  ? t('Обзор')
                  : item === home && item !== 'schedule' && item !== 'welcome'
                    ? shellLabels[locale].home
                    : item === 'academic'
                      ? campusLabels[locale].academic
                      : t(titles[item])}
              </span>
              {item === 'review' && waiting > 0 && <span className="nav-count">{waiting}</span>}
            </Link>
          ))}
          <button
            type="button"
            className="nav-item"
            aria-haspopup="dialog"
            onClick={(event) => openAccount(event.currentTarget)}
          >
            <span className="nav-icon">
              <Icon name="user" />
            </span>
            <span className="nav-title">{t('Мой профиль')}</span>
          </button>
        </nav>
        <div className="sidebar-spacer" />
        <Link
          href="/support"
          className="campus-assistant-link"
          aria-current={activeNav === 'support' ? 'page' : undefined}
          onClick={() => setMenu(false)}
        >
          <AinaMark size={32} />
          <span>
            <strong>{t('Айна')}</strong>
            <small>{t('ИИ-помощник')}</small>
          </span>
          <Icon name="chevron" className="sm" />
        </Link>
        <small className="campus-team-credit" lang="en">
          Developed by the DB-DT team for Astana International University
        </small>
        <nav aria-label={t('Документы и контакты')} className={legalStyles.sidebarLink}>
            <LegalLink page="privacy">{t('Правовая информация')}</LegalLink>
            <LegalLink page="contacts">{t('Контакты')}</LegalLink>
          </nav>
      </aside>
      <div
        className={`main-shell hub-main ${pageHasDate ? 'campus-landing' : ''}`}
        inert={menu || undefined}
      >
        <header className="topbar">
          <div className="hub-topbar-title">
            <button
              ref={mobileMenuButton}
              type="button"
              className="icon-btn mobile-menu"
              aria-label={t('Открыть меню')}
              aria-controls="main-navigation"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Icon name="menu" />
            </button>
            {!pageHasDate && (
              <time dateTime={dateKey(new Date(now))} className="campus-top-date">
                <Icon name="calendar" className="sm" />
                {formatDate(dateKey(new Date(now)), locale)}
              </time>
            )}
          </div>
          <div className="top-actions">
            <PreferenceControls />
            <button
              type="button"
              className="icon-btn refresh-button"
              aria-label={refreshLabel}
              title={refreshLabel}
              disabled={busy || switchingRole}
              onClick={() => void refreshData()}
            >
              <Icon name="refresh" />
            </button>
            <button
              ref={accountButton}
              type="button"
              className="campus-account-button"
              aria-haspopup="dialog"
              aria-expanded={accountOpen}
              aria-label={t('Открыть меню аккаунта: {name}', { name: user.name })}
              title={`${user.name} · ${t(roles[user.role])}`}
              onClick={(event) => openAccount(event.currentTarget)}
            >
              <ProfileAvatar user={user} size={44} />
            </button>
          </div>
        </header>
        <main
          id="main"
          className={`content ${isInstructorRole(user.role) ? 'teacher-content' : ''}`}
          tabIndex={-1}
        >
          {error && (
            <div className="publication-error" role="alert">
              {t(error)}
            </div>
          )}
          <Suspense fallback={<p role="status">{t('Загрузка раздела…')}</p>}>
            {allowed ? (
              <Fragment key={user.id}>{children}</Fragment>
            ) : (
              <EmptyState
                title={t('Раздел недоступен')}
                description={t('Этот раздел доступен другой роли. Выберите страницу в меню.')}
              />
            )}
          </Suspense>
          {page === 'profile' && profileActions(true)}
        </main>
      </div>
      {accountOpen && (
        <Modal
          title={t('Мой профиль')}
          className="account-dialog profile-sheet"
          closeDisabled={loggingOut || switchingRole}
          returnFocusRef={accountReturnFocus}
          onClose={() => setAccountOpen(false)}
        >
          <ProfileForm key={`${user.id}-${user.version}`} user={user} />
          <section className="sheet-preferences">
            <h3>{t('Настройки интерфейса')}</h3>
            <PreferenceControls />
          </section>
          <RoleControl disabled={busy} onSelected={() => setAccountOpen(false)} />
          {profileActions(false)}
        </Modal>
      )}
    </>
  );
}

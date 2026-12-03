'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
import {
  formatDate,
  dateKey,
  homeSection,
  initials,
  roles,
  teachingMenu,
} from '@/lib/studyhub/client-utils';
import type { Role } from '@/lib/studyhub/api-contract';
import { isInstructorRole } from '@/lib/studyhub/roles.mjs';
import { useStudyHub } from './context';
import { AuthPage } from './auth-page';
import { RoleControl } from './role-control';
import { Brand, EmptyState, Icon, Modal } from './shared';
import { useI18n } from './preferences';
import { PreferenceControls } from './preference-controls';
import { campusLabels } from '@/lib/studyhub/campus-labels';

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
  subjects: 'Предметы',
  tasks: 'Задания',
  profile: 'Профиль',
  academic: 'Учебные настройки',
};
const menus: Record<Role, [string, string][]> = {
  dean: teachingMenu,
  admin: [
    ['overview', 'grid'],
    ['schedule', 'calendar'],
    ['rooms', 'building'],
    ['people', 'users'],
    ['academic', 'book'],
  ],
  teacher: teachingMenu,
  student: [
    ['today', 'home'],
    ['schedule', 'calendar'],
    ['subjects', 'book'],
    ['tasks', 'tasks'],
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
  const {
    user,
    data,
    ready,
    error,
    now,
    request,
    reloadSession,
    refresh,
    notify,
    switchingRole,
    accountEmail,
  } = useStudyHub();
  const router = useRouter();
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
  const page = section || homeSection(user?.role);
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

  function openAccount() {
    accountReturnFocus.current = window.matchMedia(mobileNavigation).matches
      ? mobileMenuButton.current
      : accountButton.current;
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
  if (!ready || ['login', 'register'].includes(section)) {
    return (
      <main id="main" className="boot-state" role="status">
        {t('Открываем StudyHUB…')}
      </main>
    );
  }

  const nav = menus[user.role];
  const allowed = nav.some(([item]) => item === page) || page === 'profile';
  const waiting = data.submissions.filter((submission) => submission.status === 'submitted').length;
  const pageTitle =
    page === 'academic' ? campusLabels[locale].academic : t(titles[page] || 'StudyHUB');
  const workspaceDescription = isInstructorRole(user.role)
    ? t('Журнал и проверка работ')
    : user.role === 'admin'
      ? t('Управление платформой')
      : data.groups.find((group) => group.id === user.groupId)?.name || t('Личный кабинет');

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
        <div className="workspace">
          <strong>{t('Учебное пространство')}</strong>
          <small>{workspaceDescription}</small>
        </div>
        <nav className="nav-list" aria-labelledby="hub-nav-title">
          <p className="nav-label" id="hub-nav-title">
            {t(user.role === 'admin' ? 'Администрирование' : 'Личный кабинет')}
          </p>
          {nav.map(([item, icon]) => (
            <Link
              key={item}
              href={'/' + item}
              className={`nav-item ${page === item ? 'active' : ''}`}
              aria-current={page === item ? 'page' : undefined}
              onClick={() => setMenu(false)}
            >
              <span className="nav-icon">
                <Icon name={icon} />
              </span>
              <span className="nav-title">
                {item === 'academic' ? campusLabels[locale].academic : t(titles[item])}
              </span>
              {item === 'review' && waiting > 0 && <span className="nav-count">{waiting}</span>}
            </Link>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <button
          ref={accountButton}
          type="button"
          className="profile-btn"
          aria-haspopup="dialog"
          aria-expanded={accountOpen}
          aria-label={t('Открыть меню аккаунта: {name}', { name: user.name })}
          onClick={openAccount}
        >
          <span className="avatar teacher">{initials(user.name)}</span>
          <span className="grow">
            <strong>{user.name}</strong>
            <small>{t(roles[user.role])}</small>
          </span>
          <Icon name="chevron" className="sm" />
        </button>
      </aside>
      <div className="main-shell hub-main" inert={menu || undefined}>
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
            <div className="breadcrumb">
              <strong>{pageTitle}</strong>
            </div>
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
          <footer className="page-footer">
            <span>
              <Icon name="book" className="sm" /> StudyHUB
            </span>
            <span>{formatDate(dateKey(new Date(now)), locale)}</span>
          </footer>
        </main>
      </div>
      {accountOpen && (
        <Modal
          title={t('Аккаунт')}
          className="account-dialog"
          closeDisabled={loggingOut || switchingRole}
          returnFocusRef={accountReturnFocus}
          onClose={() => setAccountOpen(false)}
        >
          <div className="account-summary">
            <span className="avatar teacher account-avatar">{initials(user.name)}</span>
            <div>
              <h3>{user.name}</h3>
              <p className="account-role">{t(roles[user.role])}</p>
              <p className="account-email">{accountEmail ?? user.email}</p>
            </div>
          </div>
          <Link
            className="button full account-profile-link"
            href="/profile"
            aria-disabled={busy || switchingRole}
            onClick={(event) => {
              if (busy || switchingRole) event.preventDefault();
              else setAccountOpen(false);
            }}
          >
            <Icon name="users" className="sm" />
            {t('Открыть профиль')}
          </Link>
          <RoleControl disabled={busy} onSelected={() => setAccountOpen(false)} />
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
          </div>
        </Modal>
      )}
    </>
  );
}

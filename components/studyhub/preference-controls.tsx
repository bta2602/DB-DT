'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from './preferences';
import { Icon } from './shared';
import type { Locale } from '@/lib/studyhub/i18n';

const languageNames: Record<Locale, string> = { ru: 'Русский', kk: 'Қазақша', en: 'English' };

export function navigateSidebar(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      'nav a[href], nav button:not(:disabled), a[href]',
    ),
  ).filter((item) => item.getClientRects().length);
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  event.preventDefault();
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next]?.focus();
}

export function SkipLink() {
  const { t } = useI18n();
  return (
    <a
      className="skip"
      href="#main"
      onClick={(event) => {
        const main = document.getElementById('main');
        if (!main) return;
        event.preventDefault();
        const target = main.querySelector<HTMLElement>('[data-skip-target]') || main;
        target.focus();
        target.scrollIntoView({ block: 'start' });
      }}
    >
      {t('Перейти к содержимому')}
    </a>
  );
}

export function PreferenceControls() {
  const { t, locale, setLocale, theme, setTheme } = useI18n();
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    picker.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    function dismiss(event: PointerEvent) {
      if (!picker.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  const themeLabel = t(theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
  return (
    <div className="preference-controls" role="group" aria-label={t('Настройки интерфейса')}>
      <div
        className="language-picker"
        ref={picker}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            trigger.current?.focus();
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          if (!open) {
            setOpen(true);
            return;
          }
          const options = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
          );
          const index = options.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? options.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
          options[next]?.focus();
        }}
      >
        <button
          ref={trigger}
          type="button"
          className="language-trigger"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t('Язык интерфейса') + ' · ' + languageNames[locale]}
          onClick={() => setOpen(!open)}
        >
          <span className="language-full" lang={locale}>{languageNames[locale]}</span>
          <span className="language-short" aria-hidden="true">{locale.toUpperCase()}</span>
          <Icon name="down" className="sm" />
        </button>
        {open && (
          <div className="language-options" role="menu" aria-label={t('Язык интерфейса')}>
            {(Object.keys(languageNames) as Locale[]).map((option) => (
              <button
                key={option}
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={option === locale}
                lang={option}
                onClick={() => {
                  setLocale(option);
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                {languageNames[option]}
                {option === locale && <Icon name="check" className="sm" />}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        className="theme-toggle"
        aria-label={themeLabel}
        title={themeLabel}
        onClick={() => setTheme(nextTheme)}
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </div>
  );
}

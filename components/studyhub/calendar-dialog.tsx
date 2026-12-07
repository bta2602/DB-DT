'use client';

import { useState, useEffect, useRef, type RefObject, type KeyboardEvent } from 'react';
import { formatFullDate, formatWeekday } from '@/lib/studyhub/client-utils';
import { useI18n } from './preferences';
import { Modal } from './shared';
import { Select } from './select';
import styles from './birth-date-field.module.css';

const toDate = (iso: string) => new Date(iso + 'T12:00:00Z');
function isoDay(date: Date) {
  if (date.getUTCFullYear() > 9999) return '9999-12-31';
  if (date.getUTCFullYear() < 1) return '0001-01-01';
  return date.toISOString().slice(0, 10);
}
const deltaDay = (iso: string, days: number) => {
  const value = toDate(iso);
  value.setUTCDate(value.getUTCDate() + days);
  return isoDay(value);
};
function changeMonth(iso: string, delta: number) {
  const value = toDate(iso);
  const d = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + delta + 1, 0);
  value.setUTCDate(Math.min(d, value.getUTCDate()));
  return isoDay(value);
}

export function CalendarDialog({
  value,
  today,
  min = '0001-01-01',
  max = '9999-12-31',
  yearOptions,
  yearLabel,
  title,
  trigger,
  onChoose,
  onClose,
}: {
  value: string;
  today: string;
  min?: string;
  max?: string;
  yearOptions: number[];
  yearLabel: string;
  title: string;
  trigger: RefObject<HTMLButtonElement | null>;
  onChoose: (iso: string) => void;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const [active, setActive] = useState(value || today);
  const dayButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef(true);
  useEffect(() => {
    if (pendingFocus.current) {
      dayButton.current?.focus();
      pendingFocus.current = false;
    }
  }, [active]);
  function move(next: string, focus = false) {
    pendingFocus.current = focus;
    setActive(next < min ? min : next > max ? max : next);
  }
  function onDayKey(event: KeyboardEvent<HTMLButtonElement>) {
    const day = (toDate(active).getUTCDay() + 6) % 7;
    let next: string;
    switch (event.key) {
      case 'ArrowLeft':
        next = deltaDay(active, -1);
        break;
      case 'ArrowRight':
        next = deltaDay(active, 1);
        break;
      case 'ArrowUp':
        next = deltaDay(active, -7);
        break;
      case 'ArrowDown':
        next = deltaDay(active, 7);
        break;
      case 'Home':
        next = deltaDay(active, -day);
        break;
      case 'End':
        next = deltaDay(active, 6 - day);
        break;
      case 'PageUp':
        next = changeMonth(active, event.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        next = changeMonth(active, event.shiftKey ? 12 : 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    move(next, true);
  }
  const year = Number(active.slice(0, 4)),
    month = Number(active.slice(5, 7)),
    maxYear = Number(max.slice(0, 4));
  const monthStart = active.slice(0, 7) + '-01';
  const leading = (toDate(monthStart).getUTCDay() + 6) % 7;
  const lastDay = toDate(monthStart);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  const days = lastDay.getUTCDate();
  const years = yearOptions.includes(year)
    ? yearOptions
    : [...yearOptions, year].sort((a, b) => b - a);
  const monthNames = Array.from({ length: 12 }, (_, m) =>
    new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2000, m, 1)),
    ),
  );
  return (
    <Modal title={title} onClose={onClose} className={styles.calendar} returnFocusRef={trigger}>
      <div className={styles.bar}>
        <button
          aria-label={t('Предыдущий месяц')}
          type="button"
          className={styles.step}
          disabled={active.slice(0, 7) <= min.slice(0, 7)}
          onClick={() => move(changeMonth(active, -1))}
        >
          ‹
        </button>
        <Select
          aria-label={t('Месяц')}
          value={month}
          onChange={(e) => move(changeMonth(active, Number(e.target.value) - month))}
        >
          {monthNames.map((name, i) => (
            <option
              key={i}
              value={i + 1}
              disabled={year === maxYear && i >= Number(max.slice(5, 7))}
            >
              {name}
            </option>
          ))}
        </Select>
        <Select
          aria-label={yearLabel}
          value={year}
          onChange={(e) => move(changeMonth(active, (Number(e.target.value) - year) * 12))}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </Select>
        <button
          aria-label={t('Следующий месяц')}
          type="button"
          className={styles.step}
          disabled={active.slice(0, 7) >= max.slice(0, 7)}
          onClick={() => move(changeMonth(active, 1))}
        >
          ›
        </button>
      </div>
      <table className={styles.grid} role="grid" aria-label={monthNames[month - 1] + ' ' + year}>
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, i) => (
              <th key={i} scope="col">
                {formatWeekday(deltaDay('2026-01-05', i), locale, 'short')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.ceil((leading + days) / 7) }, (_, w) => (
            <tr key={w}>
              {Array.from({ length: 7 }, (_, d) => {
                const n = w * 7 + d - leading + 1;
                if (n < 1 || n > days) return <td key={d} />;
                const iso = active.slice(0, 7) + '-' + String(n).padStart(2, '0');
                return (
                  <td key={d} aria-selected={iso === value}>
                    <button
                      ref={iso === active ? dayButton : undefined}
                      tabIndex={iso === active ? 0 : -1}
                      type="button"
                      aria-label={formatFullDate(iso, locale, 'long')}
                      aria-current={iso === today ? 'date' : undefined}
                      data-selected={iso === value || undefined}
                      disabled={iso < min || iso > max}
                      onKeyDown={onDayKey}
                      onClick={() => onChoose(iso)}
                    >
                      {n}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

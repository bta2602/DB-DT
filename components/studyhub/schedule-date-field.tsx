'use client';

import { useId, useState, useRef } from 'react';
import { parseDayFirstDate, isCalendarDate } from '@/lib/studyhub/calendar-date.mjs';
import { useI18n } from './preferences';
import { Icon } from './shared';
import { CalendarDialog } from './calendar-dialog';
import styles from './birth-date-field.module.css';

const earliest = '1000-01-01';
const validScheduleDay = (value: string) => isCalendarDate(value) && value >= earliest;

const labels = {
  ru: {
    format: 'ДД.ММ.ГГГГ',
    pick: 'Выбрать дату',
    year: 'Год',
    invalid: 'Введите дату в формате ДД.ММ.ГГГГ.',
  },
  kk: {
    format: 'КК.АА.ЖЖЖЖ',
    pick: 'Күнді таңдау',
    year: 'Жыл',
    invalid: 'Күнді КК.АА.ЖЖЖЖ пішімінде енгізіңіз.',
  },
  en: {
    format: 'DD/MM/YYYY',
    pick: 'Choose date',
    year: 'Year',
    invalid: 'Enter a date in DD/MM/YYYY format.',
  },
};

export function ScheduleDateField({
  date,
  today,
  onChange,
}: {
  date: string;
  today: string;
  onChange: (iso: string) => void;
}) {
  const { locale, t } = useI18n();
  const copy = labels[locale];
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [entry, setEntry] = useState<{ base: string; text: string } | null>(null);
  const [showError, setShowError] = useState(false);
  const key = locale + date;
  const typed = entry?.base === key;
  const text = typed
    ? entry.text
    : date
        .split('-')
        .reverse()
        .join(locale === 'en' ? '/' : '.');
  const valid = validScheduleDay(parseDayFirstDate(text));
  const invalid = typed && showError && !valid;
  const year = Number(date.slice(0, 4));
  const years = Array.from({ length: 21 }, (_, i) => year + 10 - i).filter(
    (y) => y >= 1000 && y < 10000,
  );
  function choose(iso: string) {
    setEntry(null);
    setShowError(false);
    setOpen(false);
    onChange(iso);
  }
  return (
    <div className="field">
      <label htmlFor={id}>{t('Дата')}</label>
      <div className={styles.control}>
        <input
          id={id}
          type="text"
          dir="ltr"
          maxLength={10}
          value={text}
          placeholder={copy.format}
          aria-invalid={invalid}
          aria-describedby={invalid ? id + '-error' : undefined}
          onChange={(event) => {
            const text = event.currentTarget.value;
            const iso = parseDayFirstDate(text);
            setShowError(false);
            if (validScheduleDay(iso)) choose(iso);
            else setEntry({ base: key, text });
          }}
          onBlur={() => setShowError(true)}
          onKeyDown={(event) => {
            if (event.altKey && event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
            } else if (event.key === 'Enter') {
              setShowError(true);
            } else if (event.key === 'Escape') {
              setEntry(null);
              setShowError(false);
            }
          }}
        />
        <button
          ref={trigger}
          type="button"
          className={styles.trigger}
          aria-label={copy.pick}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon name="calendar" />
        </button>
      </div>
      {invalid && (
        <small className="error-text" id={id + '-error'} role="alert">
          {copy.invalid}
        </small>
      )}
      {open && (
        <CalendarDialog
          value={date}
          today={today}
          min={earliest}
          yearOptions={years}
          title={copy.pick}
          yearLabel={copy.year}
          trigger={trigger}
          onChoose={choose}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

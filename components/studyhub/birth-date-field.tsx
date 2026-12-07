'use client';

import { useEffect, useRef, useState } from 'react';
import { birthDateValue, validBirthDate } from '@/lib/studyhub/registration.mjs';
import { useI18n } from './preferences';
import { Icon } from './shared';
import { CalendarDialog } from './calendar-dialog';
import styles from './birth-date-field.module.css';

export function BirthDateField({
  max,
  error,
  disabled,
}: {
  max: string;
  error?: string;
  disabled: boolean;
}) {
  const { locale, t } = useI18n();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const value = birthDateValue(text);
  const bad = Boolean(text && !validBirthDate(value, max));
  const errorText = t('Укажите действительную дату рождения не позднее сегодняшней.');
  useEffect(() => {
    input.current?.setCustomValidity(bad ? errorText : '');
  }, [bad, errorText]);
  function choose(iso: string) {
    setText(
      iso
        .split('-')
        .reverse()
        .join(locale === 'en' ? '/' : '.'),
    );
    setInvalid(false);
    setOpen(false);
  }
  const maxYear = Number(max.slice(0, 4));
  const years = Array.from({ length: Math.min(125, maxYear) }, (_, i) => maxYear - i);
  const label = t('Дата рождения');
  const message = invalid && bad ? errorText : error ? t(error) : '';
  const placeholder =
    locale === 'en' ? 'DD/MM/YYYY' : locale === 'kk' ? 'КК.АА.ЖЖЖЖ' : 'ДД.ММ.ГГГГ';
  return (
    <div className="field auth-field">
      <label htmlFor="auth-birthDate">{label}</label>
      <div className={styles.control}>
        <input
          ref={input}
          id="auth-birthDate"
          name="birthDate"
          type="text"
          autoComplete="bday"
          required
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          maxLength={10}
          dir="ltr"
          aria-invalid={Boolean(message)}
          aria-describedby={message ? 'auth-birthDate-error' : undefined}
          onBlur={() => setInvalid(Boolean(text))}
          onInvalid={() => setInvalid(true)}
          onChange={(event) => {
            const entry = event.currentTarget.value;
            event.currentTarget.setCustomValidity(
              entry && !validBirthDate(birthDateValue(entry), max) ? errorText : '',
            );
            setText(entry);
            setInvalid(false);
          }}
          onKeyDown={(event) => {
            if (event.altKey && event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
            }
          }}
        />
        <button
          ref={trigger}
          className={styles.trigger}
          type="button"
          aria-label={t('Выбрать дату рождения')}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <Icon name="calendar" />
        </button>
      </div>
      {message && (
        <span className="auth-field-error" id="auth-birthDate-error" role="alert">
          {message}
        </span>
      )}
      {open && (
        <CalendarDialog
          value={validBirthDate(value, max) ? value : ''}
          today={max}
          max={max}
          yearOptions={years}
          yearLabel={t('Год рождения')}
          title={label}
          trigger={trigger}
          onChoose={choose}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

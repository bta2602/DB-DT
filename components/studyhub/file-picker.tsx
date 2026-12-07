'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { useI18n } from './preferences';
import styles from './file-picker.module.css';

const copy = {
  ru: { choose: 'Выбрать файл', empty: 'Файл не выбран' },
  kk: { choose: 'Файл таңдау', empty: 'Файл таңдалмады' },
  en: { choose: 'Choose file', empty: 'No file selected' },
};

export function FilePicker(
  props: Pick<
    InputHTMLAttributes<HTMLInputElement>,
    'name' | 'required' | 'disabled' | 'accept' | 'aria-describedby'
  >,
) {
  const { locale, t } = useI18n();
  const labels = copy[locale];
  const [name, setName] = useState('');
  return (
    <span className={styles.picker}>
      <input
        {...props}
        type="file"
        onChange={(event) => {
          event.currentTarget.setCustomValidity('');
          setName(event.currentTarget.files?.[0]?.name ?? '');
        }}
        onInvalid={(event) => {
          if (event.currentTarget.validity.valueMissing) {
            event.currentTarget.setCustomValidity(t('Выберите файл работы.'));
          }
        }}
      />
      <span aria-hidden="true" className={styles.action}>
        {labels.choose}
      </span>
      <span aria-hidden="true" className={styles.name}>
        {name || labels.empty}
      </span>
    </span>
  );
}

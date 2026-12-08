'use client';

import { useId, useState, type ReactNode } from 'react';
import { useI18n } from './preferences';
import styles from './compact-filters.module.css';

export function CompactFilters({ children }: { summary?: string; children: ReactNode }) {
  const { locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return (
    <>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded(!expanded)}
      >
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
          <path d="M3 1.5 10 6 3 10.5Z" fill="currentColor" />
        </svg>
        <span>{{ ru: 'Фильтры', kk: 'Сүзгілер', en: 'Filters' }[locale]}</span>
      </button>
      <div id={panelId} className={styles.content}>
        {children}
      </div>
    </>
  );
}

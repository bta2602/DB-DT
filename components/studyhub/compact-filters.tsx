'use client';

import { useId, useState, type ReactNode } from 'react';
import { useI18n } from './preferences';
import { Icon } from './shared';
import styles from './compact-filters.module.css';

export function CompactFilters({ summary, children }: { summary?: string; children: ReactNode }) {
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
        <Icon name="settings" className="sm" />
        <span className={styles.label}>
          <strong>{{ ru: 'Фильтры', kk: 'Сүзгілер', en: 'Filters' }[locale]}</strong>
          {summary && <small>{summary}</small>}
        </span>
        <Icon name="down" className="sm" />
      </button>
      <div id={panelId} className={styles.content}>
        {children}
      </div>
    </>
  );
}

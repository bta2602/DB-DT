import { Select } from './select';
import type { ReactNode } from 'react';
import { Icon } from './shared';
import styles from './statistics.module.css';

export function ReportSelect({
  label,
  icon,
  value,
  onChange,
  children,
}: {
  label: string;
  icon: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.caption}>{label}</span>
      <span className={styles.control}>
        <Icon name={icon} className={styles.leading} />
        <Select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
          {children}
        </Select>
      </span>
    </label>
  );
}

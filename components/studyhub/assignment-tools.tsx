'use client';

import { Select } from './select';
import type { Assignment } from '@/lib/studyhub/api-contract';
import { sortRows } from '@/lib/studyhub/table-sort';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Field, Icon } from './shared';

const orders = {
  'due-asc': 'Сначала ранние сроки',
  'due-desc': 'Сначала поздние сроки',
  'title-asc': 'По названию от А до Я',
  'title-desc': 'По названию от Я до А',
} as const;

export type AssignmentOrder = keyof typeof orders;

export function orderedAssignments(rows: Assignment[], order: AssignmentOrder, locale: string) {
  const byDeadline = order.startsWith('due');
  return sortRows(
    rows,
    { key: byDeadline ? 'due' : 'title', direction: order.endsWith('desc') ? 'desc' : 'asc' },
    (row) => (byDeadline ? Date.parse(row.dueAt) : row.title),
    locale,
  );
}

export function AssignmentSortSelect({
  value,
  onChange,
}: {
  value: AssignmentOrder;
  onChange: (value: AssignmentOrder) => void;
}) {
  const { t } = useI18n();
  return (
    <Field label={t('Сортировка')}>
      <Select value={value} onChange={(event) => onChange(event.target.value as AssignmentOrder)}>
        {(Object.keys(orders) as AssignmentOrder[]).map((key) => (
          <option key={key} value={key}>
            {t(orders[key])}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function AssignmentAttachment({ assignment }: { assignment: Assignment }) {
  const { t } = useI18n();
  const { downloadFile, notify } = useStudyHub();
  const file = assignment.attachment;
  if (!file) return null;
  return (
    <section className="drawer-section">
      <h3>{t('Файл преподавателя')}</h3>
      <button
        type="button"
        className="button"
        onClick={() =>
          void downloadFile(file.id, file.name).catch((error: Error) => notify(t(error.message)))
        }
      >
        <Icon name="download" className="sm" />
        {file.name}
      </button>
    </section>
  );
}

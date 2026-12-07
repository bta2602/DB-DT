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

const previewTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/plain']);

export function FileActions({
  file,
  label = file.name,
}: {
  file: { id: string; name: string; mimeType?: string };
  label?: string;
}) {
  const { t } = useI18n();
  const { downloadFile, notify } = useStudyHub();
  return (
    <div className="learning-file-actions">
      <span>{label}</span>
      <button
        type="button"
        className="button small"
        aria-label={t('Скачать файл') + ' · ' + file.name}
        onClick={() =>
          void downloadFile(file.id, file.name).catch((error: Error) => notify(t(error.message)))
        }
      >
        <Icon name="download" className="sm" /> {t('Скачать файл')}
      </button>
      {file.mimeType && previewTypes.has(file.mimeType) && (
        <a
          className="button small"
          href={'/api/files/' + encodeURIComponent(file.id)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('Предпросмотр') + ' · ' + file.name}
        >
          <Icon name="eye" className="sm" /> {t('Предпросмотр')}
        </a>
      )}
    </div>
  );
}

export function AssignmentAttachment({ assignment }: { assignment: Assignment }) {
  const { t } = useI18n();
  const file = assignment.attachment;
  if (!file) return null;
  return (
    <section className="drawer-section">
      <h3>{t('Файл преподавателя')}</h3>
      <FileActions file={file} />
    </section>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { formatFullDate, formatTime } from '@/lib/studyhub/client-utils';
import type {
  IssuedRecord,
  RecordHistoryItem,
  RecordHistoryPage,
} from '@/lib/studyhub/issued-records';
import { recordTypes } from '@/lib/studyhub/student-record';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { CompactFilters } from './compact-filters';
import { ReportSelect } from './report-select';
import { Icon } from './shared';
import styles from './record-history.module.css';
import reportStyles from './statistics.module.css';

const historyPath = '/api/documents/history';
const languageNames = { ru: 'Русский', kk: 'Қазақша', en: 'English' };
const emptyFilters = { type: '', language: '', from: '', to: '' };

function HistoryRow({ item }: { item: RecordHistoryItem }) {
  const { t, locale } = useI18n();
  const { request } = useStudyHub();
  const [downloadState, setDownloadState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const title = t(recordTypes[item.type]);
  const date = item.issuedAt
    ? formatFullDate(item.issuedAt, locale) + ' · ' + formatTime(item.issuedAt)
    : item.date;
  const token = encodeURIComponent(item.token);

  async function download() {
    if (downloadState === 'loading') return;
    setDownloadState('loading');
    try {
      const [issued, { downloadStudentRecord }] = await Promise.all([
        request<IssuedRecord>(historyPath + '/' + token),
        import('@/lib/studyhub/download-student-record'),
      ]);
      await downloadStudentRecord(
        issued.record,
        issued.type,
        issued.language,
        issued.verificationUrl,
      );
      setDownloadState('idle');
    } catch {
      setDownloadState('failed');
    }
  }

  return (
    <li className={styles.row}>
      <div className={styles.description}>
        <strong className={styles.title}>{title}</strong>
        <div className={styles.metadata}>
          {item.issuedAt ? (
            <time dateTime={item.issuedAt}>{date}</time>
          ) : (
            <span lang={item.language}>{date}</span>
          )}
          <span lang={item.language}>{languageNames[item.language]}</span>
          {item.term && <span lang={item.language}>{item.term}</span>}
        </div>
      </div>
      <a
        className="button small"
        href={'/records/' + token}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('Предпросмотр') + ' · ' + title}
      >
        <Icon name="eye" className="sm" /> {t('Предпросмотр')}
      </a>
      <button
        className="button small"
        type="button"
        onClick={download}
        disabled={downloadState === 'loading'}
        aria-label={[t('Скачать PDF'), title, languageNames[item.language], date].join(' · ')}
      >
        <Icon name="download" className="sm" />
        {t(downloadState === 'loading' ? 'Подготовка PDF…' : 'Скачать PDF')}
      </button>
      {downloadState === 'failed' && (
        <p className={styles.error} role="alert">
          {t('Не удалось скачать PDF. Попробуйте ещё раз.')}
        </p>
      )}
    </li>
  );
}

function HistoryResults({ filters }: { filters: string }) {
  const { t } = useI18n();
  const { request } = useStudyHub();
  const [page, setPage] = useState<RecordHistoryPage>({ items: [], nextCursor: null });
  const [query, setQuery] = useState<{ cursor: string | null }>({ cursor: null });
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(filters);
    if (query.cursor) params.set('cursor', query.cursor);
    request<RecordHistoryPage>(params.size ? historyPath + '?' + params : historyPath).then(
      (result) => {
        if (!active) return;
        setPage((previous) =>
          query.cursor
            ? { items: previous.items.concat(result.items), nextCursor: result.nextCursor }
            : result,
        );
        setStatus('ready');
      },
      () => {
        if (active) setStatus('failed');
      },
    );
    return () => {
      active = false;
    };
  }, [filters, query, request]);

  function load(cursor: string | null) {
    setStatus('loading');
    setQuery({ cursor });
  }

  return (
    <>
      {page.items.length > 0 && (
        <ul className={styles.list}>
          {page.items.map((item) => (
            <HistoryRow key={item.token} item={item} />
          ))}
        </ul>
      )}
      {status === 'ready' && !page.items.length && (
        <p className={styles.status} role="status">
          {t(filters ? 'По выбранным фильтрам справок нет.' : 'Выданных справок пока нет.')}
        </p>
      )}
      {status === 'loading' && (
        <p className={styles.status} role="status">
          {t('Загрузка…')}
        </p>
      )}
      {status === 'failed' && (
        <div className={styles.retry}>
          <p className={styles.error} role="alert">
            {t('Не удалось загрузить историю справок.')}
          </p>
          <button type="button" className="button small" onClick={() => load(query.cursor)}>
            {t('Повторить')}
          </button>
        </div>
      )}
      {status === 'ready' && page.nextCursor && (
        <button type="button" className="button small" onClick={() => load(page.nextCursor)}>
          {t('Показать ещё справки')}
        </button>
      )}
    </>
  );
}

function HistoryList({ revision }: { revision: number }) {
  const { t } = useI18n();
  const [filters, setFilters] = useState(emptyFilters);
  const params = new URLSearchParams(
    Object.entries(filters).filter(([, value]) => value),
  ).toString();
  const invalidRange = Boolean(filters.from && filters.to && filters.from > filters.to);

  function change(key: keyof typeof filters, value: string) {
    setFilters((previous) => ({ ...previous, [key]: value }));
  }

  return (
    <section className={`card card-pad ${styles.panel}`} aria-labelledby="record-history-title">
      <div className={styles.heading}>
        <h2 id="record-history-title">{t('История выданных справок')}</h2>
        <button
          type="button"
          className="button small"
          disabled={!params}
          onClick={() => setFilters(emptyFilters)}
        >
          {t('Сбросить фильтры')}
        </button>
      </div>
      <div className={`${reportStyles.controls} ${styles.filters}`}>
        <CompactFilters>
          <ReportSelect
            label={t('Вид документа')}
            icon="file"
            value={filters.type}
            onChange={(value) => change('type', value)}
          >
            <option value="">{t('Все виды')}</option>
            {Object.entries(recordTypes).map(([key, label]) => (
              <option key={key} value={key}>
                {t(label)}
              </option>
            ))}
          </ReportSelect>
          <ReportSelect
            label={t('Язык документа')}
            icon="language"
            value={filters.language}
            onChange={(value) => change('language', value)}
          >
            <option value="">{t('Все языки')}</option>
            {Object.entries(languageNames).map(([key, label]) => (
              <option key={key} value={key} lang={key}>
                {label}
              </option>
            ))}
          </ReportSelect>
          {(['from', 'to'] as const).map((key) => (
            <label key={key} className={reportStyles.field}>
              <span className={reportStyles.caption}>
                {t(key === 'from' ? 'Дата выдачи с' : 'Дата выдачи по')}
              </span>
              <span className={`${reportStyles.control} ${styles.date}`}>
                <input
                  type="date"
                  value={filters[key]}
                  min={key === 'to' && filters.from ? filters.from : undefined}
                  max={key === 'from' && filters.to ? filters.to : '9999-12-31'}
                  onChange={(event) => change(key, event.target.value)}
                  aria-invalid={invalidRange || undefined}
                  aria-describedby={invalidRange ? 'history-date-error' : undefined}
                />
              </span>
            </label>
          ))}
        </CompactFilters>
      </div>
      {invalidRange ? (
        <p className={styles.error} id="history-date-error" role="alert">
          {t('Конечная дата должна быть не раньше начальной.')}
        </p>
      ) : (
        <HistoryResults key={revision + ':' + params} filters={params} />
      )}
    </section>
  );
}

export function RecordHistory({ revision }: { revision: number }) {
  const { user } = useStudyHub();
  return user?.role === 'student' ? <HistoryList key={user.id} revision={revision} /> : null;
}

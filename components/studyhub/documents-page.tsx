'use client';

import { useState } from 'react';
import { type Locale } from '@/lib/studyhub/i18n';
import type { Group, User } from '@/lib/studyhub/api-contract';
import {
  hasTerm,
  recordTypes,
  studentRecord,
  termName,
  type RecordType,
} from '@/lib/studyhub/student-record';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { ReportSelect } from './report-select';
import { RecordPaper } from './record-paper';
import { RecordHistory } from './record-history';
import type { IssuedRecord } from '@/lib/studyhub/issued-records';
import { Icon, PageHeading } from './shared';
import styles from './statistics.module.css';

const languages = { ru: 'Русский', kk: 'Қазақша', en: 'English' } as const;
const guide = 'https://old.aiu.kz/files/student-guide.pdf';

export function DocumentsPage() {
  const { data, user } = useStudyHub();
  const { t, locale } = useI18n();
  const [section, setSection] = useState<'new' | 'history'>('new');
  const [revision, setRevision] = useState(0);
  if (!user || user.role !== 'student') return null;
  const group = data.groups.find((g) => g.id === user.groupId);
  return (
    <div className="campus-reports documents-workspace">
      <PageHeading title={t('Справки')} />
      {group && (
        <div role="group" aria-label={t('Справки')} className="tabs document-sections">
          <button
            type="button"
            className={section === 'new' ? 'active' : ''}
            aria-pressed={section === 'new'}
            onClick={() => setSection('new')}
          >
            {t('Новая справка')}
          </button>
          <button
            type="button"
            className={section === 'history' ? 'active' : ''}
            aria-pressed={section === 'history'}
            onClick={() => setSection('history')}
          >
            {t('История выдачи')}
          </button>
        </div>
      )}
      {group && (
        <NewRecord
          key={user.id}
          user={user}
          group={group}
          locale={locale}
          visible={section === 'new'}
          onIssue={() => setRevision((n) => n + 1)}
        />
      )}
      {(!group || section === 'history') && (
        <>
          {!group && (
            <p className="muted">{t('Новые справки будут доступны после назначения группы.')}</p>
          )}
          <RecordHistory key={user.id} revision={revision} />
        </>
      )}
    </div>
  );
}

function NewRecord({
  user,
  group,
  locale,
  visible,
  onIssue,
}: {
  user: User;
  group: Group;
  locale: Locale;
  visible: boolean;
  onIssue: () => void;
}) {
  const { data, now, request } = useStudyHub();
  const { t } = useI18n();
  const [type, setType] = useState<RecordType>('enrollment');
  const [term, setTerm] = useState('');
  const [chosenLanguage, setLanguage] = useState<Locale | null>(null);
  const [busy, setBusy] = useState<'issue' | 'pdf' | null>(null);
  const [failure, setFailure] = useState('');
  const [issued, setIssued] = useState<{ key: string; document: IssuedRecord } | null>(null);
  const language = chosenLanguage ?? locale;
  const { record, periods, active } = studentRecord(data, user, group, now, type, term, language);
  const selection = JSON.stringify([user.id, type, language, active, record]);
  const preview = issued?.key === selection ? issued.document : null;
  const source =
    type === 'dormitory'
      ? {
          href: 'https://old.aiu.kz/ru/social-edu/dormitory',
          label: 'Документы для заселения в AIU-Dorms',
        }
      : type === 'mobility' || type === 'exams'
        ? {
            href: 'https://aiu.kz/students/documents/academic-policy?lang=' + locale,
            label: 'Академическая политика AIU',
          }
        : ['placement', 'curriculum', 'scholarship'].includes(type)
          ? { href: guide, label: 'Путеводитель студента AIU' }
          : null;

  async function issue() {
    if (busy) return;
    setBusy('issue');
    setFailure('');
    try {
      const document = await request<IssuedRecord>('/api/documents/issue', {
        method: 'POST',
        body: { type, language, ...(hasTerm(type) ? { term: active } : {}) },
      });
      setIssued({ key: selection, document });
      onIssue();
    } catch {
      setFailure('Не удалось сформировать справку. Попробуйте ещё раз.');
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    if (busy || !preview) return;
    setBusy('pdf');
    setFailure('');
    try {
      const { downloadStudentRecord } = await import('@/lib/studyhub/download-student-record');
      await downloadStudentRecord(
        preview.record,
        preview.type,
        preview.language,
        preview.verificationUrl,
      );
    } catch {
      setFailure('Не удалось скачать PDF. Попробуйте ещё раз.');
    } finally {
      setBusy(null);
    }
  }

  if (!visible) return null;
  return (
    <>
      <div className={'document-controls ' + styles.filterPanel}>
        <fieldset
          className={`${styles.controls} document-options`}
          disabled={!!busy}
          aria-label={t('Новая справка')}
        >
          <ReportSelect
            label={t('Вид документа')}
            icon="file"
            value={type}
            onChange={(key) => setType(key as RecordType)}
          >
            {Object.entries(recordTypes).map(([key, label]) => (
              <option key={key} value={key}>
                {t(label)}
              </option>
            ))}
          </ReportSelect>
          {hasTerm(type) && (
            <ReportSelect label={t('Семестр')} icon="calendar" value={active} onChange={setTerm}>
              {periods.map((key) => (
                <option key={key} value={key}>
                  {termName(key, locale)}
                </option>
              ))}
            </ReportSelect>
          )}
          <ReportSelect
            label={t('Язык документа')}
            icon="language"
            value={language}
            onChange={(value) => setLanguage(value as Locale)}
          >
            {Object.entries(languages).map(([code, label]) => (
              <option key={code} value={code} lang={code}>
                {label}
              </option>
            ))}
          </ReportSelect>
          {preview ? (
            <>
              <button type="button" className="button primary" onClick={download}>
                <Icon name="download" className="sm" />
                {t(busy === 'pdf' ? 'Подготовка PDF…' : 'Скачать PDF')}
              </button>
              <button type="button" className="button" onClick={() => window.print()}>
                {t('Распечатать')}
              </button>
            </>
          ) : (
            <button type="button" className="button primary" onClick={issue}>
              {t(busy === 'issue' ? 'Формируем справку…' : 'Сформировать справку')}
            </button>
          )}
        </fieldset>
        <p className="document-sharing-hint">
          {t(
            'Сформированная справка сохраняется в истории. Любой, кому вы передадите QR-код, сможет её открыть.',
          )}
        </p>
        {failure && <p role="alert">{t(failure)}</p>}
      </div>
      {preview && <RecordPaper {...preview} />}
      {source && (
        <a
          className="text-link document-source"
          href={source.href}
          target="_blank"
          rel="noreferrer"
        >
          {t(source.label)}
        </a>
      )}
    </>
  );
}

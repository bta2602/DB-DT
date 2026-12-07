import Image from 'next/image';
import { QRCodeSVG } from 'qrcode.react';
import type { Locale } from '@/lib/studyhub/i18n';
import type { RecordType, StudentRecord } from '@/lib/studyhub/student-record';
import styles from './record-paper.module.css';

type Props = {
  record: StudentRecord;
  language: Locale;
  type: RecordType;
  verificationUrl?: string;
};

export function RecordPaper({ record, language, type, verificationUrl }: Props) {
  const enrollment = type === 'enrollment' ? record.enrollment : undefined;
  return (
    <article
      className={`record-paper ${styles.sheet}`}
      lang={language}
      aria-labelledby="record-heading"
    >
      <div className={styles.watermark} aria-hidden="true">
        <span>{record.watermark}</span>
      </div>
      <header className={styles.letterhead}>
        <div>
          <strong>{record.institution}</strong>
          {record.headerLines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
        <Image alt="" width={96} height={96} src="/studyhub/aiu-letterhead.png" unoptimized />
      </header>
      <h2 id="record-heading">{record.title}</h2>
      {record.introduction && (
        <p className={enrollment ? styles.prose : undefined}>{record.introduction}</p>
      )}
      {enrollment && (
        <>
          {enrollment.paragraphs.map((line) => (
            <p key={line} className={styles.prose}>
              {line}
            </p>
          ))}
          <p className={styles.contract}>{enrollment.contract}</p>
          <p>{enrollment.purpose}</p>
        </>
      )}
      {record.fields.length > 0 && (
        <dl>
          {record.fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {record.term && <h3>{record.term}</h3>}
      {record.table && (
        <div className="report-table-scroll" tabIndex={0} role="region" aria-label={record.title}>
          <table>
            <thead>
              <tr>
                {record.table.headers.map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {record.table.rows.map(([first, ...values], i) => (
                <tr key={i}>
                  <th scope="row">{first}</th>
                  {values.map((value, index) => (
                    <td key={index}>{value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {record.note && <p className="record-note">{record.note}</p>}
      <footer className={styles.end}>
        <time>{record.date}</time>
        <div className={styles.verification}>
          {verificationUrl && (
            <a
              href={verificationUrl}
              aria-hidden="true"
              tabIndex={-1}
              className={styles.code}
            >
              <QRCodeSVG
                value={verificationUrl}
                level="M"
                size={104}
                marginSize={4}
                aria-hidden="true"
              />
            </a>
          )}
          <div>
            <strong>{record.footer}</strong>
            {verificationUrl && <a href={verificationUrl}>{record.verificationCaption}</a>}
          </div>
        </div>
      </footer>
    </article>
  );
}

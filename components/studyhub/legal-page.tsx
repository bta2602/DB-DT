'use client';

import Link from 'next/link';
import { Fragment, useEffect } from 'react';
import { legalCopy, legalPaths, projectMail, type LegalPage } from '@/lib/studyhub/legal-documents';
import { legalVersions } from '@/lib/studyhub/legal-versions.mjs';
import { useI18n } from './preferences';
import { LegalLink } from './legal-dialog-context';
import { PreferenceControls } from './preference-controls';
import { CookieSettingsButton } from './cookie-notice';
import { Brand, Icon } from './shared';
import styles from './legal-page.module.css';

const shortLabels = {
  ru: { privacy: 'Приватность', terms: 'Условия', cookies: 'Cookie', contacts: 'Контакты' },
  kk: { privacy: 'Құпиялылық', terms: 'Шарттар', cookies: 'Cookie', contacts: 'Байланыс' },
  en: { privacy: 'Privacy', terms: 'Terms', cookies: 'Cookies', contacts: 'Contacts' },
};

export function LegalNavigation({ page, compact = false }: { page: LegalPage; compact?: boolean }) {
  const { locale } = useI18n();
  const copy = legalCopy[locale];
  return (
    <nav aria-label={copy.nav} className={compact ? styles.switcher : styles.nav}>
      {(Object.keys(legalPaths) as LegalPage[]).map((key) => (
        <LegalLink
          key={key}
          page={key}
          current={key === page}
          label={copy.titles[key]}
          withinDialog={compact}
        >
          {compact ? shortLabels[locale][key] : copy.titles[key]}
        </LegalLink>
      ))}
    </nav>
  );
}

export function LegalContent({ page, onLeave }: { page: LegalPage; onLeave?: () => void }) {
  const { locale } = useI18n();
  const copy = legalCopy[locale];
  const version = page === 'terms' || page === 'privacy' ? legalVersions[page] : null;
  const publishedDate = version?.split('.')[0];
  const fields = [
    [copy.legalName, copy.universityName],
    [copy.bin, '180440034965'],
    [copy.address, copy.street],
    [
      copy.website,
      <a key="site" href="https://aiu.kz">
        aiu.kz
      </a>,
    ],
    [
      copy.callCentre,
      <a key="centre" href="tel:+77172476677">
        +7 (7172) 47-66-77
      </a>,
    ],
    [
      copy.registry,
      <a key="tel" href="tel:+77172243668">
        +7 (7172) 24-36-68
      </a>,
    ],
    [
      copy.email,
      <a key="mail" href="mailto:info@aiu.edu.kz">
        info@aiu.edu.kz
      </a>,
    ],
  ] as const;
  return (
    <>
      {publishedDate && (
        <p className={styles.version}>
          {copy.revision}{' '}
          <time dateTime={publishedDate}>
            {new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
              new Date(publishedDate + 'T00:00:00Z'),
            )}
          </time>
        </p>
      )}
      {page === 'contacts' ? (
        <>
          <section>
            <h2>{copy.team}</h2>
            <p>{copy.teamText}</p>
            <p>
              <a href={'mailto:' + projectMail}>{projectMail}</a>
            </p>
          </section>
          <section>
            <h2>{copy.university}</h2>
            <dl className={styles.details}>
              {fields.map(([label, value]) => (
                <Fragment key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>
            <a href={'https://aiu.kz/about?lang=' + locale}>{copy.source} ↗</a>
          </section>
        </>
      ) : (
        <>
          {copy[page].map(([title, paragraph]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{paragraph}</p>
            </section>
          ))}
          {page === 'cookies' ? (
            <CookieSettingsButton />
          ) : (
            <>
              <div className={styles.actions}>
                <Link href="/profile#data-deletion" onNavigate={onLeave}>
                  {copy.delete}
                  <span aria-hidden="true"> →</span>
                </Link>
                <a href={'mailto:' + projectMail}>{projectMail}</a>
              </div>
              {page === 'privacy' && (
                <a
                  className={styles.law}
                  href={
                    'https://adilet.zan.kz/' +
                    { ru: 'rus', kk: 'kaz', en: 'eng' }[locale] +
                    '/docs/Z1300000094'
                  }
                >
                  {copy.law} ↗
                </a>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

export function LegalDocument({ page }: { page: LegalPage }) {
  const { locale } = useI18n();
  const copy = legalCopy[locale];
  useEffect(() => {
    document.title = 'StudyHub · ' + copy.titles[page];
  }, [copy, page]);
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" aria-label={copy.home} className={styles.brandLink}>
          <Brand />
        </Link>
        <PreferenceControls />
      </header>
      <main id="main" tabIndex={-1} className={styles.layout}>
        <LegalNavigation page={page} />
        <article className={styles.paper}>
          <h1>{copy.titles[page]}</h1>
          <LegalContent page={page} />
          <footer className={styles.end}>
            <Link href="/">
              <Icon name="arrow" className="sm" />
              {copy.home}
            </Link>
          </footer>
        </article>
      </main>
    </div>
  );
}

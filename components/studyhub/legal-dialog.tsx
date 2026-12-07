'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { legalCopy, type LegalPage } from '@/lib/studyhub/legal-documents';
import { LegalDialogContext } from './legal-dialog-context';
import { LegalContent, LegalNavigation } from './legal-page';
import { Modal } from './shared';
import { useI18n } from './preferences';
import styles from './legal-page.module.css';

export function LegalDialogProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { locale } = useI18n();
  const [view, setView] = useState<{ page: LegalPage; pathname: string } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);

  // A browser history change can leave the document's originating screen.
  if (view && view.pathname !== pathname) setView(null);

  const open = useCallback(
    (page: LegalPage, link?: HTMLAnchorElement) => {
      if (link) trigger.current = link;
      setView({ page, pathname });
    },
    [pathname],
  );

  function close() {
    setView(null);
    // Saving cookie settings can dismiss the banner that originally opened this window.
    if (!trigger.current?.isConnected)
      requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
  }

  return (
    <LegalDialogContext.Provider value={open}>
      {children}
      {view && (
        <Modal
          title={legalCopy[locale].titles[view.page]}
          onClose={close}
          returnFocusRef={trigger}
          className={styles.dialog}
        >
          <LegalNavigation page={view.page} compact />
          <article
            key={view.page}
            aria-label={legalCopy[locale].titles[view.page]}
            className={styles.reader}
            tabIndex={0}
          >
            <LegalContent page={view.page} onLeave={close} />
          </article>
        </Modal>
      )}
    </LegalDialogContext.Provider>
  );
}

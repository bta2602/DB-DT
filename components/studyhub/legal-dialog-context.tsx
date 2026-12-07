'use client';

import Link from 'next/link';
import { createContext, useContext, useRef, type ReactNode } from 'react';
import { legalPaths, type LegalPage } from '@/lib/studyhub/legal-documents';

export const LegalDialogContext = createContext<
  ((page: LegalPage, trigger?: HTMLAnchorElement) => void) | null
>(null);

export function LegalLink({
  page,
  children,
  className,
  current,
  label,
  withinDialog = false,
}: {
  page: LegalPage;
  children: ReactNode;
  className?: string;
  current?: boolean;
  label?: string;
  withinDialog?: boolean;
}) {
  const open = useContext(LegalDialogContext);
  const trigger = useRef<HTMLAnchorElement>(null);
  return (
    <Link
      href={legalPaths[page]}
      prefetch={false}
      ref={trigger}
      className={className}
      aria-haspopup={open && !withinDialog ? 'dialog' : undefined}
      aria-current={current ? 'page' : undefined}
      aria-label={label}
      onNavigate={(event) => {
        if (open && trigger.current) {
          event.preventDefault();
          open(page, withinDialog ? undefined : trigger.current);
        }
      }}
    >
      {children}
    </Link>
  );
}

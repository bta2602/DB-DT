'use client';

import { useI18n } from './preferences';

import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import Image from 'next/image';
import type { User } from '@/lib/studyhub/api-contract';
import { roles } from '@/lib/studyhub/client-utils';
import { ProfileAvatar } from './profile-avatar';
import { ICONS } from '@/lib/studyhub/icons';
import { useStudyHub } from './context';

export function Icon({ name, className = '' }: { name: string; className?: string }) {
  return (
    <svg
      className={`icon ${className}`}
      data-icon={name}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name] || ICONS.book} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <Image
        className="campus-brand-mark"
        src="/icon.svg"
        alt=""
        width={48}
        height={48}
        unoptimized
      />
      <strong className="campus-brand-title">StudyHub</strong>
    </div>
  );
}
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </header>
  );
}
export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {description && <p>{description}</p>}
    </div>
  );
}
export function Badge({ children, kind = '' }: { children: ReactNode; kind?: string }) {
  return <span className={`pill ${kind}`}>{children}</span>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  );
}
export function Person({ user }: { user?: User | null }) {
  const { t } = useI18n();
  const { data } = useStudyHub();
  return (
    <div className="student-cell">
      <span className="avatar"><ProfileAvatar user={user} /></span>
      <div>
        <strong>{user?.name || t('Пользователь')}</strong>
        <small>
          {user?.groupId
            ? data.groups.find((group) => group.id === user.groupId)?.name
            : user
              ? t(roles[user.role])
              : ''}
        </small>
      </div>
    </div>
  );
}
export function Modal({
  title,
  onClose,
  children,
  className = '',
  closeDisabled = false,
  returnFocusRef,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  closeDisabled?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPressed = useRef(false);
  const headingId = useId();
  useEffect(() => {
    const previous = returnFocusRef?.current || (document.activeElement as HTMLElement | null);
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [returnFocusRef]);
  return (
    <dialog
      ref={dialog}
      className={`studyhub-dialog ${className}`}
      aria-labelledby={headingId}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!closeDisabled) onClose();
      }}
      onPointerDown={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        backdropPressed.current =
          event.target === event.currentTarget &&
          (event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom);
      }}
      onClick={(event) => {
        const startedOutside = backdropPressed.current;
        backdropPressed.current = false;
        if (closeDisabled || !startedOutside || event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
    >
      <header className="publication-dialog-head">
        <h2 id={headingId}>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('Закрыть')}
          onClick={onClose}
          disabled={closeDisabled}
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="publication-dialog-body">{children}</div>
    </dialog>
  );
}

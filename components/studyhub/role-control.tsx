'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { AccountMode } from '@/lib/studyhub/api-contract';
import { homeSection, roles } from '@/lib/studyhub/client-utils';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';

export function RoleControl({
  disabled = false,
  onSelected,
}: {
  disabled?: boolean;
  onSelected?: () => void;
}) {
  const { t } = useI18n();
  const { user, availableModes, ready, switchRole, switchingRole } = useStudyHub();
  const router = useRouter();
  const labelId = useId();
  const [error, setError] = useState('');

  if (availableModes.length === 0) return null;

  async function chooseRole(role: AccountMode) {
    setError('');
    try {
      const session = await switchRole(role);
      onSelected?.();
      router.replace('/' + homeSection(session.user?.role, session.user?.groupId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Не удалось переключить роль.'));
    }
  }

  return (
    <section
      className="role-control in-account"
      aria-labelledby={labelId}
      aria-busy={switchingRole}
    >
      <strong className="role-control-label" id={labelId}>
        {t('Режим аккаунта')}
      </strong>
      <div className="role-control-options" role="group" aria-labelledby={labelId}>
        {availableModes.map((role) => (
          <button
            type="button"
            key={role}
            className={`role-control-button ${user?.role === role ? 'active' : ''}`}
            aria-pressed={user?.role === role}
            disabled={disabled || !ready || switchingRole || user?.role === role}
            onClick={() => void chooseRole(role)}
          >
            <span>{t(roles[role])}</span>
            {user?.role === role && <Icon name="check" className="sm" />}
          </button>
        ))}
      </div>
      {switchingRole && (
        <span className="small muted" role="status">
          {t('Открываем кабинет…')}
        </span>
      )}
      {error && (
        <p className="role-control-error error-text" role="alert">
          {t(error)}
        </p>
      )}
    </section>
  );
}

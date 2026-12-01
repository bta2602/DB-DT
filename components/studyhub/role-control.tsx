'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { AccountMode } from '@/lib/studyhub/api-contract';
import { homeSection, roles } from '@/lib/studyhub/client-utils';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';

const demoRoles: AccountMode[] = ['student', 'teacher', 'admin'];

export function RoleControl({
  inAccount = false,
  disabled = false,
  onSelected,
}: {
  inAccount?: boolean;
  disabled?: boolean;
  onSelected?: () => void;
}) {
  const { t } = useI18n();
  const { user, demoEnabled, availableModes, ready, switchRole, switchingRole } = useStudyHub();
  const router = useRouter();
  const labelId = useId();
  const [error, setError] = useState('');

  const personal = inAccount && availableModes.length > 0;
  if (!personal && !demoEnabled) return null;
  const options = personal ? availableModes : demoRoles;

  async function chooseRole(role: AccountMode) {
    setError('');
    try {
      const session = await switchRole(role, personal ? 'account' : 'demo');
      onSelected?.();
      router.replace('/' + homeSection(session.user?.role));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Не удалось переключить роль.'));
    }
  }

  return (
    <section
      className={`role-control ${inAccount ? 'in-account' : ''}`}
      aria-labelledby={labelId}
      aria-busy={switchingRole}
    >
      <strong className="role-control-label" id={labelId}>
        {personal ? t('Режим аккаунта') : t('Учебный доступ')}
      </strong>
      {!inAccount && (
        <p className="role-control-description">
          {t('Выберите роль и откройте учебное пространство без регистрации.')}
        </p>
      )}
      <div className="role-control-options" role="group" aria-labelledby={labelId}>
        {options.map((role) => (
          <button
            type="button"
            key={role}
            className={`role-control-button ${user?.role === role ? 'active' : ''}`}
            aria-pressed={user?.role === role}
            disabled={disabled || !ready || switchingRole || (personal && user?.role === role)}
            onClick={() => void chooseRole(role)}
          >
            <span>{t(roles[role])}</span>
            {inAccount && user?.role === role && <Icon name="check" className="sm" />}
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

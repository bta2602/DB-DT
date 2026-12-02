'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { Role } from '@/lib/studyhub/api-contract';
import { homeSection, roles } from '@/lib/studyhub/client-utils';
import { useStudyHub, type RoleSelection } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';

const defaultDemoRoles: Role[] = ['student', 'teacher', 'admin'];

export function RoleControl({
  inAccount = false,
  registration = false,
  disabled = false,
  onSelected,
}: {
  inAccount?: boolean;
  registration?: boolean;
  disabled?: boolean;
  onSelected?: () => void;
}) {
  const { t } = useI18n();
  const { user, demoEnabled, demoRoles, availableModes, ready, switchRole, switchingRole } =
    useStudyHub();
  const router = useRouter();
  const labelId = useId();
  const [error, setError] = useState('');

  const personal = inAccount && availableModes.length > 0;
  if (!personal && !demoEnabled) return null;
  const options: RoleSelection[] = personal
    ? availableModes.map((role) => ({ role, source: 'account' }))
    : (demoRoles ?? defaultDemoRoles).map((role) => ({ role, source: 'demo' }));
  if (!options.length) return null;

  async function chooseRole(selection: RoleSelection) {
    setError('');
    try {
      const session = await switchRole(selection);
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
        {t(personal ? 'Режим аккаунта' : registration ? 'Вход в демо-аккаунт' : 'Учебный доступ')}
      </strong>
      {!inAccount && (
        <p className="role-control-description">
          {t('Выберите роль и откройте учебное пространство без регистрации.')}
        </p>
      )}
      <div className="role-control-options" role="group" aria-labelledby={labelId}>
        {options.map((option) => (
          <button
            type="button"
            key={option.role}
            className={`role-control-button ${user?.role === option.role ? 'active' : ''}`}
            aria-pressed={user?.role === option.role}
            disabled={
              disabled || !ready || switchingRole || (personal && user?.role === option.role)
            }
            onClick={() => void chooseRole(option)}
          >
            <span>{t(roles[option.role])}</span>
            {inAccount && user?.role === option.role && <Icon name="check" className="sm" />}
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

import { useI18n } from './preferences';
import { Icon } from './shared';

export function PasswordVisibilityButton({
  inputId,
  visible,
  onToggle,
  confirmation = false,
}: {
  inputId: string;
  visible: boolean;
  onToggle: () => void;
  confirmation?: boolean;
}) {
  const { t } = useI18n();
  const show = confirmation ? 'Показать повтор пароля' : 'Показать пароль';
  const hide = confirmation ? 'Скрыть повтор пароля' : 'Скрыть пароль';
  const label = t(visible ? hide : show);
  return (
    <button
      type="button"
      className="auth-password-toggle"
      aria-controls={inputId}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <Icon name={visible ? 'eyeOff' : 'eye'} />
    </button>
  );
}

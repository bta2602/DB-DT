import { LegalLink } from './legal-dialog-context';
import { legalVersions } from '@/lib/studyhub/legal-versions.mjs';
import { useI18n } from './preferences';
import styles from './registration-documents.module.css';

const labels = {
  ru: {
    privacy: ['Подтверждаю ознакомление с ', 'политикой конфиденциальности', ''],
    terms: ['Я принимаю ', 'условия использования', ''],
  },
  kk: {
    privacy: ['', 'Құпиялық саясатымен', ' таныстым'],
    terms: ['', 'Пайдалану шарттарын', ' қабылдаймын'],
  },
  en: {
    privacy: ['I have read the ', 'privacy policy', ''],
    terms: ['I accept the ', 'terms of use', ''],
  },
};

export function RegistrationDocuments({
  errors,
  disabled,
}: {
  errors: Record<string, string>;
  disabled: boolean;
}) {
  const { locale, t } = useI18n();
  const copy = labels[locale];
  return (
    <div className={styles.documents}>
      {(['privacy', 'terms'] as const).map((document) => {
        const name = document + 'Version';
        const id = 'auth-' + name;
        const [before, link, after] = copy[document];
        const error = errors[name];
        return (
          <div key={name} className={styles.row}>
            <input
              type="checkbox"
              name={name}
              id={id}
              value={legalVersions[document]}
              required
              disabled={disabled}
              aria-labelledby={id + '-label'}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? id + '-error' : undefined}
            />
            <div>
              <span id={id + '-label'}>
                {before && <label htmlFor={id}>{before}</label>}
                <LegalLink page={document}>{link}</LegalLink>
                {after && <label htmlFor={id}>{after}</label>}
              </span>
              {error && (
                <span id={id + '-error'} className="auth-field-error" role="status">
                  {t(error)}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

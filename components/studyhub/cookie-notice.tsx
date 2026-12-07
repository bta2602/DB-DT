'use client';

import { useContext, useRef, useState } from 'react';
import type { CookieChoice } from '@/lib/studyhub/cookie-choice';
import { CookieChoiceContext } from './cookie-context';
import { LegalLink } from './legal-dialog-context';
import { useI18n } from './preferences';
import { Icon, Modal } from './shared';
import styles from './cookie-notice.module.css';

const copy = {
  ru: {
    title: 'Cookie в StudyHub',
    info: 'Обязательные cookie нужны для входа. Разрешить этому браузеру запоминать язык, тему, фильтры и черновики проверки работ?',
    erase:
      'При выборе только необходимых ранее сохранённые настройки и черновики удаляются с устройства.',
    details: 'Подробнее о cookie',
    essential: 'Только необходимые',
    remember: 'Разрешить сохранение',
    settings: 'Настройки cookie',
    options: 'Что сохранять в этом браузере',
    mandatory: 'Настройки и черновики доступны до перезагрузки вкладки.',
    optional: 'Язык, тема, фильтры и черновики сохранятся для следующего посещения.',
    save: 'Сохранить выбор',
  },
  kk: {
    title: 'StudyHub cookie файлдары',
    info: 'Міндетті cookie файлдары жүйеге кіру үшін қажет. Бұл браузерге тілді, тақырыпты, сүзгілерді және жұмыстарды тексеру кезінде жазылған нобайларды сақтауға рұқсат бересіз бе?',
    erase:
      'Тек міндетті файлдарды таңдасаңыз, бұрын сақталған баптаулар мен нобайлар құрылғыдан өшіріледі.',
    details: 'Cookie туралы толығырақ',
    essential: 'Тек міндеттілері',
    remember: 'Сақтауға рұқсат беру',
    settings: 'Cookie баптаулары',
    options: 'Осы браузерде не сақталады',
    mandatory: 'Баптаулар мен нобайлар қойынды жаңартылғанға дейін қолжетімді.',
    optional: 'Тіл, тақырып, сүзгілер және нобайлар келесі кіргенге дейін сақталады.',
    save: 'Таңдауды сақтау',
  },
  en: {
    title: 'Cookies in StudyHub',
    info: 'Essential cookies keep sign-in working. May this browser remember your language, theme, filters and grading drafts?',
    erase: 'Choosing essential only removes previously saved settings and drafts from this device.',
    details: 'About cookies',
    essential: 'Essential only',
    remember: 'Allow preferences',
    settings: 'Cookie settings',
    options: 'What this browser remembers',
    mandatory: 'Settings and drafts last until you reload this tab.',
    optional: 'Keep your language, theme, filters and drafts for your next visit.',
    save: 'Save choice',
  },
};

export function CookieNotice() {
  const { locale } = useI18n();
  const { choice, choose } = useContext(CookieChoiceContext);
  if (choice !== null) return null;
  const t = copy[locale];
  function select(next: CookieChoice) {
    choose(next);
    requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
  }
  return (
    <section aria-labelledby="cookie-notice-heading" className={styles.banner}>
      <div className={styles.bannerInner}>
        <div className={styles.summary}>
          <span className={styles.mark} aria-hidden="true">
            <Icon name="shield" />
          </span>
          <h2 id="cookie-notice-heading">{t.title}</h2>
          <p>
            {t.info}{' '}
            <LegalLink page="cookies" className={styles.details}>
              {t.details}
            </LegalLink>
          </p>
          <small>{t.erase}</small>
        </div>
        <div className={styles.actions}>
          <button type="button" onClick={() => select('essential')}>
            {t.essential}
          </button>
          <button type="button" onClick={() => select('preferences')}>
            {t.remember}
          </button>
        </div>
      </div>
    </section>
  );
}

export function CookieSettingsButton() {
  const { locale } = useI18n();
  const { choice, choose } = useContext(CookieChoiceContext);
  const [open, setOpen] = useState(false);
  const [option, setOption] = useState<CookieChoice>('essential');
  const trigger = useRef<HTMLButtonElement>(null);
  const t = copy[locale];
  return (
    <>
      <button
        type="button"
        className="button secondary"
        aria-haspopup="dialog"
        ref={trigger}
        onClick={() => {
          setOption(choice || 'essential');
          setOpen(true);
        }}
      >
        {t.settings}
      </button>
      {open && (
        <Modal title={t.settings} onClose={() => setOpen(false)} returnFocusRef={trigger}>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              choose(option);
              setOpen(false);
            }}
          >
            <fieldset>
              <legend>{t.options}</legend>
              {(['essential', 'preferences'] as const).map((value) => (
                <label key={value} className={styles.option}>
                  <input
                    type="radio"
                    name="cookie-choice"
                    value={value}
                    checked={option === value}
                    onChange={() => setOption(value)}
                  />
                  <span>
                    <strong>{value === 'essential' ? t.essential : t.remember}</strong>
                    <small>{value === 'essential' ? t.mandatory : t.optional}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <p>{t.erase}</p>
            <button type="submit" className="button primary">
              {t.save}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

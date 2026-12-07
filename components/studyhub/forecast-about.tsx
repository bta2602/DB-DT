'use client';

import { useRef, useState } from 'react';
import { Icon, Modal } from './shared';
import { useI18n } from './preferences';
import styles from './grade-forecast.module.css';

const copy = {
  ru: {
    button: 'О проекте',
    title: 'О проекте прогноза оценок',
    intro:
      'Этот раздел StudyHub помогает студенту оценить возможный итог по выбранной дисциплине и понять, на какой балл экзамена ориентироваться.',
    model: 'Как училась модель',
    training:
      'Авторы сравнили простое правило, линейную регрессию и CatBoost на исторических записях об успеваемости. На проверочных данных меньшую среднюю ошибку дал CatBoost — модель, которая объединяет прогнозы множества деревьев решений.',
    early:
      'Когда сервис модели подключён, после первого рейтинга он оценивает итог по предмету. Если доступны итоги прошлых семестров, она также учитывает их средний балл.',
    late: 'После второго рейтинга модель прогнозирует экзамен. Итог складывается из двух рейтингов (по 30%) и экзамена (40%). На низких баллах ошибка прогноза может быть особенно большой.',
    journal: 'Расчёт по журналу',
    fallback:
      'С первой оценки StudyHub может рассчитать ориентир прямо по журналу. Для каждого периода берётся выставленный рейтинг или среднее оценок за занятия. Ожидаемый экзамен — среднее двух периодов. Под результатом указан способ расчёта.',
    authors: 'Создатели проекта',
    names: ['Болатов Диас', 'Болатов Тамерлан'],
    source: 'Код модели и результаты проверки',
  },
  kk: {
    button: 'Жоба туралы',
    title: 'Бағаны болжау жобасы туралы',
    intro:
      'StudyHub-тың бұл бөлімі студентке таңдалған пән бойынша ықтимал қорытындысын бағалауға және емтиханда қанша баллды көздеу керегін түсінуге көмектеседі.',
    model: 'Модель қалай оқытылды',
    training:
      'Авторлар өткен оқу нәтижелерінде қарапайым ережені, сызықтық регрессияны және CatBoost-ты салыстырды. Тексеру деректерінде орташа қатесі ең аз болған CatBoost көптеген шешім ағашының болжамын біріктіреді.',
    early:
      'Модель сервисі қосылғанда, бірінші рейтингтен кейін ол пән бойынша қорытынды балды болжайды. Егер өткен семестрлердің қорытынды бағалары болса, олардың орташа балы да ескеріледі.',
    late: 'Екінші рейтингтен кейін модель емтихан балын болжайды. Қорытындыда әр рейтингтің үлесі 30%, емтиханның үлесі 40%. Төмен балдар үшін болжам қатесі үлкен болуы мүмкін.',
    journal: 'Журнал бойынша есептеу',
    fallback:
      'Алғашқы баға қойылғаннан бастап StudyHub журнал бойынша бағдар бере алады. Әр кезеңнің қойылған рейтингі немесе сабақ бағаларының орташа балы алынады. Емтихан болжамы екі кезеңнің орташа мәніне тең. Есептеу тәсілі нәтижемен бірге көрсетіледі.',
    authors: 'Жоба авторлары',
    names: ['Болатов Диас', 'Болатов Тамерлан'],
    source: 'Модель коды және тексеру нәтижелері',
  },
  en: {
    button: 'About the project',
    title: 'About the grade forecast',
    intro:
      'This part of StudyHub helps students estimate their final mark in a course and set a target for the exam.',
    model: 'How the model was trained',
    training:
      'The authors compared a simple rule, linear regression and CatBoost on historical academic records. CatBoost had the lowest average error on the validation data. It combines predictions from many decision trees.',
    early:
      'When the model service is connected, it uses the first rating to estimate the final course mark. It can also use the student’s average final mark from previous semesters when available.',
    late: 'After the second rating, the model predicts the exam score. The two ratings each contribute 30% and the exam contributes 40%. Prediction errors can be particularly large for low scores.',
    journal: 'Journal estimate',
    fallback:
      'Once a course has its first mark, StudyHub can also calculate an estimate from its journal. Each period uses its recorded rating or the average of its class marks. The estimated exam score is the average of the two periods. The result shows which method was used.',
    authors: 'Project creators',
    names: ['Dias Bolatov', 'Tamerlan Bolatov'],
    source: 'Model code and evaluation results',
  },
};

export function ForecastAbout() {
  const { locale } = useI18n();
  const t = copy[locale];
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={styles.aboutButton}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <Icon name="info" className="sm" />
        {t.button}
      </button>
      {open && (
        <Modal title={t.title} returnFocusRef={trigger} onClose={() => setOpen(false)}>
          <div className={styles.aboutProject}>
            <p>{t.intro}</p>
            <section>
              <h3>{t.model}</h3>
              <p>{t.training}</p>
              <p>{t.early}</p>
              <p>{t.late}</p>
            </section>
            <section>
              <h3>{t.journal}</h3>
              <p>{t.fallback}</p>
            </section>
            <section>
              <h3>{t.authors}</h3>
              <ul>
                {t.names.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </section>
            <a
              href="https://github.com/bta2602/aiu-grade-forecast"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.source} ↗
            </a>
          </div>
        </Modal>
      )}
    </>
  );
}

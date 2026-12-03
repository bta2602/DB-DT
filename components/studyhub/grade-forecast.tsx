'use client';

import { useState } from 'react';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import styles from './grade-forecast.module.css';

type ForecastStatus =
  | 'waiting'
  | 'exam_recorded'
  | 'no_admission'
  | 'not_configured'
  | 'unavailable'
  | 'unavailable_for_ratings';

type Forecast =
  | { status: 'estimated'; stage: 'early' | 'late'; examScore: number | null; finalGrade: number }
  | { status: 'exam_below_50'; examScore: number }
  | { status: ForecastStatus };

type Props = {
  subjectId: string;
  academicYear: number;
  semester: 1 | 2;
  r1?: number | null;
  r2?: number | null;
  examScore?: number | null;
};

const messages = {
  ru: {
    title: 'Прогноз оценки',
    generate: 'Показать прогноз',
    loading: 'Рассчитываем…',
    note: 'Модель оценивает возможный результат на основе текущих рейтингов.',
    early: 'Предварительный прогноз',
    late: 'Уточнённый прогноз',
    exam: 'Прогноз экзамена',
    total: 'Прогноз итога',
    exam_below_50: 'Прогноз экзамена ниже 50 баллов. Итоговый балл не рассчитан.',
    waiting: 'Прогноз появится после выставления Р1.',
    exam_recorded: 'Балл экзамена уже есть в результатах семестра.',
    no_admission: 'Рейтинг допуска ниже 50 баллов.',
    not_configured: 'Сервис прогноза не настроен.',
    unavailable: 'Сервис прогноза временно недоступен.',
    unavailable_for_ratings: 'Модель не рассчитала прогноз по этим рейтингам.',
  },
  kk: {
    title: 'Баға болжамы',
    generate: 'Болжамды көрсету',
    loading: 'Есептелуде…',
    note: 'Модель ағымдағы рейтингтер бойынша ықтимал нәтижені бағалайды.',
    early: 'Алдын ала болжам',
    late: 'Нақтыланған болжам',
    exam: 'Емтихан болжамы',
    total: 'Қорытынды болжамы',
    exam_below_50: 'Емтихан болжамы 50 балдан төмен. Қорытынды балл есептелмеді.',
    waiting: 'Болжам Р1 бағасы қойылған соң көрсетіледі.',
    exam_recorded: 'Емтихан бағасы семестр нәтижелерінде көрсетілген.',
    no_admission: 'Емтиханға жіберу рейтингі 50 балдан төмен.',
    not_configured: 'Болжам қызметі бапталмаған.',
    unavailable: 'Болжам қызметі уақытша қолжетімсіз.',
    unavailable_for_ratings: 'Модель осы рейтингтер бойынша болжам есептей алмады.',
  },
  en: {
    title: 'Grade forecast',
    generate: 'Show forecast',
    loading: 'Calculating…',
    note: 'The model estimates a possible result from your current ratings.',
    early: 'Early forecast',
    late: 'Updated forecast',
    exam: 'Predicted exam',
    total: 'Predicted final grade',
    exam_below_50: 'The predicted exam score is below 50. A final score was not calculated.',
    waiting: 'The forecast is available once R1 has been entered.',
    exam_recorded: 'The recorded exam score appears in your semester results.',
    no_admission: 'Your exam admission rating is below 50.',
    not_configured: 'The forecast service has not been configured.',
    unavailable: 'The forecast service is temporarily unavailable.',
    unavailable_for_ratings: 'The model did not return a forecast for these ratings.',
  },
};

export function GradeForecast(props: Props) {
  return <ForecastCard key={JSON.stringify(props)} {...props} />;
}

function ForecastCard({ subjectId, academicYear, semester, r1, examScore }: Props) {
  const { locale } = useI18n();
  const { request } = useStudyHub();
  const copy = messages[locale];
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [busy, setBusy] = useState(false);
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const notice = examScore != null ? copy.exam_recorded : r1 === null ? copy.waiting : null;

  async function generate() {
    setBusy(true);
    try {
      const query = new URLSearchParams({
        subjectId,
        academicYear: String(academicYear),
        semester: String(semester),
      });
      setForecast(await request<Forecast>(`/api/grade-forecast?${query}`));
    } catch {
      setForecast({ status: 'unavailable' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.card} aria-label={copy.title}>
      <div className={styles.heading}>
        <div>
          <h3>{copy.title}</h3>
          {!notice && <p>{copy.note}</p>}
        </div>
        {!notice && (
          <button type="button" className="button" onClick={() => void generate()} disabled={busy}>
            {busy ? copy.loading : copy.generate}
          </button>
        )}
      </div>
      <div className={styles.response} aria-live="polite" aria-busy={busy}>
        {notice && <p>{notice}</p>}
        {!notice &&
          !busy &&
          forecast &&
          (forecast.status === 'estimated' ? (
            <>
              <p className={styles.stage}>{copy[forecast.stage]}</p>
              <dl className={styles.scores}>
                {forecast.examScore !== null && (
                  <div>
                    <dt>{copy.exam}</dt>
                    <dd>{format.format(forecast.examScore)}</dd>
                  </div>
                )}
                <div>
                  <dt>{copy.total}</dt>
                  <dd>{format.format(forecast.finalGrade)}</dd>
                </div>
              </dl>
            </>
          ) : forecast.status === 'exam_below_50' ? (
            <p>
              {copy.exam}: <strong>{format.format(forecast.examScore)}</strong>.{' '}
              {copy.exam_below_50}
            </p>
          ) : (
            <p>{copy[forecast.status]}</p>
          ))}
      </div>
    </section>
  );
}

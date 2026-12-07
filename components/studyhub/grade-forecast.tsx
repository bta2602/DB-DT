'use client';

import { useEffect, useRef, useState } from 'react';
import { finalGradeFor, isPeriodScore } from '@/lib/studyhub/final-grade.mjs';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { ForecastAbout } from './forecast-about';
import styles from './grade-forecast.module.css';

type ForecastStatus = 'waiting' | 'exam_recorded' | 'no_admission' | 'unavailable';

type Forecast =
  | {
      status: 'estimated';
      method: 'journal' | 'model';
      stage: 'early' | 'late';
      examScore: number | null;
      finalGrade: number;
    }
  | { status: 'exam_below_50'; examScore: number }
  | { status: ForecastStatus };

type Props = {
  subjectId: string;
  academicYear: number;
  semester: 1 | 2;
  openTools?: boolean;
  r1?: number | null;
  r2?: number | null;
  examScore?: number | null;
};

const messages = {
  ru: {
    title: 'Прогноз оценки',
    generate: 'Показать прогноз',
    loading: 'Рассчитываем…',
    note: 'Оценка возможного результата по вашим баллам за этот предмет.',
    journal:
      'Для каждого периода берётся выставленный рейтинг или средний балл занятий. Если в одном периоде ещё нет оценок, используется другой. Прогноз экзамена равен среднему двух периодов.',
    model: 'Расчёт по модели прогнозирования.',
    calculator: 'Калькулятор оценок',
    formula: 'Р1 × 30% + Р2 × 30% + экзамен × 40%',
    calcExam: 'Экзамен',
    result: 'Итог по формуле',
    entered: 'Введите три значения от 0 до 100.',
    pass: 'Для расчёта итога экзамен должен быть сдан минимум на 50 баллов.',
    early: 'Предварительный прогноз',
    late: 'Уточнённый прогноз',
    exam: 'Прогноз экзамена',
    total: 'Прогноз итога',
    exam_below_50: 'Прогноз экзамена ниже 50 баллов. Итоговый балл не рассчитан.',
    waiting: 'Прогноз появится после первой оценки по предмету.',
    exam_recorded: 'Балл экзамена уже есть в результатах семестра.',
    no_admission: 'Рейтинг допуска ниже 50 баллов.',
    unavailable: 'Сервис прогноза временно недоступен.',
  },
  kk: {
    title: 'Баға болжамы',
    generate: 'Болжамды көрсету',
    loading: 'Есептелуде…',
    note: 'Осы пәннен алған бағаларыңыз бойынша ықтимал нәтиже.',
    journal:
      'Әр кезең үшін қойылған рейтинг немесе сабақтардың орташа балы алынады. Бір кезеңде баға болмаса, екіншісі қолданылады. Емтихан болжамы екі кезеңнің орташа балына тең.',
    model: 'Болжам модель бойынша есептелді.',
    calculator: 'Баға калькуляторы',
    formula: 'Р1 × 30% + Р2 × 30% + емтихан × 40%',
    calcExam: 'Емтихан',
    result: 'Формула бойынша нәтиже',
    entered: '0 мен 100 аралығындағы үш мәнді енгізіңіз.',
    pass: 'Қорытынды нәтиже үшін емтихан бағасы кемінде 50 болуы керек.',
    early: 'Алдын ала болжам',
    late: 'Нақтыланған болжам',
    exam: 'Емтихан болжамы',
    total: 'Қорытынды болжамы',
    exam_below_50: 'Емтихан болжамы 50 балдан төмен. Қорытынды балл есептелмеді.',
    waiting: 'Пән бойынша алғашқы баға қойылғанда болжам қолжетімді болады.',
    exam_recorded: 'Емтихан бағасы семестр нәтижелерінде көрсетілген.',
    no_admission: 'Емтиханға жіберу рейтингі 50 балдан төмен.',
    unavailable: 'Болжам қызметі уақытша қолжетімсіз.',
  },
  en: {
    title: 'Grade forecast',
    generate: 'Show forecast',
    loading: 'Calculating…',
    note: 'An estimate based on your marks in this subject.',
    journal:
      'Each period uses its recorded rating or its mean class score. A period with no marks uses the other period. The estimated exam score is the mean of the two periods.',
    model: 'Estimate from the forecasting model.',
    calculator: 'Grade calculator',
    formula: 'R1 × 30% + R2 × 30% + exam × 40%',
    calcExam: 'Exam',
    result: 'Calculated final grade',
    entered: 'Enter three scores from 0 to 100.',
    pass: 'An exam score of at least 50 is required for a final grade.',
    early: 'Early forecast',
    late: 'Updated forecast',
    exam: 'Predicted exam',
    total: 'Predicted final grade',
    exam_below_50: 'The predicted exam score is below 50. A final score was not calculated.',
    waiting: 'A forecast is available after the first course mark.',
    exam_recorded: 'The recorded exam score appears in your semester results.',
    no_admission: 'Your exam admission rating is below 50.',
    unavailable: 'The forecast service is temporarily unavailable.',
  },
};

export function GradeForecast(props: Props) {
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.openTools) toolsRef.current?.focus();
  }, [props.openTools, props.subjectId, props.semester, props.academicYear]);
  return (
    <div id="grade-tools" ref={toolsRef} tabIndex={-1} className={styles.tools}>
      <GradeCalculator
        key={[
          props.subjectId,
          props.academicYear,
          props.semester,
          props.r1,
          props.r2,
          props.examScore,
        ].join(':')}
        {...props}
      />
      <ForecastCard key={JSON.stringify(props)} {...props} />
    </div>
  );
}

function GradeCalculator({ r1, r2, examScore }: Props) {
  const { locale } = useI18n();
  const copy = messages[locale];
  const [scores, setScores] = useState(
    [r1, r2, examScore].map((value) => (value == null ? '' : String(value))),
  );
  const [first, second, exam] = scores.map((value) => (value.trim() ? Number(value) : null));
  const final = finalGradeFor({ r1: first, r2: second, examScore: exam });
  return (
    <section className={styles.card} aria-label={copy.calculator}>
      <div className={styles.heading}>
        <h3>{copy.calculator}</h3>
      </div>
      <p>{copy.formula}</p>
      <div className={styles.calculator}>
        {['R1', 'R2', copy.calcExam].map((title, index) => (
          <label key={index} className="field">
            <span>{title}</span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              inputMode="decimal"
              value={scores[index]}
              onChange={(event) =>
                setScores(scores.map((value, i) => (i === index ? event.target.value : value)))
              }
            />
          </label>
        ))}
      </div>
      <p aria-live="polite">
        {final != null ? (
          <>
            {copy.result} ·{' '}
            <strong>
              {new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(final)}
            </strong>
          </>
        ) : [first, second, exam].every(isPeriodScore) ? (
          copy.pass
        ) : (
          copy.entered
        )}
      </p>
    </section>
  );
}

function ForecastCard({ subjectId, academicYear, semester, examScore }: Props) {
  const { locale } = useI18n();
  const { request } = useStudyHub();
  const copy = messages[locale];
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [busy, setBusy] = useState(false);
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const notice = examScore != null ? copy.exam_recorded : null;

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
          <div className={styles.forecastTitle}>
            <h3>{copy.title}</h3>
            <ForecastAbout />
          </div>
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
              <p>{copy[forecast.method]}</p>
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

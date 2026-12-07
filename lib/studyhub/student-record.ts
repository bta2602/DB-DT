import type { Bootstrap, Group, User } from './api-contract';
import { dateKey, formatFullDate } from './client-utils';
import { translate, type Locale } from './i18n';
import { lessonPeriod } from './lesson-rules.mjs';
import { finalGradeFor } from './final-grade.mjs';
import { studyProgramPrefixes } from './study-programs.mjs';
import { recordSubjectName } from './record-subject-name';
import { legalCopy } from './legal-documents';

export const recordTypes = {
  enrollment: 'Справка об обучении',
  transcript: 'Транскрипт',
  dormitory: 'Справка для общежития',
  mobility: 'Справка для академической мобильности',
  exams: 'Выписка из зачётно-экзаменационной ведомости',
  placement: 'Справка для места практики',
  curriculum: 'Перечень дисциплин семестра',
  scholarship: 'Справка об успеваемости для стипендиальной заявки',
} as const;

export type RecordType = keyof typeof recordTypes;
type Table = { headers: string[]; rows: string[][] };
export type StudentRecord = {
  institution: string;
  headerLines: string[];
  watermark: string;
  verificationCaption: string;
  enrollment?: { contract: string; paragraphs: string[]; purpose: string };
  date: string;
  title: string;
  introduction: string;
  fields: string[][];
  term?: string;
  table?: Table;
  note?: string;
  footer: string;
};

const periodKey = (p: { academicYear: number; semester: number }) =>
  p.academicYear + '-' + p.semester;

// A display identifier for the example agreement, derived only from the internal account ID.
function exampleContract(id: string) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return 'SH-DEMO-' + (hash >>> 0).toString(36).toUpperCase().padStart(7, '0');
}

const letterCopy = {
  ru: {
    watermark: 'ОБРАЗЕЦ',
    title: 'СПРАВКА',
    source: 'Учебный портал StudyHub',
    footer: 'Учебный образец StudyHub. Не является официальной справкой университета.',
    qr: 'Текст этого учебного образца в StudyHub',
    program: 'Код направления подготовки',
    language: 'Язык обучения',
    entry: 'Год поступления',
    agreement: 'Номер учебного договора',
    purpose: 'Справка составлена для предъявления по месту требования.',
    date: 'Дата составления',
  },
  kk: {
    watermark: 'ҮЛГІ',
    title: 'АНЫҚТАМА',
    source: 'StudyHub оқу порталы',
    footer: 'StudyHub оқу үлгісі. Университеттің ресми анықтамасы емес.',
    qr: 'Осы оқу үлгісінің StudyHub жүйесіндегі мәтіні',
    program: 'Даярлау бағытының коды',
    language: 'Оқыту тілі',
    entry: 'Оқуға түскен жылы',
    agreement: 'Үлгілік оқу шартының нөмірі',
    purpose: 'Анықтама талап етілген жерге ұсыну үшін жасалды.',
    date: 'Жасалған күні',
  },
  en: {
    watermark: 'SAMPLE',
    title: 'CERTIFICATE OF ENROLMENT',
    source: 'StudyHub student portal',
    footer: 'StudyHub educational sample. This is not an official university certificate.',
    qr: 'Read this educational sample on StudyHub',
    program: 'Programme code',
    language: 'Language of instruction',
    entry: 'Year of admission',
    agreement: 'Sample study agreement number',
    purpose: 'Prepared for presentation where proof of enrolment is requested.',
    date: 'Date of issue',
  },
};
export function termName(key: string, language: Locale) {
  const [year, semester] = key.split('-');
  return year + '–' + (Number(year) + 1) + ' · ' + translate('Семестр', language) + ' ' + semester;
}
export function hasTerm(type: RecordType) {
  return ['transcript', 'exams', 'curriculum', 'scholarship'].includes(type);
}

export function studentRecord(
  data: Bootstrap,
  user: User,
  group: Group,
  now: number,
  type: RecordType,
  selected: string,
  language: Locale,
) {
  const tr = (text: string) => translate(text, language);
  const today = dateKey(new Date(now));
  const current = periodKey(lessonPeriod(today));
  const plans = data.groupSubjects.filter((p) => p.groupId === group.id);
  const lessons = data.lessons.filter(
    (l) => l.groupId === group.id && l.date && !l.archivedAt && l.status !== 'cancelled',
  );
  const archive = (data.archivedResults ?? []).filter((m) => m.studentId === user.id);
  const marks = [
    ...data.periodMarks.filter((m) => m.studentId === user.id && m.groupId === group.id),
    ...archive.map((m) => ({ ...m, finalGrade: finalGradeFor(m) })),
  ];
  const periods = [
    ...new Set([
      current,
      ...plans.map(periodKey),
      ...marks.map(periodKey),
      ...lessons.map((l) => periodKey(lessonPeriod(l.date))),
    ]),
  ]
    .filter((key) => key <= current)
    .sort()
    .reverse();
  const active = periods.includes(selected) ? selected : current;
  const copy = letterCopy[language];
  const record: StudentRecord = {
    institution: tr('Международный университет Астана'),
    headerLines: [copy.source, legalCopy[language].street, 'aiu.kz'],
    watermark: copy.watermark,
    verificationCaption: copy.qr,
    date: copy.date + ' · ' + formatFullDate(today, language, 'long'),
    title: tr(recordTypes[type]),
    introduction: '',
    fields:
      type === 'enrollment'
        ? []
        : [
            [tr('Студент'), user.name],
            [tr('Группа'), group.name],
            [tr('Курс'), String(group.course)],
          ],
    footer: copy.footer,
  };
  if (group.program)
    record.fields.push([tr('Код специальности'), studyProgramPrefixes[group.program]]);
  if (group.intakeYear) record.fields.push([tr('Год поступления'), String(group.intakeYear)]);
  if (group.language)
    record.fields.push([
      tr('Язык обучения'),
      tr(group.language === 'kk' ? 'Казахский' : 'Русский'),
    ]);
  if (hasTerm(type)) record.term = termName(active, language);

  const planned = new Set(plans.filter((p) => periodKey(p) === active).map((p) => p.subjectId));
  for (const mark of archive) if (periodKey(mark) === active) planned.add(mark.subjectId);
  const completed = new Map(
    lessons
      .filter(
        (l) =>
          periodKey(lessonPeriod(l.date)) === active &&
          l.date <= today &&
          (!l.endsAt || Date.parse(l.endsAt) <= now),
      )
      .map((l) => [l.id, l.subjectId]),
  );
  const official = new Map(
    marks.filter((m) => periodKey(m) === active).map((m) => [m.subjectId, m]),
  );
  const offered = new Set([...planned, ...completed.values(), ...official.keys()]);
  const catalog = [
    ...data.subjects.map((s) => ({
      id: s.id,
      name: recordSubjectName(s.name, language),
    })),
    ...archive.map((m) => ({ id: m.subjectId, name: m[language] })),
  ];
  const subjects = catalog
    .filter((s) => offered.has(s.id))
    .sort((a, b) => a.name.localeCompare(b.name, language));
  const display = (v: number | null | undefined) =>
    v == null ? '—' : v.toLocaleString(language, { maximumFractionDigits: 2 });
  const table = (headers: string[], rows: string[][], emptyText: string, notes?: string) => {
    if (rows.length) record.table = { headers: headers.map(tr), rows };
    record.note = rows.length ? notes && tr(notes) : tr(emptyText);
  };
  const scale = 'Шкала 0–100. Прочерк означает, что результат ещё не выставлен.';

  switch (type) {
    case 'enrollment': {
      record.title = copy.title;
      record.introduction = translate(
        'По данным учебного журнала, {name} обучается в Международном университете Астана на {course}-м курсе, в группе {group}.',
        language,
        { name: user.name, course: group.course, group: group.name },
      );
      const details = [
        group.program && copy.program + ' — ' + studyProgramPrefixes[group.program],
        group.language &&
          copy.language + ' — ' + tr(group.language === 'kk' ? 'Казахский' : 'Русский'),
        group.intakeYear && copy.entry + ' — ' + group.intakeYear,
      ].filter(Boolean);
      record.fields = [];
      record.enrollment = {
        contract: copy.agreement + ' · ' + exampleContract(user.id),
        paragraphs: details.length ? [details.join('. ') + '.'] : [],
        purpose: copy.purpose,
      };
      break;
    }
    case 'dormitory':
      record.introduction = tr(
        'Сведения об обучении для подачи документов на заселение в AIU-Dorms.',
      );
      record.fields.push([tr('Получатель'), 'AIU-Dorms']);
      break;
    case 'placement':
      record.introduction = tr(
        'Сведения о курсе и направлении обучения для организации, принимающей студента на профессиональную практику.',
      );
      break;
    case 'curriculum':
      record.introduction = tr(
        'Дисциплины, включённые в учебный план группы на выбранный семестр.',
      );
      table(
        ['№', 'Предмет'],
        subjects.filter((s) => planned.has(s.id)).map((s, i) => [String(i + 1), s.name]),
        'Учебный план на этот семестр ещё не опубликован.',
      );
      break;
    case 'transcript': {
      record.title = tr('Академический транскрипт');
      const sums = new Map<string, { points: number; count: number }>();
      for (const mark of archive)
        if (periodKey(mark) === active)
          sums.set(mark.subjectId, { points: mark.currentScore, count: 1 });
      for (const grade of data.grades) {
        const subject = completed.get(grade.lessonId);
        if (
          !subject ||
          grade.studentId !== user.id ||
          grade.status !== 'graded' ||
          grade.grade == null
        )
          continue;
        const sum = sums.get(subject) ?? { points: 0, count: 0 };
        sum.points += grade.grade;
        sum.count++;
        sums.set(subject, sum);
      }
      table(
        ['Предмет', 'Текущий средний', 'Экзамен', 'Итоговая оценка'],
        subjects.map((s) => {
          const sum = sums.get(s.id),
            mark = official.get(s.id);
          return [
            s.name,
            display(sum && sum.points / sum.count),
            display(mark?.examScore),
            display(mark?.finalGrade),
          ];
        }),
        'Нет данных',
        scale,
      );
      break;
    }
    case 'exams':
      table(
        ['Предмет', 'Экзамен', 'Итоговая оценка'],
        subjects.flatMap((s) => {
          const m = official.get(s.id);
          return m && (m.examScore != null || m.finalGrade != null)
            ? [[s.name, display(m.examScore), display(m.finalGrade)]]
            : [];
        }),
        'За этот семестр экзаменационные и итоговые оценки ещё не выставлены.',
        scale,
      );
      break;
    case 'mobility': {
      record.title = tr('Справка об успеваемости для академической мобильности');
      record.introduction = tr(
        'Для заявки на академическую мобильность. Приведены опубликованные рейтинги и итоговые оценки по доступным семестрам.',
      );
      const names = new Map(catalog.map((s) => [s.id, s.name]));
      const eligible = marks
        .filter(
          (p) =>
            periodKey(p) <= current &&
            names.has(p.subjectId) &&
            [p.r1, p.r2, p.finalGrade].some((v) => v != null),
        )
        .sort(
          (a, b) =>
            periodKey(a).localeCompare(periodKey(b)) ||
            names.get(a.subjectId)!.localeCompare(names.get(b.subjectId)!, language),
        );
      table(
        ['Предмет', 'Семестр', 'Рейтинг 1', 'Рейтинг 2', 'Итоговая оценка'],
        eligible.map((m) => [
          names.get(m.subjectId)!,
          termName(periodKey(m), language),
          display(m.r1),
          display(m.r2),
          display(m.finalGrade),
        ]),
        'В журнале пока нет опубликованных рейтингов или итоговых оценок.',
        scale,
      );
      break;
    }
    case 'scholarship': {
      record.introduction = tr(
        'Сводка результатов сессии для подготовки стипендиальной заявки. Решение о назначении стипендии принимает университет.',
      );
      const final = subjects.flatMap((s) => {
        const value = official.get(s.id)?.finalGrade;
        return value == null ? [] : [[s.name, display(value)]];
      });
      record.fields.push([
        tr('Дисциплин с итоговой оценкой'),
        final.length + ' / ' + subjects.length,
      ]);
      table(
        ['Предмет', 'Итоговая оценка'],
        final,
        'За выбранный семестр пока нет итоговых оценок.',
      );
      break;
    }
  }
  return { record, periods, active };
}

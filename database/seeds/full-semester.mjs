import { createHash } from 'node:crypto';
import { campusDate, lessonPeriod } from '../../lib/studyhub/lesson-rules.mjs';

const DAY = 86400000;

function addDays(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
}

const topics = {
  math: ['Линейные системы', 'Матрицы', 'Производные', 'Оптимизация', 'Численные методы'],
  stats: ['Описательная статистика', 'Выборка', 'Распределения', 'Интервалы', 'Проверка гипотез'],
  python: ['Структуры данных', 'Функции', 'Обработка файлов', 'Исключения', 'Модули'],
  algorithms: ['Сложность', 'Сортировка', 'Двоичный поиск', 'Деревья', 'Графы'],
  web: ['Семантическая разметка', 'Адаптивная сетка', 'Формы', 'Запросы к API', 'Доступность'],
  databases: ['Схема отношений', 'Ограничения', 'SQL-запросы', 'Объединения', 'Транзакции'],
  analytics: ['Очистка данных', 'Группировка', 'Визуализация', 'Метрики', 'Сравнение сегментов'],
  ml: ['Деление выборки', 'Регрессия', 'Классификация', 'Метрики', 'Подбор параметров'],
  os: ['Процессы', 'Память', 'Файловые системы', 'Права доступа', 'Планирование'],
  networks: ['IP-адресация', 'Подсети', 'Маршрутизация', 'DNS', 'Диагностика сети'],
  security: [
    'Модель угроз',
    'Хеширование',
    'Управление доступом',
    'Резервирование',
    'Журналирование',
  ],
  ui: [
    'Сценарии пользователя',
    'Информационная архитектура',
    'Прототип',
    'Компоненты',
    'Юзабилити',
  ],
  testing: ['Тест-кейсы', 'Граничные значения', 'Юнит-тесты', 'Интеграция', 'Регрессия'],
  projects: ['Границы проекта', 'Приоритеты', 'Оценка задач', 'Риски', 'Инкремент'],
  english: [
    'Техническая лексика',
    'Описание интерфейса',
    'Обработка запросов',
    'Документация',
    'Презентация',
  ],
};

export function fullTermAssignment(subjectCode, type, week) {
  const parts = topics[subjectCode];
  const topic = parts[week % parts.length];
  const focus = ['основы', 'применение', 'разбор ошибок'][Math.floor(week / parts.length)];
  const isPractice = type === 'practice';
  return {
    title: `${isPractice ? 'Практика' : 'СРСП'} ${week + 1}: ${topic.toLowerCase()}`,
    description: isPractice
      ? `Разберите тему «${topic}» (раздел «${focus}») и выполните упражнение с занятия. В отчёте покажите ход решения и результат.`
      : `Подготовьте самостоятельный разбор темы «${topic}» (раздел «${focus}»). Сравните два подхода к учебному примеру и поясните выбор.`,
    steps: isPractice
      ? [
          'Сформулируйте условия задачи.',
          'Приведите решение и проверочный пример.',
          'Загрузите отчёт с выводом.',
        ]
      : ['Подберите два подхода.', 'Проверьте их на одном примере.', 'Кратко объясните результат.'],
  };
}

export function semesterCalendar(academicYear, semester) {
  const month = semester === 1 ? `${academicYear}-09` : `${academicYear + 1}-01`;
  const first = month + '-01';
  const monday = addDays(first, (8 - new Date(first).getUTCDay()) % 7);
  const weeks = Array.from({ length: 15 }, (_, index) => ({
    start: addDays(monday, index * 7),
    end: addDays(monday, index * 7 + 4),
  }));
  return {
    weeks,
    rk1OpensOn: addDays(weeks[6].end, 1),
    rk2OpensOn: addDays(weeks[14].end, 1),
    examOpensOn: addDays(weeks[14].end, 3),
    examEndsOn: addDays(weeks[14].end, 14),
  };
}

export function fullTermPlans(academicYear, currentPlan, previousPlan) {
  const activeGroups = new Set(currentPlan.groups.map(({ key }) => key));
  const priorYear = previousPlan.groupSubjects.filter(({ groupKey }) => activeGroups.has(groupKey));
  return [
    { academicYear: academicYear - 1, semester: 2, curriculum: priorYear },
    { academicYear, semester: 1, curriculum: currentPlan.groupSubjects },
    { academicYear, semester: 2, curriculum: currentPlan.groupSubjects },
  ].map((term) => {
    const calendar = semesterCalendar(term.academicYear, term.semester);
    return {
      ...term,
      calendar,
      weeks: calendar.weeks.map(({ start }) =>
        Array.from({ length: 5 }, (_, index) => addDays(start, index)),
      ),
      lessonPrefix: `academic-full-${term.academicYear}-${term.semester}`,
    };
  });
}

function sample(key, range) {
  return createHash('sha256').update(key).digest().readUInt32LE() % range;
}

function score(key, assessment) {
  const ability = 58 + sample(key, 37);
  return Math.min(100, Math.max(0, ability + sample(key + assessment, 23) - 11));
}

export async function insertBatch(tx, table, columns, rows, conflict = 'ON CONFLICT DO NOTHING') {
  const size = Math.floor(900 / columns.length);
  const placeholders = '(' + columns.map(() => '?').join(',') + ')';
  for (let start = 0; start < rows.length; start += size) {
    const batch = rows.slice(start, start + size);
    await tx
      .prepare(
        `INSERT INTO ${table}(${columns.join(',')}) VALUES ${batch.map(() => placeholders).join(',')} ${conflict}`,
      )
      .run(...batch.flat());
  }
}

const waitingComment = 'Учебный пример: ожидает проверки.';
const reviewedComments = [
  'Основные требования выполнены. Проверьте оформление выводов.',
  'Хорошая работа. Примеры подтверждают результат.',
  'Решение принято. Обоснуйте выбранный подход подробнее.',
];

export async function fillFullTermRecords(tx, terms, now) {
  const today = campusDate(now);
  const activeTerm = lessonPeriod(today);
  const participants = await tx
    .prepare(
      "SELECT id,name,group_id FROM auth_users WHERE role='student' AND id LIKE 'academic-student-%' ORDER BY id",
    )
    .all();
  const rosters = new Map();
  for (const participant of participants) {
    if (!rosters.has(participant.group_id)) rosters.set(participant.group_id, []);
    rosters.get(participant.group_id).push(participant);
  }

  for (const term of terms) {
    const calendar = term.calendar;
    if (today < calendar.weeks[0].start) continue;
    const isPastTerm =
      term.academicYear < activeTerm.academicYear ||
      (term.academicYear === activeTerm.academicYear && term.semester < activeTerm.semester);
    const lessons = await tx
      .prepare(
        `SELECT l.id,l.group_id,l.subject_id,l.kind,
                COALESCE(l.ends_at,p.ends_at) AS ends_at,
                a.id AS assignment_id,a.title,a.due_at
         FROM school_lessons l
         LEFT JOIN school_lessons p ON p.id=l.practice_id
         LEFT JOIN school_assignments a ON a.lesson_id=l.id AND a.id=l.id || '-assignment'
         WHERE l.id LIKE ? AND l.status='scheduled' AND l.archived_at IS NULL
         ORDER BY l.id`,
      )
      .all(term.lessonPrefix + '-%');
    // A real upload may precede the next fixture refresh or replace a sample file.
    const uploadedWork = await tx
      .prepare(
        `SELECT assignment_id,student_id FROM school_submissions
         WHERE assignment_id LIKE ? AND file_id <> (assignment_id || '-' || student_id)`,
      )
      .all(term.lessonPrefix + '-%');
    const uploadedKeys = new Set(
      uploadedWork.map((row) => row.assignment_id + ':' + row.student_id),
    );
    const grades = [];
    const files = [];
    const submissions = [];
    const scoresByStudent = new Map();
    for (const lesson of lessons) {
      if (!lesson.ends_at || Date.parse(lesson.ends_at) > now) continue;
      const lessonDate = campusDate(lesson.ends_at);
      const block = lessonDate <= calendar.weeks[6].end ? 0 : 1;
      for (const student of rosters.get(lesson.group_id) || []) {
        const key = `${student.id}:${lesson.subject_id}`;
        const grade = score(key, lesson.id);
        const pending =
          lesson.assignment_id &&
          !isPastTerm &&
          today < (block === 0 ? calendar.rk1OpensOn : calendar.rk2OpensOn) &&
          Date.parse(lesson.due_at) > now &&
          sample(key + lesson.id, 4) === 0;
        if (!scoresByStudent.has(key)) {
          scoresByStudent.set(key, {
            studentId: student.id,
            groupId: lesson.group_id,
            subjectId: lesson.subject_id,
            grades: [[], []],
          });
        }
        if (!pending) {
          scoresByStudent.get(key).grades[block].push(grade);
          if (lesson.kind !== 'srsp') grades.push([lesson.id, student.id, grade, 'graded']);
        }
        if (!lesson.assignment_id || uploadedKeys.has(lesson.assignment_id + ':' + student.id))
          continue;
        const id = `${lesson.assignment_id}-${student.id}`;
        const content = Buffer.from(
          `${lesson.title}\n${student.name}\n\nВыполнены упражнения к занятию.\n` +
            'Результат проверен на контрольном примере. Исходные данные и вывод приведены в отчёте.\n',
        );
        files.push([id, 'Отчёт.txt', 'text/plain', content, content.length]);
        submissions.push([
          id,
          lesson.assignment_id,
          student.id,
          id,
          pending ? 'submitted' : 'reviewed',
          new Date(Math.min(now, Date.parse(lesson.ends_at) + DAY)).toISOString(),
          pending ? null : grade,
          pending
            ? waitingComment
            : reviewedComments[sample(key + lesson.id, reviewedComments.length)],
        ]);
      }
    }

    await insertBatch(tx, 'school_files', ['id', 'name', 'mime_type', 'contents', 'bytes'], files);
    await insertBatch(
      tx,
      'school_submissions',
      [
        'id',
        'assignment_id',
        'student_id',
        'file_id',
        'status',
        'submitted_at',
        'grade',
        'comment',
      ],
      submissions,
      `ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,grade=EXCLUDED.grade,
        comment=EXCLUDED.comment,version=school_submissions.version+1
        WHERE school_submissions.status='submitted'
          AND school_submissions.version=1 AND EXCLUDED.status='reviewed'`,
    );
    await insertBatch(tx, 'school_grades', ['lesson_id', 'student_id', 'grade', 'status'], grades);

    const periodMarks = [];
    for (const [key, record] of scoresByStudent) {
      const [first, second] = record.grades;
      const rk1 = today >= calendar.rk1OpensOn && first.length ? score(key, 'rk1') : null;
      const rk2 = today >= calendar.rk2OpensOn && second.length ? score(key, 'rk2') : null;
      if (rk1 === null && rk2 === null) continue;
      const sum = (values) => values.reduce((acc, value) => acc + value, 0);
      const r1 = rk1 === null ? null : Math.round((sum(first) / first.length + rk1) * 50);
      const r2 = rk2 === null ? null : Math.round((sum(second) / second.length + rk2) * 50);
      const rd =
        rk1 !== null && rk2 !== null
          ? (sum(first) + sum(second) + rk1 + rk2) / (first.length + second.length + 2)
          : null;
      const exam =
        rd !== null && rd >= 50 && today > calendar.examEndsOn ? score(key, 'exam') * 100 : null;
      periodMarks.push([
        record.groupId,
        record.subjectId,
        record.studentId,
        term.academicYear,
        term.semester,
        rk1 === null ? null : rk1 * 100,
        r1,
        rk2 === null ? null : rk2 * 100,
        r2,
        exam,
      ]);
    }
    await insertBatch(
      tx,
      'school_period_marks',
      [
        'group_id',
        'subject_id',
        'student_id',
        'academic_year',
        'semester',
        'rk1',
        'r1',
        'rk2',
        'r2',
        'exam_score',
      ],
      periodMarks,
      `ON CONFLICT(group_id,subject_id,student_id,academic_year,semester) DO UPDATE SET
        rk1=COALESCE(school_period_marks.rk1,EXCLUDED.rk1),
        r1=COALESCE(school_period_marks.r1,EXCLUDED.r1),
        rk2=COALESCE(school_period_marks.rk2,EXCLUDED.rk2),
        r2=COALESCE(school_period_marks.r2,EXCLUDED.r2),
        exam_score=COALESCE(school_period_marks.exam_score,EXCLUDED.exam_score),
        version=school_period_marks.version+1
        WHERE school_period_marks.rk1 IS NULL AND EXCLUDED.rk1 IS NOT NULL
           OR school_period_marks.rk2 IS NULL AND EXCLUDED.rk2 IS NOT NULL
           OR school_period_marks.exam_score IS NULL AND EXCLUDED.exam_score IS NOT NULL`,
    );
  }
}

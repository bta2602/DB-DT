import { reviewedMean } from './assessment-controls.mjs';
import { finalGradeFor, isPeriodScore } from './final-grade.mjs';
import { campusDate, lessonPeriod } from './lesson-rules.mjs';

/** @returns {'progress'|'scholarship'|'summer'|null} */
export function academicCoachIntent(question) {
  const s = String(question ?? '').toLocaleLowerCase();
  if (/стипенд|шәкіртақы|шақыртақы|scholarship|stipend/.test(s)) return 'scholarship';
  if (
    /летн[а-яё]*\s+семестр|летник|на\s+лето|академическ.{0,5} задолж|пересдач|жазғы (семестр|оқу)|жазға қал|академиялық қарыз|қайта тапсы|summer (term|school|semester)|academic debt|retake/u.test(
      s,
    )
  )
    return 'summer';
  if (
    /подтян|улучш.{0,22}(оцен|успева|балл)|как (я учусь|у меня с (оцен|успеваем))|мои (оцен|балл|результат|долг)|мо[яю] успева|сколько.{0,24}(набрат|получит|балл)|что.{0,16}(пересдат|досдат)|үлгерімім|бағаларым|бағамды|қанша (балл|ұпай)|нені жақсарт|my (grades|marks|results|progress)|improve.{0,22}(marks|grades|scores)|how am i doing|what (should|can) i (improve|work on)|what.{0,16}(score|mark|grade) do i need/iu.test(
      s,
    )
  )
    return 'progress';
  return personalTarget(s) === null ? null : 'progress';
}

function personalTarget(question) {
  const match = String(question || '').match(
    /(?:итог(?:овую оценку|овый балл|овую)?|цель|поднять до|дотянуть до|мақсатым|қорытынды баға|target|final(?: score| grade)?(?: of)?)\s*(?:от|в|на|до|хотя бы|of|at least)?\s*[:—-]?\s*(\d{1,3})(?![\d.,])/iu,
  );
  return match && Number(match[1]) <= 100 ? Number(match[1]) : null;
}

function inTerm(date, term) {
  if (!date) return false;
  const p = lessonPeriod(date);
  return p.academicYear === term.academicYear && p.semester === term.semester;
}

function recordsFor(student, data, now) {
  const today = campusDate(now);
  const term = lessonPeriod(today);
  const sameGroup = (row) => student.groupId != null && row.groupId === student.groupId;
  const samePeriod = (row) =>
    row.academicYear === term.academicYear && row.semester === term.semester;
  const rows = new Map();
  const names = new Map(data.subjects.map((s) => [s.id, s.name]));
  function course(id) {
    if (!names.has(id)) return null;
    if (!rows.has(id))
      rows.set(id, {
        id,
        name: names.get(id),
        scores: [],
        tasks: [],
        pending: 0,
        absent: 0,
        marks: {},
      });
    return rows.get(id);
  }
  for (const plan of data.groupSubjects)
    if (sameGroup(plan) && samePeriod(plan)) course(plan.subjectId);
  for (const m of data.periodMarks) {
    if (m.studentId !== student.id || !sameGroup(m) || !samePeriod(m)) continue;
    const c = course(m.subjectId);
    if (c) c.marks = m;
  }

  const lessons = new Map(data.lessons.filter(sameGroup).map((l) => [l.id, l]));
  const grades = new Map(
    data.grades.filter((g) => g.studentId === student.id).map((g) => [g.lessonId, g]),
  );
  const attendance = new Map(
    data.attendance.filter((a) => a.studentId === student.id).map((a) => [a.lessonId, a.status]),
  );
  const submissions = new Map(
    data.submissions.filter((s) => s.studentId === student.id).map((s) => [s.assignmentId, s]),
  );
  for (const lesson of lessons.values()) {
    if (!inTerm(lesson.date, term)) continue;
    const grade = grades.get(lesson.id);
    const marked = grade?.status === 'graded' && isPeriodScore(grade.grade);
    // An archived class can still contribute an existing journal mark.
    if ((lesson.archivedAt || lesson.status === 'cancelled') && !marked) continue;
    const c = course(lesson.subjectId);
    if (!c || lesson.date > today || (lesson.endsAt && Date.parse(lesson.endsAt) > now)) continue;
    if (marked) c.scores.push({ value: grade.grade, date: lesson.date });
    const absent = grade?.status === 'absent' || attendance.get(lesson.id) === 'absent';
    if (absent) c.absent++;
    if (!marked && !absent && grade?.status !== 'not_required') c.pending++;
  }
  for (const task of data.assignments) {
    if (!sameGroup(task)) continue;
    const deadline = Date.parse(task.dueAt);
    if (!Number.isFinite(deadline)) continue;
    const linked = lessons.get(task.lessonId);
    if (!inTerm(linked?.date || campusDate(deadline), term)) continue;
    const c = course(task.subjectId);
    if (!c) continue;
    const submission = submissions.get(task.id);
    // The bootstrap already merges a linked review into its lesson's grade.
    // Legacy standalone assignments have their own journal cell.
    if (
      !linked &&
      submission?.status === 'reviewed' &&
      isPeriodScore(submission.grade) &&
      Date.parse(submission.submittedAt) <= now
    ) {
      c.scores.push({ value: submission.grade, date: campusDate(submission.submittedAt) });
    }
    if (
      linked?.archivedAt ||
      linked?.status === 'cancelled' ||
      submission?.status === 'submitted' ||
      submission?.status === 'reviewed'
    )
      continue;
    const status =
      submission?.status === 'revision' ? 'revision' : deadline < now ? 'overdue' : 'upcoming';
    c.tasks.push({ title: task.title, status, deadline });
  }
  for (const c of rows.values()) {
    c.average = reviewedMean(c.scores.map((s) => s.value));
    c.tasks.sort((a, b) => {
      const priority = { revision: 0, overdue: 1, upcoming: 2 };
      return (
        priority[a.status] - priority[b.status] ||
        (a.status === 'overdue' ? b.deadline - a.deadline : a.deadline - b.deadline)
      );
    });
  }
  return { term, courses: [...rows.values()] };
}

function priorityScore(c) {
  if (isPeriodScore(c.marks.examScore) && c.marks.examScore < 50) return c.marks.examScore;
  return (
    c.marks.finalGrade ??
    reviewedMean([c.marks.r1, c.marks.r2].filter(isPeriodScore)) ??
    c.average ??
    Infinity
  );
}

function orderedCourses(courses, question) {
  const query = String(question || '')
    .toLocaleLowerCase()
    .replace(/ё/g, 'е');
  function mentioned(c) {
    return c.name
      .toLocaleLowerCase()
      .replace(/ё/g, 'е')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 4 && query.includes(w.slice(0, Math.max(4, w.length - 2)))).length;
  }
  return [...courses].sort(
    (a, b) =>
      mentioned(b) - mentioned(a) ||
      priorityScore(a) - priorityScore(b) ||
      Number(!!b.tasks[0]) - Number(!!a.tasks[0]) ||
      a.name.localeCompare(b.name),
  );
}

const texts = {
  ru: {
    term: (y, s) => 'Семестр ' + s + ' · ' + y + '/' + (y + 1),
    empty:
      'За этот семестр в вашем журнале пока нет предметов с данными. Проверьте зачисление в группу и учебный план.',
    current: (avg, n) =>
      'Средний по выставленным оценкам — ' + avg + ' из 100 (оценок: ' + n + ').',
    noScores: 'За занятия и работы в журнале пока нет числовых оценок.',
    pending: (n) =>
      'Прошедшие занятия без отметки: ' +
      n +
      '. Уточните у преподавателя, какие из них оцениваются.',
    absent: (n) =>
      'В журнале отмечены пропуски: ' + n + '. Уточните порядок отработки у преподавателя.',
    weakest: (score, date) =>
      'Найдите в журнале оценку ' + score + ' за ' + date + ' и разберите ошибки с преподавателем.',
    emptyStep: 'Уточните у преподавателя, за какое ближайшее занятие можно получить оценку.',
    overdue: (title, date) =>
      'По работе «' +
      title +
      '» срок был ' +
      date +
      ', отправки нет. Спросите, можно ли ещё сдать работу.',
    revision: (title) =>
      'Работа «' +
      title +
      '» возвращена на доработку. Откройте комментарий преподавателя и исправьте указанные пункты.',
    upcoming: (title, date) =>
      'Ближайшая несданная работа — «' +
      title +
      '», срок ' +
      date +
      '. Сверьтесь с условиями и приложите ответ в карточке задания.',
    scholarship:
      'Для обычной государственной стипендии после сессии по госзаказу нужны «хорошо» или «отлично» по всем предметам. По общей шкале AIU «хорошо» начинается с 70. Первый академический период и отдельные категории имеют особые правила. Статус финансирования уточните в деканате.',
    summer:
      'В AIU студенты невыпускных курсов могут закрывать задолженность в летнем семестре. Текущий средний сам по себе не определяет направление. Возможность пересдачи и сроки подтвердит деканат.',
    passed: (n, total, target) =>
      'Предметы с уже выставленным итогом от ' + target + ': ' + n + ' из ' + total + '.',
    waitingFinals: (n) => 'Ещё без итоговой оценки: ' + n + '.',
    compare: (items) =>
      'Для сравнения, средние по другим предметам за занятия и работы: ' + items + '.',
    final: (score) => 'Выставленный итог по предмету — ' + score + '.',
    examFailed: (score) =>
      'За экзамен выставлено ' +
      score +
      ' из 100. В портале минимум для расчёта итога — 50. Уточните в деканате вариант пересдачи.',
    ratings: (a, b) => 'Р1 — ' + a + ', Р2 — ' + b + '.',
    missing: 'Нужны оба рейтинга, чтобы рассчитать требуемый балл экзамена.',
    aim: (target, min) =>
      'При допуске к экзамену для итога от ' +
      target +
      ' нужен экзамен не ниже ' +
      min +
      ' из 100 (в целых баллах).',
    impossible: (target, max) =>
      'Даже при 100 за экзамен расчёт даёт ' +
      max +
      '; цель ' +
      target +
      ' с этими рейтингами недостижима.',
    tasks: 'Открыть задания',
    journal: 'Открыть калькулятор и журнал',
  },
  kk: {
    term: (y, s) => s + '-семестр · ' + y + '/' + (y + 1),
    empty:
      'Осы семестр үшін журналда пәндер туралы дерек әзірге жоқ. Топқа тіркелгеніңізді және оқу жоспарын тексеріңіз.',
    current: (avg, n) => 'Қойылған ' + n + ' бағаның орташа балы — ' + avg + '/100.',
    noScores: 'Сабақтар мен жұмыстарға журналда әзірге сандық баға қойылмаған.',
    pending: (n) =>
      'Бағасы белгіленбеген өткен сабақ саны — ' +
      n +
      '. Қай сабақ бағаланатынын оқытушыдан сұраңыз.',
    absent: (n) =>
      'Журналда белгіленген босатылған сабақ саны — ' +
      n +
      '. Өтеу тәртібін оқытушыдан нақтылаңыз.',
    weakest: (score, date) =>
      'Журналдан ' + date + ' күнгі ' + score + ' балды тауып, қателерді оқытушымен талдаңыз.',
    emptyStep: 'Келесі қай сабақта баға алуға болатынын оқытушыдан сұраңыз.',
    overdue: (title, date) =>
      '«' +
      title +
      '» жұмысының мерзімі ' +
      date +
      ' күні өтті, тапсырылған жұмыс жоқ. Кеш тапсыруға болатынын оқытушыдан сұраңыз.',
    revision: (title) =>
      '«' +
      title +
      '» жұмысы түзетуге қайтарылды. Оқытушының пікірін ашып, көрсетілген тұстарын түзетіңіз.',
    upcoming: (title, date) =>
      'Келесі тапсырылмаған жұмыс — «' +
      title +
      '», мерзімі ' +
      date +
      '. Шарттарын тексеріп, жауабыңызды тапсырмаға тіркеңіз.',
    scholarship:
      'Жалпы ереже бойынша мемлекеттік тапсырыспен оқитын студенттің сессиядағы барлық бағасы «жақсы» немесе «өте жақсы» болса, келесі кезеңге мемлекеттік шәкіртақы тағайындалады. AIU жалпы шкаласында «жақсы» 70 балдан басталады. Алғашқы кезеңге және кейбір санаттарға бөлек ережелер қолданылады. Қаржыландыру мәртебесін деканаттан нақтылаңыз.',
    summer:
      'AIU-да бітіруші курстан басқа студенттер академиялық қарызын жазғы семестрде өтей алады. Жазғы семестрге жіберу тек ағымдағы орташа балға байланысты емес. Қайта тапсыру мүмкіндігі мен мерзімін деканаттан нақтылаңыз.',
    passed: (n, total, target) =>
      'Қорытындысы кемінде ' + target + ' балл болған пәндер: ' + n + ' / ' + total + '.',
    waitingFinals: (n) => 'Қорытынды бағасы әлі қойылмаған пәндер саны — ' + n + '.',
    compare: (items) => 'Басқа пәндер бойынша сабақтар мен жұмыстардың орташа балы: ' + items + '.',
    final: (v) => 'Пән бойынша қойылған қорытынды баға — ' + v + '.',
    examFailed: (v) =>
      'Емтихан бағасы — ' +
      v +
      '/100. Порталда қорытынды бағаны есептеу үшін емтиханнан кемінде 50 балл керек. Қайта тапсыру тәртібін деканаттан нақтылаңыз.',
    ratings: (a, b) => 'Р1 — ' + a + ', Р2 — ' + b + '.',
    missing: 'Емтиханда қанша балл керек екенін есептеу үшін екі рейтинг те қажет.',
    aim: (target, min) =>
      'Емтиханға жіберілген жағдайда қорытынды баға кемінде ' +
      target +
      ' болуы үшін емтиханнан кемінде ' +
      min +
      '/100 бүтін балл қажет.',
    impossible: (target, max) =>
      'Емтиханнан 100 алсаңыз да, қорытынды ' +
      max +
      ' болады. Осы рейтингтермен ' +
      target +
      ' балға жету мүмкін емес.',
    tasks: 'Тапсырмаларды ашу',
    journal: 'Калькулятор мен журналды ашу',
  },
  en: {
    term: (y, s) => 'Semester ' + s + ' · ' + y + '/' + (y + 1),
    empty:
      'No subjects with records appear in your journal this semester. Check your group enrollment and curriculum.',
    current: (avg, n) => 'Your average across ' + n + ' recorded marks is ' + avg + '/100.',
    noScores: 'No numeric marks have been recorded for classes or coursework yet.',
    pending: (n) =>
      'Past classes without a mark: ' + n + '. Check with your instructor which are assessed.',
    absent: (n) => 'Recorded absences: ' + n + '. Ask your instructor how to make up the classes.',
    weakest: (v, d) =>
      'Open the ' +
      v +
      ' mark from ' +
      d +
      ' in your journal and review the mistakes with your instructor.',
    emptyStep: 'Ask your instructor which upcoming class is the next opportunity to earn a mark.',
    overdue: (t, d) =>
      '“' +
      t +
      '” was due ' +
      d +
      ' and has no submission. Ask whether a late submission is possible.',
    revision: (t) =>
      '“' +
      t +
      '” was returned for revision. Review your instructor’s comments and address the requested changes.',
    upcoming: (t, d) =>
      'Your next unsubmitted task is “' +
      t +
      '”, due ' +
      d +
      '. Check the instructions and upload your response on the task page.',
    scholarship:
      'For an ordinary state scholarship after the session, state-funded students generally need good or excellent session results in every subject. On AIU’s general scale, good starts at 70. The first academic period and certain categories have special rules. Confirm your funding status with the dean’s office.',
    summer:
      'At AIU, students outside the graduating year may clear academic debts in a summer semester. A running average alone does not determine summer enrollment. Ask the dean’s office about resit options and dates.',
    passed: (n, total, t) =>
      'Courses with a recorded final of at least ' + t + ': ' + n + ' of ' + total + '.',
    waitingFinals: (n) => 'Courses still awaiting a final mark: ' + n + '.',
    compare: (items) =>
      'For comparison, class and coursework averages in other subjects: ' + items + '.',
    final: (v) => 'Your recorded final in this course is ' + v + '.',
    examFailed: (v) =>
      'Your recorded exam mark is ' +
      v +
      '/100. The portal requires at least 50 on the exam to calculate a final. Ask the dean’s office about your resit options.',
    ratings: (a, b) => 'R1 is ' + a + ' and R2 is ' + b + '.',
    missing: 'Both ratings are needed to calculate the required exam score.',
    aim: (target, min) =>
      'If admitted to the exam, you need at least ' +
      min +
      '/100 on it (in whole points) for a final of ' +
      target +
      ' or higher.',
    impossible: (target, max) =>
      'Even with 100 on the exam, the calculated final is ' +
      max +
      '. A target of ' +
      target +
      ' is out of reach with these ratings.',
    tasks: 'Open tasks',
    journal: 'Open calculator and journal',
  },
};

export function academicCoachAdvice(
  student,
  data,
  locale,
  intent,
  question = '',
  now = Date.now(),
) {
  if (
    !student ||
    student.role !== 'student' ||
    !['scholarship', 'summer', 'progress'].includes(intent)
  )
    return null;
  const copy = texts[locale] || texts.ru;
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const score = (s) => (s == null ? '—' : format.format(s));
  const date = (iso) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      timeZone: 'Asia/Almaty',
    }).format(new Date(iso));
  const { term, courses } = recordsFor(student, data, now);
  const [c, ...others] = orderedCourses(courses, question);
  const lines = [copy.term(term.academicYear, term.semester)];
  const scholarship = intent === 'scholarship';
  const summer = intent === 'summer';
  if (scholarship || summer) lines.push(copy[intent]);
  let taskLink = false;
  if (!c) lines.push(copy.empty);
  else {
    lines.push(
      c.name +
        ' · ' +
        (c.average == null ? copy.noScores : copy.current(score(c.average), c.scores.length)),
    );
    if (c.absent) lines.push(copy.absent(c.absent));
    if (c.pending) lines.push(copy.pending(c.pending));
    const m = c.marks;
    const target = scholarship ? 70 : summer ? 50 : personalTarget(question);
    if (scholarship || summer) {
      const reached = courses.filter(
        (s) => s.marks.finalGrade != null && s.marks.finalGrade >= target,
      );
      const pending = courses.filter(
        (s) =>
          s.marks.finalGrade == null &&
          !(isPeriodScore(s.marks.examScore) && s.marks.examScore < 50),
      );
      lines.push(
        [
          copy.passed(reached.length, courses.length, target),
          pending.length ? copy.waitingFinals(pending.length) : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    }
    const examFailed = isPeriodScore(m.examScore) && m.examScore < 50;
    if (examFailed) lines.push(copy.examFailed(score(m.examScore)));
    else if (m.finalGrade != null) lines.push(copy.final(score(m.finalGrade)));
    else if (target != null) {
      lines.push(copy.ratings(score(m.r1), score(m.r2)));
      if (isPeriodScore(m.r1) && isPeriodScore(m.r2) && m.examScore == null) {
        // Apply the journal formula, including its components' minimum scores.
        const possible = Array.from({ length: 101 }, (_, examScore) =>
          finalGradeFor({ ...m, examScore }),
        );
        const min = possible.findIndex((result) => result != null && result >= target);
        lines.push(
          min >= 0 ? copy.aim(target, min) : copy.impossible(target, score(possible[100])),
        );
      } else if (!isPeriodScore(m.r1) || !isPeriodScore(m.r2)) lines.push(copy.missing);
    }
    const task = c.tasks[0];
    if (task) {
      lines.push(copy[task.status](task.title, date(task.deadline)));
      taskLink = true;
    } else if (c.scores.length && m.finalGrade == null && !examFailed) {
      const low = c.scores.reduce((a, b) => (a.value <= b.value ? a : b));
      lines.push(copy.weakest(score(low.value), date(low.date)));
    } else if (m.finalGrade == null && !examFailed && !c.absent && !c.pending)
      lines.push(copy.emptyStep);
    if (intent === 'progress') {
      const comparison = others
        .filter((other) => other.average != null)
        .slice(0, 2)
        .map((other) => other.name + ' — ' + score(other.average));
      if (comparison.length) lines.push(copy.compare(comparison.join(', ')));
    }
  }
  return {
    text: lines.join('\n\n'),
    link: taskLink
      ? { path: '/tasks', title: copy.tasks }
      : { path: '/subjects?tools=grades', title: copy.journal },
  };
}

/** Called only on the server with the authenticated student's ID. No provider receives school records. */
export async function academicCoachForStudent(studentId, locale, intent, question = '') {
  if (!intent) return null;
  const { bootstrapFor } = await import('./auth-store.mjs');
  const data = await bootstrapFor({ id: studentId }, { requireStudent: true });
  const student = data.users.find((u) => u.id === studentId && u.role === 'student');
  return academicCoachAdvice(student, data, locale, intent, question);
}

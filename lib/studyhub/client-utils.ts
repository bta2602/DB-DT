import type { Bootstrap, Grade, Lesson, Role } from './api-contract';

export const TIME_ZONE = 'Asia/Qyzylorda';
export const roles: Record<Role, string> = {
  student: 'Студент',
  teacher: 'Преподаватель',
  admin: 'Администратор',
  dean: 'Декан',
};

type MenuEntry = [section: string, icon: string];
const teachingMenu: MenuEntry[] = [
  ['today', 'home'],
  ['journal', 'book'],
  ['review', 'tasks'],
  ['assignments', 'file'],
  ['schedule', 'calendar'],
  ['statistics', 'chart'],
  ['grade-requests', 'edit'],
];

const menus: Record<Role, MenuEntry[]> = {
  teacher: teachingMenu,
  dean: teachingMenu,
  admin: [
    ['overview', 'grid'],
    ['statistics', 'chart'],
    ['schedule', 'calendar'],
    ['rooms', 'building'],
    ['people', 'users'],
    ['academic', 'book'],
    ['grade-requests', 'edit'],
  ],
  student: [
    ['today', 'home'],
    ['schedule', 'calendar'],
    ['subjects', 'book'],
    ['gradeTools', 'math'],
    ['tasks', 'tasks'],
    ['documents', 'file'],
  ],
};

export function isAwaitingGroup(role?: Role, groupId?: string | null) {
  return role === 'student' && !groupId;
}

export function workspaceMenu(role: Role, groupId?: string | null): MenuEntry[] {
  return isAwaitingGroup(role, groupId) ? [['welcome', 'building']] : menus[role];
}

export function canOpenSection(section: string, menu: MenuEntry[]) {
  return section === 'profile' || section === 'support' || menu.some(([item]) => item === section);
}

export function homeSection(role?: Role, groupId?: string | null) {
  if (isAwaitingGroup(role, groupId)) return 'welcome';
  if (role === 'admin') return 'overview';
  if (role === 'dean') return 'schedule';
  return 'today';
}

export const statusNames: Record<string, string> = {
  submitted: 'На проверке',
  reviewed: 'Проверено',
  revision: 'На доработке',
  missing: 'Не сдано',
  current: 'Сейчас',
  upcoming: 'Предстоит',
  finished: 'Завершено',
  cancelled: 'Отменено',
  selfStudy: 'СРСП',
};
export const initials = (name = '') =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('');
// Создаём форматтеры один раз, а не заново для каждой ячейки расписания.
const keyFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const localeTags = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-GB' };
const dateFormatters = Object.fromEntries(
  Object.entries(localeTags)
    .filter(([locale]) => locale !== 'kk')
    .map(([locale, tag]) => [
      locale,
      new Intl.DateTimeFormat(tag, {
        timeZone: TIME_ZONE,
        day: 'numeric',
        month: 'long',
      }),
    ]),
);
// Some browsers lack Kazakh month names in ICU and display “M10”. Keep the
// standard CLDR names here and use numeric date parts in the college time zone.
const kazakhMonths = [
  'қаңтар',
  'ақпан',
  'наурыз',
  'сәуір',
  'мамыр',
  'маусым',
  'шілде',
  'тамыз',
  'қыркүйек',
  'қазан',
  'қараша',
  'желтоқсан',
];
const kazakhWeekdays = {
  short: ['жс', 'дс', 'сс', 'ср', 'бс', 'жм', 'сб'],
  long: ['жексенбі', 'дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі'],
};
const weekdayFormatters = Object.fromEntries(
  Object.entries(localeTags)
    .filter(([locale]) => locale !== 'kk')
    .map(([locale, tag]) => [
      locale,
      {
        short: new Intl.DateTimeFormat(tag, { weekday: 'short', timeZone: 'UTC' }),
        long: new Intl.DateTimeFormat(tag, { weekday: 'long', timeZone: 'UTC' }),
      },
    ]),
);

/** Format a campus calendar date (YYYY-MM-DD) independently of the device time zone. */
export function formatWeekday(
  day: string,
  locale: keyof typeof localeTags,
  width: 'short' | 'long' = 'short',
): string {
  const date = new Date(`${day}T12:00:00Z`);
  return locale === 'kk'
    ? kazakhWeekdays[width][date.getUTCDay()]
    : weekdayFormatters[locale][width].format(date);
}

const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
export const dateKey = (date: Date | string = new Date()) => keyFormatter.format(new Date(date));
const fullDateFormatters = Object.fromEntries(
  ['ru', 'en'].map((locale) => [
    locale,
    {
      long: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: TIME_ZONE }),
      medium: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: TIME_ZONE }),
    },
  ]),
);

/** Calendar dates keep their day; timestamps are shown on the campus calendar. */
export function formatFullDate(
  value: string,
  locale: keyof typeof localeTags,
  style: 'medium' | 'long' = 'medium',
) {
  const date = new Date(value.length === 10 ? value + 'T12:00:00+05:00' : value);
  if (locale === 'kk') {
    const day = dateKey(date);
    return day.slice(0, 4) + ' ж. ' + formatDate(day, locale);
  }
  return fullDateFormatters[locale][style].format(date);
}

export function formatDate(value?: string | null, locale: keyof typeof localeTags = 'ru') {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? value + 'T12:00:00+05:00' : value);
  if (locale === 'kk') {
    const parts = keyFormatter.formatToParts(date);
    const day = Number(parts.find((part) => part.type === 'day')?.value);
    const month = Number(parts.find((part) => part.type === 'month')?.value);
    return `${day} ${kazakhMonths[month - 1]}`;
  }
  return dateFormatters[locale].format(date);
}
export const formatTime = (value?: string | null) =>
  value ? timeFormatter.format(new Date(value)) : '—';
export function lessonDay(lesson: Pick<Lesson, 'date' | 'startsAt'>) {
  return lesson.date || (lesson.startsAt ? dateKey(lesson.startsAt) : '');
}
export function isVisibleLesson(lesson: Pick<Lesson, 'archivedAt'>) {
  return !lesson.archivedAt;
}
/** Independent work follows the practice date and has no meeting time or location. */
export function lessonSchedule(lesson: Lesson, lessons: Lesson[]) {
  if (lesson.kind === 'srsp') {
    const practice = lessons.find((item) => item.id === lesson.practiceId);
    return {
      startsAt: null,
      endsAt: null,
      roomId: null,
      slotId: null,
      date: lessonDay(practice || lesson),
    };
  }
  return {
    startsAt: lesson.startsAt,
    endsAt: lesson.endsAt,
    roomId: lesson.roomId,
    slotId: lesson.slotId,
    date: lessonDay(lesson),
  };
}
/** Sort timetable rows by displayed time, keeping each practice and its СРСП together. */
export function lessonSortKey(lesson: Lesson, lessons: Lesson[] = []) {
  const practice = lesson.kind === 'srsp' && lessons.find((item) => item.id === lesson.practiceId);
  const schedule = practice || lesson;
  const time = schedule.startsAt || `${schedule.date}T23:59:59+05:00`;
  const practiceId = lesson.kind === 'srsp' ? lesson.practiceId || lesson.id : lesson.id;
  return `${time}:${practiceId}:${lesson.kind === 'srsp' ? 1 : 0}:${lesson.id}`;
}
export function lessonKindLabel(kind: string) {
  return (
    ({ lecture: 'Лекция', practice: 'Практика', srsp: 'СРСП' } as Record<string, string>)[kind] ||
    kind
  );
}
export function average(values: (number | string | null | undefined)[]) {
  const marks = values
    .filter(
      (value) =>
        value !== null &&
        value !== undefined &&
        (typeof value !== 'string' || value.trim() !== '') &&
        Number.isInteger(Number(value)) &&
        Number(value) >= 0 &&
        Number(value) <= 100,
    )
    .map(Number);
  return marks.length ? marks.reduce((a, b) => a + b, 0) / marks.length : null;
}
export function numericGrade(record?: Pick<Grade, 'grade' | 'status'>) {
  return record?.status === 'graded' ? record.grade : null;
}
export function gradeLabel(record?: Pick<Grade, 'grade' | 'status'>) {
  if (record?.status === 'absent') return 'Н';
  if (record?.status === 'not_required') return 'н.п.';
  return numericGrade(record) ?? '—';
}
export function lessonStatus(
  lesson: Pick<Lesson, 'status' | 'startsAt' | 'endsAt'>,
  now = Date.now(),
) {
  if (lesson.status === 'cancelled') return 'cancelled';
  if (!lesson.startsAt || !lesson.endsAt) return 'selfStudy';
  if (+new Date(lesson.endsAt) <= now) return 'finished';
  return +new Date(lesson.startsAt) <= now ? 'current' : 'upcoming';
}
export function lessonConflicts(
  candidate: Partial<Lesson> & Pick<Lesson, 'startsAt' | 'endsAt'>,
  lessons: Lesson[],
) {
  if (
    candidate.archivedAt ||
    candidate.status === 'cancelled' ||
    !candidate.startsAt ||
    !candidate.endsAt
  )
    return [];
  const startsAt = candidate.startsAt;
  const endsAt = candidate.endsAt;
  return lessons.filter(
    (lesson) =>
      lesson.id !== candidate.id &&
      !lesson.archivedAt &&
      lesson.status !== 'cancelled' &&
      lesson.startsAt !== null &&
      lesson.endsAt !== null &&
      +new Date(lesson.startsAt) < +new Date(endsAt) &&
      +new Date(startsAt) < +new Date(lesson.endsAt) &&
      (['groupId', 'teacherId', 'roomId'] as const).some(
        (key) => lesson[key] && candidate[key] && lesson[key] === candidate[key],
      ),
  );
}
export function emptyData(): Bootstrap {
  return {
    users: [],
    groups: [],
    subjects: [],
    rooms: [],
    teachingAssignments: [],
    teacherSubjects: [],
    teacherLanguages: [],
    groupSubjects: [],
    lessons: [],
    assignments: [],
    submissions: [],
    grades: [],
    periodMarks: [],
    attendance: [],
    materials: [],
    announcements: [],
  };
}

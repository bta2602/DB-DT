import type { Bootstrap, Lesson, User } from './api-contract';
import { isInstructorRole } from './roles.mjs';
import { cohortId, cohortOptions } from './group-cohorts.mjs';

export type ScheduleFilters = {
  group: string;
  teacher: string;
  subject: string;
  room: string;
  building?: string;
  kind: string;
  mode: 'day' | 'week';
};

export const emptyScheduleFilters: ScheduleFilters = {
  group: '',
  teacher: '',
  subject: '',
  room: '',
  kind: '',
  mode: 'week',
};

export function isScheduleFilters(value: unknown): value is ScheduleFilters {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    ['group', 'teacher', 'subject', 'room', 'kind'].every(
      (key) => typeof record[key] === 'string',
    ) &&
    (record.building === undefined || typeof record.building === 'string') &&
    (record.mode === 'day' || record.mode === 'week')
  );
}

/** Scope records before applying any optional user-selected filter. */
export type DeanScheduleView = 'mine' | 'school';

export function isTimetableLesson(lesson: Pick<Lesson, 'archivedAt' | 'kind'>) {
  return !lesson.archivedAt && lesson.kind !== 'srsp' && lesson.kind !== 'СРСП';
}

export function scheduleScope(
  data: Bootstrap,
  user: User | null,
  view: DeanScheduleView = 'school',
) {
  const schoolWide = user?.role === 'admin';
  const schoolGroups = new Set(
    data.groups.filter((group) => group.inDeanSchool).map((group) => group.id),
  );
  const deanSees = (record: { teacherId: string; groupId: string }) =>
    view === 'mine' ? record.teacherId === user?.id : schoolGroups.has(record.groupId);
  const lessons = data.lessons.filter((lesson) => {
    if (!isTimetableLesson(lesson)) return false;
    if (schoolWide) return true;
    if (user?.role === 'dean') return deanSees(lesson);
    if (user?.role === 'teacher') return lesson.teacherId === user.id;
    return Boolean(user?.groupId && lesson.groupId === user.groupId);
  });
  const assignments = data.teachingAssignments.filter((item) => {
    if (schoolWide) return true;
    if (user?.role === 'dean') return deanSees(item);
    if (user?.role === 'teacher') return item.teacherId === user.id;
    return Boolean(user?.groupId && item.groupId === user.groupId);
  });
  const groupIds = new Set([...lessons, ...assignments].map((item) => item.groupId));
  const subjectIds = new Set([...lessons, ...assignments].map((item) => item.subjectId));
  const teacherIds = new Set([...lessons, ...assignments].map((item) => item.teacherId));
  const roomIds = new Set(lessons.map((item) => item.roomId));
  const rooms = data.rooms.filter((item) => schoolWide || roomIds.has(item.id));
  const visibleGroups = data.groups.filter(
    (item) =>
      schoolWide ||
      groupIds.has(item.id) ||
      (user?.role === 'dean' && view === 'school' && schoolGroups.has(item.id)),
  );
  return {
    lessons,
    groups: cohortOptions(visibleGroups),
    groupCohorts: new Map(visibleGroups.map((group) => [group.id, cohortId(group)])),
    subjects: data.subjects.filter((item) => schoolWide || subjectIds.has(item.id)),
    teachers: data.users.filter(
      (item) => isInstructorRole(item.role) && (schoolWide || teacherIds.has(item.id)),
    ),
    rooms,
    roomBuildings: new Map(rooms.map((room) => [room.id, room.buildingId])),
    kinds: [...new Set(lessons.map((item) => item.kind))].sort(),
  };
}

export function normalizeScheduleFilters(
  value: ScheduleFilters,
  scope: ReturnType<typeof scheduleScope>,
  user: User | null,
): ScheduleFilters {
  const available = (items: { id: string }[], id: string) =>
    items.some((item) => item.id === id) ? id : '';
  const building =
    value.building && scope.rooms.some((room) => room.buildingId === value.building)
      ? value.building
      : '';
  return {
    group:
      user?.role === 'student'
        ? ''
        : available(scope.groups, scope.groupCohorts.get(value.group) ?? value.group),
    teacher: user?.role === 'teacher' ? '' : available(scope.teachers, value.teacher),
    subject: available(scope.subjects, value.subject),
    ...(building ? { building } : {}),
    room: available(
      building ? scope.rooms.filter((room) => room.buildingId === building) : scope.rooms,
      value.room,
    ),
    kind: scope.kinds.includes(value.kind) ? value.kind : '',
    mode: value.mode,
  };
}

export function matchesScheduleFilters(
  lesson: Lesson,
  filters: ScheduleFilters,
  buildings: ReadonlyMap<string, string | null | undefined> = new Map(),
  groupCohorts: ReadonlyMap<string, string> = new Map(),
) {
  const roomId = lesson.kind === 'srsp' ? null : lesson.roomId;
  return (
    (!filters.group || (groupCohorts.get(lesson.groupId) ?? lesson.groupId) === filters.group) &&
    (!filters.teacher || lesson.teacherId === filters.teacher) &&
    (!filters.subject || lesson.subjectId === filters.subject) &&
    (!filters.building || (!!roomId && buildings.get(roomId) === filters.building)) &&
    (!filters.room || roomId === filters.room) &&
    (!filters.kind || lesson.kind === filters.kind)
  );
}

export const scheduleFilterLabels = {
  ru: {
    allTeachers: 'Все преподаватели',
    allRooms: 'Все аудитории',
    allSubjects: 'Все предметы',
    allKinds: 'Все типы',
    reset: 'Сбросить фильтры',
    results: 'Найдено занятий',
    occupiedRooms: 'Аудиторий на выбранных занятиях',
    previous: 'Назад',
    next: 'Вперёд',
    allCourses: 'Все курсы',
    allOccupancy: 'Любая занятость',
    busy: 'Занята сейчас',
    occupancy: 'Занятость',
    found: 'Найдено записей',
    storageError: 'Не удалось сохранить фильтры в браузере. Они действуют до закрытия страницы.',
    lecture: 'Лекция',
    practice: 'Практика',
    srsp: 'СРСП',
  },
  kk: {
    allTeachers: 'Барлық оқытушылар',
    allRooms: 'Барлық аудиториялар',
    allSubjects: 'Барлық пәндер',
    allKinds: 'Барлық түрлер',
    reset: 'Сүзгілерді тазарту',
    results: 'Табылған сабақтар',
    occupiedRooms: 'Таңдалған сабақтардың аудиториялары',
    previous: 'Артқа',
    next: 'Алға',
    allCourses: 'Барлық курстар',
    allOccupancy: 'Кез келген күй',
    busy: 'Қазір бос емес',
    occupancy: 'Бос болуы',
    found: 'Табылған жазбалар',
    storageError: 'Сүзгілер браузерде сақталмады. Олар бет жабылғанға дейін қолданылады.',
    lecture: 'Дәріс',
    practice: 'Практика',
    srsp: 'ОСӨЖ',
  },
  en: {
    allTeachers: 'All teachers',
    allRooms: 'All rooms',
    allSubjects: 'All subjects',
    allKinds: 'All types',
    reset: 'Reset filters',
    results: 'Lessons found',
    occupiedRooms: 'Rooms used by selected lessons',
    previous: 'Previous',
    next: 'Next',
    allCourses: 'All years',
    allOccupancy: 'Any occupancy',
    busy: 'Occupied now',
    occupancy: 'Occupancy',
    found: 'Records found',
    storageError: 'Filters could not be saved in this browser. They apply until the page closes.',
    lecture: 'Lecture',
    practice: 'Practice',
    srsp: 'Guided independent study',
  },
};

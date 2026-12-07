/**
 * Контракт подключения интерфейса StudyHUB к серверу.
 * Этот файл описывает данные и маршруты API.
 */

import type { studyProgramPrefixes } from './study-programs.mjs';

export type Id = string;

export type Role = 'student' | 'teacher' | 'dean' | 'admin';
export type AccountMode = 'student' | 'teacher' | 'admin';
export type LessonKind = 'lecture' | 'practice' | 'srsp';
export type LessonSlotId = `p${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`;
export type TeachingLanguage = 'kk' | 'ru';
export type RoomType = 'computer' | 'lecture' | 'laboratory' | 'ordinary';

/** Целое число от 0 до 100; диапазон проверяет сервер. */
export type Mark = number;

export type GradeStatus = 'graded' | 'not_required' | 'absent' | 'unmarked';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export type OwnProfile = {
  birthDate: string | null;
  teaching?: { schoolNames: string[]; groupCount: number; subjectCount: number };
};

export type IdentityValues = Pick<OwnProfile, 'birthDate'> & {
  familyName: string;
  givenName: string;
  patronymic: string;
};

export type IdentityCorrection = {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  previous: IdentityValues;
  proposed: IdentityValues;
  submittedAt: string;
  reviewedAt: string | null;
  comment: string;
};

export type IdentityInboxItem = IdentityCorrection & {
  name: string;
  email: string;
  canReview: boolean;
};

export type User = {
  id: Id;
  name: string;
  familyName?: string | null;
  givenName?: string | null;
  patronymic?: string | null;
  photoId?: string;
  subgroup?: number;
  email: string;
  role: Role;
  groupId: Id | null;
  version: number;
};

export type Group = {
  id: Id;
  /** Shared official group for independently taught historical streams. */
  cohortId?: Id;
  subgroupNumbers?: number[];
  inDeanSchool?: boolean;
  schoolId?: Id | null;
  schoolName?: string | null;
  officialProgramCode?: string | null;
  name: string;
  course: number;
  curatorId: Id | null;
  program?: keyof typeof studyProgramPrefixes | null;
  intakeYear?: number | null;
  admissionTrack?: 'school' | 'college';
  sectionNo?: number;
  language?: TeachingLanguage | null;
  version: number;
};

export type Subject = {
  id: Id;
  name: string;
  version: number;
};

export type Room = {
  id: Id;
  name: string;
  buildingId?: Id | null;
  buildingName?: string | null;
  buildingAddress?: string | null;
  inDeanBuilding?: boolean | number;
  capacity: number | null;
  number?: string | null;
  floor?: number | null;
  type?: RoomType | null;
  version: number;
};

export type TeachingAssignment = {
  teacherId: Id;
  groupId: Id;
  subjectId: Id;
};

export type TeacherSubject = { teacherId: Id; subjectId: Id };
export type TeacherLanguage = { teacherId: Id; language: TeachingLanguage };
export type GroupSubject = {
  groupId: Id;
  subjectId: Id;
  academicYear: number;
  semester: 1 | 2;
};

export type TeacherSubjectsInput = { teacherId: Id; subjectIds: Id[] };
export type TeacherLanguagesInput = { teacherId: Id; languages: TeachingLanguage[] };
export type GroupSubjectsInput = {
  groupId: Id;
  academicYear: number;
  semester: 1 | 2;
  subjectIds: Id[];
};
export type TeachingAssignmentInput = TeachingAssignment & { date?: string };

export type Lesson = {
  id: Id;
  groupId: Id;
  subjectId: Id;
  teacherId: Id;
  roomId: Id | null;
  startsAt: string | null;
  endsAt: string | null;
  practiceId: Id | null;
  slotId: LessonSlotId | null;
  /** Calendar date in UTC+5; derived from the practice for СРСП. */
  date: string;
  /** Legacy records retain their original display label. New writes use LessonKind. */
  kind: string;
  status: 'scheduled' | 'cancelled';
  /** Hidden from the timetable; linked grades, assignments and submissions are retained. */
  archivedAt?: string | null;
  note: string;
  version: number;
  attendanceVersion: number;
};

export type Assignment = {
  id: Id;
  subjectId: Id;
  groupId: Id;
  teacherId: Id;
  lessonId: Id | null;
  title: string;
  type: string;
  description: string;
  steps: string[];
  dueAt: string;
  attachment?: StoredFile | null;
  version: number;
};

export type StoredFile = {
  id: Id;
  name: string;
  mimeType: string;
  bytes: number;
};

export type Submission = {
  id: Id;
  assignmentId: Id;
  studentId: Id;
  status: 'submitted' | 'reviewed' | 'revision';
  submittedAt: string;
  file: StoredFile;
  grade: Mark | null;
  comment: string;
  version: number;
};

/**
 * После снятия оценки запись остаётся:
 * grade = null, status = unmarked, version содержит актуальную версию.
 */
export type Grade = {
  lessonId: Id;
  studentId: Id;
  grade: Mark | null;
  status: GradeStatus;
  version: number;
};

/** Entered checkpoint marks, ratings and exam score with a calculated semester result. */
export type PeriodMarks = {
  groupId: Id;
  subjectId: Id;
  studentId: Id;
  academicYear: number;
  semester: 1 | 2;
  rk1: number | null;
  r1: number | null;
  rk2: number | null;
  r2: number | null;
  examScore: number | null;
  readonly finalGrade: number | null;
  version: number;
};

export type SemesterStage = 'rk1' | 'rk2' | 'examScore';
export type SemesterStageReason =
  'waiting' | 'incomplete' | 'no-assessments' | 'needs-ratings' | 'not-admitted';
export type JournalPeriod = Pick<
  PeriodMarks,
  'groupId' | 'subjectId' | 'academicYear' | 'semester'
>;
export type PeriodMarksInput = JournalPeriod & {
  studentId: Id;
  phase: SemesterStage;
  score: number | null;
  version: number;
};

export type SemesterJournalEntry = {
  lessonId?: Id;
  assignmentIds?: Id[];
  id: Id;
  kind: 'lesson' | 'assignment';
  category: 'lecture' | 'practice' | 'srsp';
  date: string;
  week: number | null;
  title: string;
  mark: number | 'Н' | 'н.п.' | null;
  editable: boolean;
  version: number | null;
  comment: string;
};

export type SemesterJournalMarks = PeriodMarks & {
  current1: number | null;
  current2: number | null;
  admissionRating: number | null;
  stages: Record<
    SemesterStage,
    { reason: SemesterStageReason | null; missing: number; opensOn: string }
  >;
};

export type SemesterJournal = {
  weeks: { number: number; start: string; end: string }[];
  students: { studentId: Id; entries: SemesterJournalEntry[]; marks: SemesterJournalMarks }[];
};

export type Attendance = {
  lessonId: Id;
  studentId: Id;
  status: AttendanceStatus;
};

export type Material = {
  id: Id;
  subjectId: Id;
  title: string;
  fileId: Id;
  fileName?: string;
  mimeType?: string;
};

export type Announcement = {
  id: Id;
  title: string;
  body: string;
  publishedAt: string;
};

export type Bootstrap = {
  users: User[];
  groups: Group[];
  subjects: Subject[];
  rooms: Room[];
  teachingAssignments: TeachingAssignment[];
  teacherSubjects: TeacherSubject[];
  teacherLanguages: TeacherLanguage[];
  groupSubjects: GroupSubject[];
  lessons: Lesson[];
  assignments: Assignment[];
  submissions: Submission[];
  grades: Grade[];
  archivedResults?: {
    studentId: Id; subjectId: Id; academicYear: number; semester: number;
    ru: string; kk: string; en: string; currentScore: number;
    r1: number; r2: number; examScore: number;
  }[];
  periodMarks: PeriodMarks[];
  attendance: Attendance[];
  materials: Material[];
  announcements: Announcement[];
};

export type Session = {
  user: User | null;
  csrfToken: string;
  ownBirthDate?: string | null;
  demoEnabled: boolean;
  demoRoles?: Role[];
  availableModes?: AccountMode[];
  accountEmail?: string;
};

export type MutationResult = {
  ok: true;
};

export type ApiError = {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
};

export type LoginInput = {
  email: string;
  password: string;
};

export type RoleSelectionInput = { role: AccountMode };
export type DemoLoginInput = { role: Role };
export type AnnouncementInput = Pick<Announcement, 'title' | 'body'>;

/** Самостоятельная регистрация создаёт только студента без назначенной группы. */
export type PersonalNameInput =
  { familyName: string; givenName: string; patronymic?: string | null } | { name: string };

export type RegisterInput = PersonalNameInput & {
  birthDate: string;
  email: string;
  password: string;
  passwordConfirmation: string;
};

export type GradeInput = {
  grade: Mark | null;
  /** Старый клиент может не передавать status: он выводится из grade. */
  status?: GradeStatus;
  version: number | null;
};

export type AttendanceInput = {
  entries: {
    studentId: Id;
    status: AttendanceStatus | null;
  }[];

  // Используется lesson.attendanceVersion.
  version: number;
};

export type ReviewInput = {
  action: 'grade' | 'return';
  grade: Mark | null;
  comment: string;
  version: number;
};

export type LessonInput = {
  groupId: Id;
  subjectId: Id;
  teacherId: Id;
  kind: LessonKind;
  note?: string;
  status?: Lesson['status'];
  date?: string;
  slotId?: LessonSlotId | null;
  practiceId?: Id | null;
  roomId?: Id | null;
  /** Legacy clients may send timestamps; the server checks the exact fixed slot. */
  startsAt?: string | null;
  endsAt?: string | null;
};

export type LessonPatch = Partial<LessonInput> & {
  version: number;
};

export type AssignmentInput = Omit<
  Assignment,
  'id' | 'version' | 'lessonId' | 'type' | 'attachment'
> & {
  lessonId: Id;
  type?: LessonKind;
};

export type RoomAvailability = {
  rooms: { roomId: Id; available: boolean; capacityOk: boolean; busyUntil: string | null }[];
};

export type UserInput = PersonalNameInput & Pick<User, 'email' | 'role' | 'groupId'>;

/** Пароль задаётся администратором только при создании аккаунта. */
export type CreateUserInput = UserInput & { password: string };
export type UpdateUserInput = Pick<User, 'email' | 'role' | 'groupId' | 'version'>;

export type GroupInput = Omit<Group, 'id' | 'version'>;

export type RoomInput = Omit<Room, 'id' | 'version'>;

export type ProfileInput = { file: File; version: number } | { resetPhoto: true; version: number };
export type IdentityReviewInput = {
  id: string;
  status: 'approved' | 'rejected';
  comment?: string;
};

/**
 * Это описание маршрутов.
 * Авторизация, профиль, справочники, расписание и учебные действия реализованы в app/api.
 *
 * GET /api/session для гостя возвращает user: null.
 */
export const endpoints = {
  teacherSubjects: {
    method: 'PUT',
    path: '/api/academic/teacher-subjects',
    request: 'TeacherSubjectsInput',
    response: 'MutationResult',
  },
  teacherLanguages: {
    method: 'PUT',
    path: '/api/academic/teacher-languages',
    request: 'TeacherLanguagesInput',
    response: 'MutationResult',
  },
  groupSubjects: {
    method: 'PUT',
    path: '/api/academic/group-subjects',
    request: 'GroupSubjectsInput',
    response: 'MutationResult',
  },
  roomAvailability: {
    method: 'GET',
    path: '/api/rooms/availability?date=YYYY-MM-DD&slotId=p1&groupId=...&excludeLessonId=...',
    response: 'RoomAvailability',
  },
  session: {
    method: 'GET',
    path: '/api/session',
    response: 'Session',
  },

  login: {
    method: 'POST',
    path: '/api/auth/login',
    request: 'LoginInput',
    response: 'MutationResult',
  },

  demoLogin: {
    method: 'POST',
    path: '/api/auth/demo',
    request: 'DemoLoginInput',
    response: 'MutationResult',
  },

  switchAccountMode: {
    method: 'POST',
    path: '/api/auth/mode',
    request: 'RoleSelectionInput',
    response: 'MutationResult',
  },

  createMaterial: {
    method: 'POST',
    path: '/api/materials',
    request: 'FormData: subjectId, title, file',
    response: 'MutationResult',
  },

  deleteMaterial: {
    method: 'DELETE',
    path: '/api/materials/:id',
    request: '{}',
    response: 'MutationResult',
  },

  createAnnouncement: {
    method: 'POST',
    path: '/api/announcements',
    request: 'AnnouncementInput',
    response: 'MutationResult',
  },

  deleteAnnouncement: {
    method: 'DELETE',
    path: '/api/announcements/:id',
    request: '{}',
    response: 'MutationResult',
  },

  register: {
    method: 'POST',
    path: '/api/auth/register',
    request: 'RegisterInput',
    response: 'MutationResult',
  },

  logout: {
    method: 'POST',
    path: '/api/auth/logout',
    request: '{}',
    response: 'MutationResult',
  },

  bootstrap: {
    method: 'GET',
    path: '/api/bootstrap',
    response: 'Bootstrap',
  },

  grade: {
    method: 'PUT',
    path: '/api/lessons/:id/grades/:studentId',
    request: 'GradeInput',
    response: 'MutationResult',
  },

  semesterJournal: {
    method: 'GET',
    path: '/api/period-marks',
    request: 'JournalPeriod query',
    response: 'SemesterJournal',
  },
  periodMarks: {
    method: 'PUT',
    path: '/api/period-marks',
    request: 'PeriodMarksInput',
    response: 'MutationResult',
  },

  attendance: {
    method: 'PUT',
    path: '/api/lessons/:id/attendance',
    request: 'AttendanceInput',
    response: 'MutationResult',
  },

  review: {
    method: 'PATCH',
    path: '/api/submissions/:id/review',
    request: 'ReviewInput',
    response: 'MutationResult',
  },

  createAssignment: {
    method: 'POST',
    path: '/api/assignments',
    request: 'AssignmentInput (JSON) or multipart/form-data with file and JSON-encoded steps',
    response: 'MutationResult',
  },

  submit: {
    method: 'POST',
    path: '/api/assignments/:id/submission',
    request: 'multipart/form-data: file',
    response: 'MutationResult',
  },

  file: {
    method: 'GET',
    path: '/api/files/:id',
    response: 'authorized binary',
  },

  createLesson: {
    method: 'POST',
    path: '/api/lessons',
    request: 'LessonInput',
    response: 'MutationResult',
  },

  updateLesson: {
    method: 'PATCH',
    path: '/api/lessons/:id',
    request: 'LessonPatch',
    response: 'MutationResult',
  },

  archiveLesson: {
    method: 'DELETE',
    path: '/api/lessons/:id',
    request: '{ version: number }',
    response: 'MutationResult',
  },

  createUser: {
    method: 'POST',
    path: '/api/users',
    request: 'CreateUserInput',
    response: 'MutationResult',
  },

  updateUser: {
    method: 'PATCH',
    path: '/api/users/:id',
    request: 'UpdateUserInput',
    response: 'MutationResult',
  },

  createGroup: {
    method: 'POST',
    path: '/api/groups',
    request: 'GroupInput',
    response: 'MutationResult',
  },

  updateGroup: {
    method: 'PATCH',
    path: '/api/groups/:id',
    request: 'GroupInput & {version:number}',
    response: 'MutationResult',
  },

  createRoom: {
    method: 'POST',
    path: '/api/rooms',
    request: 'RoomInput',
    response: 'MutationResult',
  },

  updateRoom: {
    method: 'PATCH',
    path: '/api/rooms/:id',
    request: 'RoomInput & {version:number}',
    response: 'MutationResult',
  },

  createSubject: {
    method: 'POST',
    path: '/api/subjects',
    request: '{name:string}',
    response: 'MutationResult',
  },

  updateSubject: {
    method: 'PATCH',
    path: '/api/subjects/:id',
    request: '{name:string,version:number}',
    response: 'MutationResult',
  },

  teachingAssignment: {
    method: 'PUT',
    path: '/api/teaching-assignments',
    request: 'TeachingAssignmentInput',
    response: 'MutationResult',
  },

  ownProfile: {
    method: 'GET',
    path: '/api/profile',
    response: 'OwnProfile',
  },

  profile: {
    method: 'PATCH',
    path: '/api/profile',
    request: 'ProfileInput',
    response: 'MutationResult',
  },

  ownCorrections: {
    method: 'GET',
    path: '/api/profile/corrections',
    response: '{current: IdentityValues, items: IdentityCorrection[]}',
  },

  submitCorrection: {
    method: 'POST',
    path: '/api/profile/corrections',
    request: 'IdentityValues',
    response: '{item: IdentityCorrection}',
  },

  correctionInbox: {
    method: 'GET',
    path: '/api/profile/corrections/inbox',
    response: '{items: IdentityInboxItem[], hasMore: boolean}',
  },

  reviewCorrection: {
    method: 'PATCH',
    path: '/api/profile/corrections/inbox',
    request: 'IdentityReviewInput',
    response: 'MutationResult',
  },
} as const;

export const schoolTimeZone = 'Asia/Qyzylorda';

export const maxSubmissionBytes = 3 * 1024 * 1024;

export const allowedSubmissionExtensions = [
  'pdf',
  'docx',
  'zip',
  'sql',
  'txt',
  'png',
  'jpg',
  'jpeg',
] as const;

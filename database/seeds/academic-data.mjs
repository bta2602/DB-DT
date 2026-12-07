import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { syncStudentSubgroups } from '../student-subgroups.mjs';
import { ACADEMIC_SLOTS, createAcademicPlan } from './academic-plan.mjs';
import { splitLegacyName } from '../../lib/studyhub/user-names.mjs';
import {
  fillFullTermRecords,
  fullTermAssignment,
  fullTermPlans,
  insertBatch,
} from './full-semester.mjs';

const deriveKey = promisify(scrypt);
const DAY = 86400000;
const OFFSET = 5 * 60 * 60 * 1000;
const SCRYPT = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const teacherNames = [
  'Алия Нурлановна Серикова',
  'Марат Садыкович Омаров',
  'Динара Ерлановна Асанова',
  'Дамир Канатович Кожахметов',
  'Елена Андреевна Миронова',
  'Санжар Болатович Сулейменов',
  'Мадина Армановна Бекенова',
  'Алексей Викторович Соколов',
  'Жанар Муратовна Нурбекова',
  'Арман Талгатович Турсунов',
  'Ольга Сергеевна Федорова',
  'Тимур Ермекович Жаксылыков',
  'Дана Куанышевна Ибраева',
  'Андрей Павлович Орлов',
  'Айгерим Нурлановна Тлеубекова',
  'Гульмира Асхатовна Жумабаева',
  'Ирина Михайловна Белова',
  'Руслан Даниярович Абдрахманов',
];
const kazakhFirstNames = [
  ['Айдана', 'Тимур'],
  ['Аружан', 'Данияр'],
  ['Әлия', 'Ерасыл'],
  ['Амина', 'Арман'],
  ['Салтанат', 'Руслан'],
  ['Мадина', 'Нұрислам'],
  ['Дана', 'Әділ'],
  ['Аяжан', 'Дамир'],
  ['Меруерт', 'Бекзат'],
  ['Динара', 'Нұрбек'],
  ['Кәмила', 'Әлішер'],
  ['Раяна', 'Ілияс'],
  ['Томирис', 'Азамат'],
  ['Әсел', 'Сұлтан'],
  ['Ақбота', 'Нұрсұлтан'],
  ['Айгерім', 'Мұрат'],
  ['Жансая', 'Әлихан'],
  ['Назерке', 'Еркебұлан'],
];
const kazakhFamilies = [
  ['Ахметова', 'Ахметов', 'Серікқызы', 'Серікұлы'],
  ['Омарова', 'Омаров', 'Ерланқызы', 'Ерланұлы'],
  ['Қасымова', 'Қасымов', 'Мұратқызы', 'Мұратұлы'],
  ['Есенова', 'Есенов', 'Талғатқызы', 'Талғатұлы'],
  ['Әбілова', 'Әбілов', 'Қанатқызы', 'Қанатұлы'],
  ['Исаева', 'Исаев', 'Арманқызы', 'Арманұлы'],
  ['Нұралиева', 'Нұралиев', 'Болатқызы', 'Болатұлы'],
  ['Садықова', 'Садықов', 'Асхатқызы', 'Асхатұлы'],
  ['Төлеубаева', 'Төлеубаев', 'Нұрланқызы', 'Нұрланұлы'],
  ['Қайратова', 'Қайратов', 'Даниярқызы', 'Даниярұлы'],
  ['Сәрсенбаева', 'Сәрсенбаев', 'Мәдиқызы', 'Мәдиұлы'],
  ['Жұмағалиева', 'Жұмағалиев', 'Берікқызы', 'Берікұлы'],
  ['Тілеубергенова', 'Тілеубергенов', 'Қайратқызы', 'Қайратұлы'],
  ['Бейсенова', 'Бейсенов', 'Еркінқызы', 'Еркінұлы'],
  ['Сейдахметова', 'Сейдахметов', 'Мейрамқызы', 'Мейрамұлы'],
  ['Кәрімова', 'Кәрімов', 'Рахатқызы', 'Рахатұлы'],
  ['Досжанова', 'Досжанов', 'Елдосқызы', 'Елдосұлы'],
  ['Жақыпова', 'Жақыпов', 'Айдынқызы', 'Айдынұлы'],
  ['Смағұлова', 'Смағұлов', 'Алмасқызы', 'Алмасұлы'],
  ['Бекенова', 'Бекенов', 'Сәкенқызы', 'Сәкенұлы'],
  ['Тәшенова', 'Тәшенов', 'Қуанышқызы', 'Қуанышұлы'],
  ['Мұстафина', 'Мұстафин', 'Асқарқызы', 'Асқарұлы'],
  ['Қожабаева', 'Қожабаев', 'Ермекқызы', 'Ермекұлы'],
  ['Иманова', 'Иманов', 'Қанатбекқызы', 'Қанатбекұлы'],
];

const russianFirstNames = [
  ['Алина', 'Александр'],
  ['Анна', 'Дмитрий'],
  ['Мария', 'Максим'],
  ['София', 'Артём'],
  ['Полина', 'Никита'],
  ['Дарья', 'Иван'],
  ['Екатерина', 'Михаил'],
  ['Анастасия', 'Андрей'],
  ['Виктория', 'Кирилл'],
  ['Елизавета', 'Даниил'],
  ['Александра', 'Роман'],
  ['Вероника', 'Илья'],
  ['Валерия', 'Егор'],
  ['Ксения', 'Матвей'],
  ['Алиса', 'Владислав'],
  ['Милана', 'Тимофей'],
  ['Ульяна', 'Павел'],
  ['Диана', 'Денис'],
];
const russianFamilies = [
  ['Иванова', 'Иванов', 'Сергеевна', 'Сергеевич'],
  ['Петрова', 'Петров', 'Андреевна', 'Андреевич'],
  ['Соколова', 'Соколов', 'Александровна', 'Александрович'],
  ['Смирнова', 'Смирнов', 'Дмитриевна', 'Дмитриевич'],
  ['Кузнецова', 'Кузнецов', 'Викторовна', 'Викторович'],
  ['Попова', 'Попов', 'Алексеевна', 'Алексеевич'],
  ['Волкова', 'Волков', 'Михайловна', 'Михайлович'],
  ['Морозова', 'Морозов', 'Николаевна', 'Николаевич'],
  ['Орлова', 'Орлов', 'Павловна', 'Павлович'],
  ['Фёдорова', 'Фёдоров', 'Игоревна', 'Игоревич'],
  ['Романова', 'Романов', 'Романовна', 'Романович'],
  ['Крылова', 'Крылов', 'Олеговна', 'Олегович'],
  ['Мельникова', 'Мельников', 'Антоновна', 'Антонович'],
  ['Захарова', 'Захаров', 'Артёмовна', 'Артёмович'],
  ['Калинина', 'Калинин', 'Валерьевна', 'Валерьевич'],
  ['Громова', 'Громов', 'Евгеньевна', 'Евгеньевич'],
  ['Виноградова', 'Виноградов', 'Владимировна', 'Владимирович'],
  ['Соловьёва', 'Соловьёв', 'Григорьевна', 'Григорьевич'],
  ['Котова', 'Котов', 'Константиновна', 'Константинович'],
  ['Кондратьева', 'Кондратьев', 'Денисовна', 'Денисович'],
  ['Бирюкова', 'Бирюков', 'Львовна', 'Львович'],
  ['Шестакова', 'Шестаков', 'Георгиевна', 'Георгиевич'],
  ['Рыбакова', 'Рыбаков', 'Борисовна', 'Борисович'],
  ['Астахова', 'Астахов', 'Вадимовна', 'Вадимович'],
];

// Used for fictional seed accounts and the optional student-name migration.
export function academicStudentName(index, language, patronymicOffset = 0) {
  if (!Number.isInteger(index) || index < 0 || !['kk', 'ru'].includes(language))
    throw new RangeError('Укажите номер студента и язык группы kk или ru.');
  const firstNames = language === 'kk' ? kazakhFirstNames : russianFirstNames;
  const families = language === 'kk' ? kazakhFamilies : russianFamilies;
  const sex = index % 2;
  const pairIndex = Math.floor(index / 2);
  const firstIndex = pairIndex % firstNames.length;
  const first = firstNames[firstIndex][sex];
  const familyIndex = (Math.floor(pairIndex / firstNames.length) + firstIndex * 5) % families.length;
  const patronymic = families[(familyIndex + patronymicOffset) % families.length][sex + 2];
  return `${first} ${patronymic} ${families[familyIndex][sex]}`;
}

function normalized(value) {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('ru')
    .replace(/\s*·\s*демо$/u, '')
    .trim();
}

function firstMonday(year) {
  const date = new Date(Date.UTC(year, 8, 1));
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7));
  return date.toISOString().slice(0, 10);
}

export function datesForTerm(academicYear, startDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new Error('startDate: ожидается YYYY-MM-DD.');
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const date = new Date(start);
  if (
    !Number.isFinite(start) ||
    date.toISOString().slice(0, 10) !== startDate ||
    date.getUTCDay() === 0 ||
    date.getUTCDay() === 6
  )
    throw new Error('Начало расписания должно быть существующим будним днём.');
  const days = [];
  // A rollout may start midweek; keep twenty teaching days and skip every weekend.
  for (let offset = 0; days.length < 20; offset++) {
    const current = new Date(start + offset * DAY);
    if (current.getUTCDay() !== 0 && current.getUTCDay() !== 6)
      days.push(current.toISOString().slice(0, 10));
  }
  const finalDate = days.at(-1);
  // The shared backend contract treats January as semester 2.
  if (startDate < `${academicYear}-09-01` || finalDate > `${academicYear}-12-31`)
    throw new Error('Четыре недели должны находиться в первом семестре.');
  return Array.from({ length: 4 }, (_, week) => days.slice(week * 5, week * 5 + 5));
}

function requiredRoomTypes(subjectCode, kind) {
  if (kind === 'lecture') return ['lecture', 'ordinary'];
  if (['math', 'stats', 'english', 'projects'].includes(subjectCode))
    return ['ordinary', 'lecture'];
  if (['os', 'networks', 'security'].includes(subjectCode)) return ['laboratory'];
  return ['computer'];
}

async function counts(db) {
  const result = {};
  for (const [name, table, where] of [
    ['groups', 'school_groups', ''],
    ['students', 'auth_users', " WHERE role='student'"],
    ['teachers', 'auth_users', " WHERE role='teacher'"],
    ['subjects', 'school_subjects', ''],
    ['rooms', 'school_rooms', ''],
    ['lessons', 'school_lessons', ''],
    ['assignments', 'school_assignments', ''],
    ['submissions', 'school_submissions', ''],
    ['grades', 'school_grades', ''],
    ['periodMarks', 'school_period_marks', ''],
  ])
    result[name] = Number(
      (await db.prepare(`SELECT count(*) AS count FROM ${table}${where}`).get()).count,
    );
  return result;
}

/** Explicit fixture fill; the caller selects an isolated database and applies the migration first.
 * Existing identities, memberships, credentials, lesson times and learning records are never removed.
 * onCredentials is awaited before commit, so the CLI can save new passwords privately or roll back.
 */
export async function seedAcademicData(
  db,
  {
    academicYear = 2026,
    startDate = firstMonday(academicYear),
    onCredentials,
    fullTerm = false,
    now = Date.now(),
  } = {},
) {
  const plan = createAcademicPlan(academicYear);
  const terms = fullTerm
    ? fullTermPlans(academicYear, plan, createAcademicPlan(academicYear - 1))
    : [
        {
          academicYear,
          semester: 1,
          curriculum: plan.groupSubjects,
          weeks: datesForTerm(academicYear, startDate),
          lessonPrefix: `academic-${academicYear}`,
        },
      ];
  const seedId = fullTerm
    ? `studyhub-academic-full-${academicYear}`
    : `studyhub-academic-v1-${academicYear}-semester-1`;
  return db.transaction(async (tx) => {
    const marker = await tx.prepare('SELECT 1 FROM school_demo_seeds WHERE id=?').get(seedId);
    if (marker) {
      const normalized = await tx
        .prepare(
          `UPDATE auth_users AS account SET email=lower(account.email)
          WHERE account.email<>lower(account.email)
            AND EXISTS (
              SELECT 1 FROM school_academic_seed_map seed
              WHERE seed.entity='student' AND seed.record_id=account.id
                AND account.id='academic-' || seed.seed_key
                AND account.email=seed.seed_key || '@studyhub.example'
            )
            AND NOT EXISTS (
              SELECT 1 FROM auth_users other
              WHERE other.id<>account.id AND lower(other.email)=lower(account.email)
            )`,
        )
        .run();
      if (fullTerm) await fillFullTermRecords(tx, terms, now);
      const warnings = normalized.changes
        ? [
            `Исправлен регистр адресов учебных аккаунтов: ${normalized.changes}. Пароли не менялись.`,
          ]
        : [];
      return { created: false, counts: await counts(tx), accounts: [], warnings };
    }
    if (fullTerm) {
      for (const table of ['auth_users', 'school_groups', 'school_subjects', 'school_rooms']) {
        if (await tx.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) {
          throw new Error('Для полного учебного набора нужна отдельная пустая тестовая база.');
        }
      }
    }

    const accounts = [];
    const warnings = [];
    const entities = {
      group: await tx.prepare('SELECT * FROM school_groups ORDER BY id').all(),
      subject: await tx.prepare('SELECT * FROM school_subjects ORDER BY id').all(),
      room: await tx.prepare('SELECT * FROM school_rooms ORDER BY id').all(),
      teacher: await tx.prepare("SELECT * FROM auth_users WHERE role='teacher' ORDER BY id").all(),
      student: await tx.prepare("SELECT * FROM auth_users WHERE role='student' ORDER BY id").all(),
    };
    const mappings = await tx.prepare('SELECT * FROM school_academic_seed_map').all();
    const map = new Map(mappings.map((row) => [`${row.entity}:${row.seed_key}`, row.record_id]));
    const used = new Set(mappings.map((row) => `${row.entity}:${row.record_id}`));
    const byId = Object.fromEntries(
      Object.entries(entities).map(([kind, rows]) => [
        kind,
        new Map(rows.map((row) => [row.id, row])),
      ]),
    );
    const mapped = (entity, key) => {
      const id = map.get(`${entity}:${key}`);
      if (!id) return null;
      const row = byId[entity].get(id);
      if (!row) throw new Error(`Нарушена карта учебного набора: ${entity}/${key}.`);
      return row;
    };
    const available = (entity) =>
      entities[entity].filter((row) => !used.has(`${entity}:${row.id}`));
    async function remember(entity, key, row) {
      await tx
        .prepare(
          'INSERT INTO school_academic_seed_map(entity,seed_key,record_id) VALUES (?,?,?) ON CONFLICT(entity,seed_key) DO NOTHING',
        )
        .run(entity, key, row.id);
      map.set(`${entity}:${key}`, row.id);
      used.add(`${entity}:${row.id}`);
      byId[entity].set(row.id, row);
      return row;
    }
    async function createAccount(role, key, name, groupId = null) {
      const id = `academic-${key}`;
      const email = `${key.toLowerCase()}@studyhub.example`;
      const password = randomBytes(24).toString('base64url');
      const salt = randomBytes(16);
      const hash = await deriveKey(password, salt, 64, SCRYPT);
      const passwordHash = `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
      const { familyName, givenName, patronymic } = splitLegacyName(name);
      await tx
        .prepare(
          `INSERT INTO auth_users(id,email,name,password_hash,role,created_at,is_demo,group_id,
            family_name,given_name,patronymic) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id,
          email,
          name,
          passwordHash,
          role,
          Date.now(),
          fullTerm ? 0 : 1,
          groupId,
          familyName,
          givenName,
          patronymic,
        );
      const account = { id, email, name, role, group_id: groupId };
      accounts.push({ id, email, name, role, password });
      entities[role]?.push(account);
      return account;
    }

    if (fullTerm) await createAccount('admin', 'workspace-admin', 'Роман Андреевич Крылов');

    const subjects = new Map();
    const aliases = {
      python: ['Программирование на Python'],
      testing: ['Тестирование программного обеспечения'],
    };
    for (const [code, name] of Object.entries(plan.subjects)) {
      let row = mapped('subject', code);
      if (!row) {
        const names = [name, ...(aliases[code] || [])].map(normalized);
        row = available('subject').find((candidate) => names.includes(normalized(candidate.name)));
        if (!row) {
          row = { id: `academic-subject-${code}`, name };
          await tx
            .prepare('INSERT INTO school_subjects(id,name,name_key) VALUES (?,?,?)')
            .run(row.id, name, normalized(name));
          entities.subject.push(row);
        }
        await remember('subject', code, row);
      }
      subjects.set(code, row);
    }

    const oldAssignments = await tx.prepare('SELECT * FROM school_teaching_assignments').all();
    const oldSpecialties = await tx.prepare('SELECT * FROM school_teacher_subjects').all();
    // Reserve existing teachers for their closest block before filling the first block.
    // Otherwise a sole Python teacher would be consumed by the earlier mathematics block.
    const reservedTeachers = new Map();
    const reservedIds = new Set();
    const profileMatches = plan.teachers
      .flatMap((profile) => {
        if (mapped('teacher', profile.key)) return [];
        const ids = profile.subjectCodes.map((code) => subjects.get(code).id);
        return available('teacher').flatMap((candidate) => {
          const prior = oldSpecialties
            .filter((pair) => pair.teacher_id === candidate.id)
            .map((pair) => pair.subject_id);
          if (new Set([...prior, ...ids]).size > 3) return [];
          const score = oldAssignments.filter(
            (pair) => pair.teacher_id === candidate.id && ids.includes(pair.subject_id),
          ).length;
          return [{ profile, candidate, score }];
        });
      })
      .sort((left, right) => right.score - left.score);
    for (const match of profileMatches) {
      if (reservedTeachers.has(match.profile.key) || reservedIds.has(match.candidate.id)) continue;
      reservedTeachers.set(match.profile.key, match.candidate);
      reservedIds.add(match.candidate.id);
    }
    const teachers = [];
    for (const [index, profile] of plan.teachers.entries()) {
      let row = mapped('teacher', profile.key);
      const subjectIds = profile.subjectCodes.map((code) => subjects.get(code).id);
      if (!row) {
        row =
          reservedTeachers.get(profile.key) ||
          (await createAccount('teacher', profile.key, teacherNames[index]));
        await remember('teacher', profile.key, row);
      }
      for (const subjectId of subjectIds)
        await tx
          .prepare(
            'INSERT INTO school_teacher_subjects(teacher_id,subject_id) VALUES (?,?) ON CONFLICT DO NOTHING',
          )
          .run(row.id, subjectId);
      for (const language of profile.languages)
        await tx
          .prepare(
            'INSERT INTO school_teacher_languages(teacher_id,language) VALUES (?,?) ON CONFLICT DO NOTHING',
          )
          .run(row.id, language);
      teachers.push({ ...row, ...profile, subjectIds });
    }

    const groups = new Map();
    for (const [index, group] of plan.groups.entries()) {
      let row = mapped('group', group.key);
      if (!row) {
        const candidates = available('group').filter(
          (candidate) =>
            (candidate.admission_track ?? 'school') === 'school' && (candidate.section_no ?? 1) === 1,
        );
        row =
          candidates.find(
            (candidate) =>
              candidate.program === group.program &&
              candidate.intake_year === group.intakeYear &&
              candidate.language === group.language,
          ) ||
          candidates.find((candidate) => normalized(candidate.name) === normalized(group.name)) ||
          candidates.find(
            (candidate) =>
              candidate.id.startsWith('demo-') &&
              !candidate.program &&
              candidate.course === group.course,
          ) ||
          candidates.find((candidate) => candidate.id.startsWith('demo-') && !candidate.program);
        if (!row) {
          row = {
            id: `academic-group-${group.key}`,
            name: group.name,
            course: group.course,
            curator_id: teachers[index].id,
          };
          await tx
            .prepare(
              'INSERT INTO school_groups(id,name,name_key,course,curator_id,program,intake_year,language) VALUES (?,?,?,?,?,?,?,?)',
            )
            .run(
              row.id,
              row.name,
              normalized(row.name),
              group.course,
              row.curator_id,
              group.program,
              group.intakeYear,
              group.language,
            );
          entities.group.push(row);
        } else {
          // Keep group IDs and student membership together; only synthetic display names may change.
          if (
            (row.program && row.program !== group.program) ||
            (row.intake_year && row.intake_year !== group.intakeYear) ||
            (row.language && row.language !== group.language)
          )
            throw new Error(
              `Группа ${row.id} уже имеет другой учебный профиль. Автоматическая замена отменена.`,
            );
          const name = row.id.startsWith('demo-') && row.version === 1 ? group.name : row.name;
          await tx
            .prepare(
              'UPDATE school_groups SET program=?,intake_year=?,language=?,course=?,name=?,name_key=? WHERE id=?',
            )
            .run(
              group.program,
              group.intakeYear,
              group.language,
              group.course,
              name,
              normalized(name),
              row.id,
            );
          Object.assign(row, { name, course: group.course });
        }
        await remember('group', group.key, row);
      }
      groups.set(group.key, { ...row, ...group, id: row.id });
    }

    const rooms = [];
    for (const room of plan.rooms) {
      let row = mapped('room', room.key);
      if (!row) {
        const candidates = available('room');
        row =
          candidates.find((candidate) => candidate.number === room.number) ||
          candidates.find((candidate) =>
            new RegExp(`^${room.number}(?:\\s|$)`).test(candidate.name),
          ) ||
          candidates.find((candidate) => candidate.id.startsWith('demo-') && !candidate.number);
        if (!row) {
          row = {
            id: `academic-${room.key}`,
            name: room.number,
            capacity: room.capacity,
            number: room.number,
            floor: room.floor,
            type: room.type,
          };
          await tx
            .prepare(
              'INSERT INTO school_rooms(id,name,name_key,capacity,number,floor,type) VALUES (?,?,?,?,?,?,?)',
            )
            .run(
              row.id,
              row.name,
              normalized(row.name),
              room.capacity,
              room.number,
              room.floor,
              room.type,
            );
          entities.room.push(row);
        } else {
          const synthetic = row.id.startsWith('demo-') && row.version === 1;
          if (row.number && row.number !== room.number)
            throw new Error(
              `Аудитория ${row.id} уже имеет другой номер. Автоматическая замена отменена.`,
            );
          const name = synthetic ? room.number : row.name;
          const capacity = synthetic ? Math.max(row.capacity || 0, room.capacity) : row.capacity;
          const floor = row.floor ?? room.floor;
          const type = row.type ?? room.type;
          if (floor !== room.floor || type !== room.type)
            warnings.push(
              `Аудитория ${row.id}: сохранены заданные вручную этаж ${floor} и тип ${type}.`,
            );
          await tx
            .prepare(
              'UPDATE school_rooms SET number=?,floor=?,type=?,name=?,name_key=?,capacity=? WHERE id=?',
            )
            .run(room.number, floor, type, name, normalized(name), capacity, row.id);
          Object.assign(row, { name, capacity, number: room.number, floor, type });
        }
        await remember('room', room.key, row);
      }
      rooms.push(row);
    }

    let studentIndex = 0;
    for (const group of groups.values()) {
      const current = entities.student.filter((student) => student.group_id === group.id);
      if (current.length > 20)
        warnings.push(
          `Группа ${group.id}: сохранены все ${current.length} студентов; ручные записи не удаляются.`,
        );
      for (let index = 0; index < 20; index++) {
        const key = `student-${group.key}-${index + 1}`;
        let row = mapped('student', key);
        if (!row) {
          // Do not redistribute students: existing group-based access must remain intact.
          row = current.find((candidate) => !used.has(`student:${candidate.id}`));
          if (!row && current.length < 20) {
            row = await createAccount(
              'student',
              key,
              academicStudentName(studentIndex, group.language),
              group.id,
            );
            current.push(row);
          }
          if (row) await remember('student', key, row);
        }
        studentIndex++;
      }
      group.roster = current.length;
    }

    for (const term of terms) {
      if (term.calendar) {
        await tx
          .prepare('INSERT INTO studyhub_settings(key,value) VALUES (?,?) ON CONFLICT DO NOTHING')
          .run(`calendar:${term.academicYear}:${term.semester}`, JSON.stringify(term.calendar));
      }
      for (const pair of term.curriculum) {
        await tx
          .prepare(
            'INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester) VALUES (?,?,?,?) ON CONFLICT DO NOTHING',
          )
          .run(
            groups.get(pair.groupKey).id,
            subjects.get(pair.subjectCode).id,
            term.academicYear,
            term.semester,
          );
      }
    }

    const occupied = (
      await tx
        .prepare(
          "SELECT group_id,teacher_id,room_id,starts_at,ends_at FROM school_lessons WHERE status='scheduled' AND starts_at IS NOT NULL AND ends_at IS NOT NULL",
        )
        .all()
    ).map((lesson) => ({
      ...lesson,
      start: Date.parse(lesson.starts_at),
      end: Date.parse(lesson.ends_at),
    }));
    if (occupied.some((lesson) => !Number.isFinite(lesson.start) || !Number.isFinite(lesson.end)))
      throw new Error('Старое расписание содержит нечитаемую дату; заполнение отменено.');
    const daily = new Map();
    const lessonsByDate = new Map();
    const rememberTime = (lesson) => {
      const date = new Date(lesson.start + OFFSET).toISOString().slice(0, 10);
      const key = `${lesson.group_id}:${date}`;
      daily.set(key, (daily.get(key) || 0) + 1);
      if (!lessonsByDate.has(date)) lessonsByDate.set(date, []);
      lessonsByDate.get(date).push(lesson);
    };
    occupied.forEach(rememberTime);
    const conflicts = (candidate) =>
      (lessonsByDate.get(candidate.date) || []).some(
        (other) =>
          other.start < candidate.end &&
          other.end > candidate.start &&
          (other.group_id === candidate.group_id ||
            other.teacher_id === candidate.teacher_id ||
            other.room_id === candidate.room_id),
      );
    const classroomLessons = [];
    const linkedLessons = [];
    const assignments = [];
    const teachingRows = new Map();
    const insertLesson = tx.prepare(
      'INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,note,practice_id,slot_id,academic_year,semester) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    );
    const insertAssignment = tx.prepare(
      'INSERT INTO school_assignments(id,subject_id,group_id,teacher_id,title,type,description,steps_json,due_at,lesson_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
    );
    async function addLesson(values) {
      if (!fullTerm) return insertLesson.run(...values);
      (values[7] === 'srsp' ? linkedLessons : classroomLessons).push(values);
    }
    async function addAssignment(values) {
      if (!fullTerm) return insertAssignment.run(...values);
      assignments.push(values);
    }
    for (const term of terms) {
      const teachersForClass = new Map();
      for (let week = 0; week < term.weeks.length; week++) {
        for (const [groupIndex, group] of [...groups.values()].entries()) {
          const curriculum = term.curriculum.filter((pair) => pair.groupKey === group.key);
          for (const [subjectIndex, pair] of curriculum.entries()) {
            const subject = subjects.get(pair.subjectCode);
            const qualified = teachers.filter(
              (teacher) =>
                teacher.subjectIds.includes(subject.id) &&
                teacher.languages.includes(group.language),
            );
            if (!qualified.length)
              throw new Error(`Нет преподавателя для ${group.name}/${subject.name}.`);
            for (const kind of ['lecture', 'practice']) {
              const classKey = `${group.id}:${subject.id}`;
              const fixedTeacher = teachersForClass.get(classKey);
              const availableTeachers = fixedTeacher
                ? qualified.filter(({ id }) => id === fixedTeacher)
                : qualified;
              const allowedTypes = requiredRoomTypes(pair.subjectCode, kind);
              const suitable = rooms.filter(
                (room) => room.capacity >= group.roster && allowedTypes.includes(room.type),
              );
              let chosen;
              const preferredDay = (subjectIndex + (kind === 'practice' ? 2 : 0)) % 5;
              for (let dayTry = 0; dayTry < 5 && !chosen; dayTry++) {
                const date = term.weeks[week][(preferredDay + dayTry) % 5];
                if ((daily.get(`${group.id}:${date}`) || 0) >= 4) continue;
                for (let slotTry = 0; slotTry < ACADEMIC_SLOTS.length && !chosen; slotTry++) {
                  const slot =
                    ACADEMIC_SLOTS[(slotTry + (groupIndex % 3) * 3) % ACADEMIC_SLOTS.length];
                  for (
                    let teacherTry = 0;
                    teacherTry < availableTeachers.length && !chosen;
                    teacherTry++
                  ) {
                    const offset = fullTerm ? groupIndex : week;
                    const teacher =
                      availableTeachers[
                        (teacherTry + offset + subjectIndex) % availableTeachers.length
                      ];
                    for (const room of suitable) {
                      const startsAt = new Date(`${date}T${slot.startsAt}:00+05:00`).toISOString();
                      const endsAt = new Date(`${date}T${slot.endsAt}:00+05:00`).toISOString();
                      const candidate = {
                        group_id: group.id,
                        teacher_id: teacher.id,
                        room_id: room.id,
                        start: Date.parse(startsAt),
                        end: Date.parse(endsAt),
                        startsAt,
                        endsAt,
                        date,
                        slot,
                      };
                      if (!conflicts(candidate)) {
                        chosen = candidate;
                        break;
                      }
                    }
                  }
                }
              }
              if (!chosen)
                throw new Error(
                  `Не найден свободный слот: неделя ${week + 1}, ${group.name}, ${subject.name}, ${kind}. Изменения отменены.`,
                );
              const teaching = [chosen.teacher_id, group.id, subject.id];
              if (fullTerm) {
                teachingRows.set(teaching.join(':'), teaching);
                teachersForClass.set(classKey, chosen.teacher_id);
              } else {
                await tx
                  .prepare(
                    'INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES (?,?,?) ON CONFLICT DO NOTHING',
                  )
                  .run(...teaching);
              }
              const id = `${term.lessonPrefix}-w${week + 1}-${group.key}-${pair.subjectCode}-${kind}`;
              await addLesson([
                id,
                group.id,
                subject.id,
                chosen.teacher_id,
                chosen.room_id,
                chosen.startsAt,
                chosen.endsAt,
                kind,
                'scheduled',
                `Учебный набор: ${subject.name}. Неделя ${week + 1}.`,
                null,
                chosen.slot.id,
                term.academicYear,
                term.semester,
              ]);
              rememberTime(chosen);
              if (kind === 'practice') {
                const srspId = `${id}-srsp`;
                await addLesson([
                  srspId,
                  group.id,
                  subject.id,
                  chosen.teacher_id,
                  null,
                  null,
                  null,
                  'srsp',
                  'scheduled',
                  'Самостоятельная работа под руководством преподавателя.',
                  id,
                  null,
                  term.academicYear,
                  term.semester,
                ]);
                for (const [lessonId, type] of [
                  [id, 'practice'],
                  [srspId, 'srsp'],
                ]) {
                  const assignment = fullTerm
                    ? fullTermAssignment(pair.subjectCode, type, week)
                    : {
                        title: `${subject.name}: ${type === 'srsp' ? 'СРСП' : 'практическая работа'} ${week + 1}`,
                        description: `Отработайте материал темы «${subject.name}» и подготовьте краткий отчёт с выводами.`,
                        steps: [
                          'Изучите конспект занятия.',
                          'Выполните упражнения по теме.',
                          'Проверьте результат и загрузите отчёт.',
                        ],
                      };
                  const dueAt = new Date(Date.parse(chosen.endsAt) + 7 * DAY).toISOString();
                  await addAssignment([
                    `${lessonId}-assignment`,
                    subject.id,
                    group.id,
                    chosen.teacher_id,
                    assignment.title,
                    type,
                    assignment.description,
                    JSON.stringify(assignment.steps),
                    dueAt,
                    lessonId,
                  ]);
                }
              }
            }
          }
        }
      }
    }
    if (fullTerm) {
      await insertBatch(
        tx,
        'school_teaching_assignments',
        ['teacher_id', 'group_id', 'subject_id'],
        [...teachingRows.values()],
      );
      const columns = [
        'id',
        'group_id',
        'subject_id',
        'teacher_id',
        'room_id',
        'starts_at',
        'ends_at',
        'kind',
        'status',
        'note',
        'practice_id',
        'slot_id',
        'academic_year',
        'semester',
      ];
      await insertBatch(tx, 'school_lessons', columns, classroomLessons);
      await insertBatch(tx, 'school_lessons', columns, linkedLessons);
      await insertBatch(
        tx,
        'school_assignments',
        [
          'id',
          'subject_id',
          'group_id',
          'teacher_id',
          'title',
          'type',
          'description',
          'steps_json',
          'due_at',
          'lesson_id',
        ],
        assignments,
      );
      await fillFullTermRecords(tx, terms, now);
    }

    const legacyMismatch = fullTerm
      ? { count: 0 }
      : await tx
          .prepare(
            `SELECT count(*) AS count FROM school_teaching_assignments a
      WHERE NOT EXISTS (SELECT 1 FROM school_teacher_subjects s WHERE s.teacher_id=a.teacher_id AND s.subject_id=a.subject_id)
      OR NOT EXISTS (SELECT 1 FROM school_group_subjects s WHERE s.group_id=a.group_id AND s.subject_id=a.subject_id AND s.academic_year=? AND s.semester=1)`,
          )
          .get(academicYear);
    if (Number(legacyMismatch.count))
      warnings.push(
        `Сохранены ${legacyMismatch.count} исторических назначений вне нового учебного плана. Backend должен различать исторические и новые занятия; автоматическое перераспределение запрещено.`,
      );
    const resultCounts = await counts(tx);
    await tx
      .prepare(
        'INSERT INTO school_demo_seeds(id,seed_date,counts_json,created_at) VALUES (?,?,?,?)',
      )
      .run(seedId, startDate, JSON.stringify(resultCounts), Date.now());
    if (onCredentials && accounts.length) await onCredentials(accounts);
    await syncStudentSubgroups(tx);
    return { created: true, counts: resultCounts, accounts, warnings };
  });
}

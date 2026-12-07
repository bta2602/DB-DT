'use client';

import Link from 'next/link';
import { CampusDirections } from './campus-directions';
import type { ReactNode } from 'react';
import type { Lesson } from '@/lib/studyhub/api-contract';
import { academicTypeLabel } from '@/lib/studyhub/teacher-filters';
import {
  dateKey,
  formatDate,
  formatTime,
  lessonDay,
  lessonSchedule,
  lessonSortKey,
  lessonStatus,
  formatWeekday,
} from '@/lib/studyhub/client-utils';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';
import styles from './today.module.css';

export const dashboardLabels = {
  ru: {
    greeting: 'Добро пожаловать',
    average: 'Средний балл за занятия',
    outOf: 'из 100',
    gradebook: 'Мои оценки',
    courses: 'Учебные предметы',
    classGroups: 'Мои учебные группы',
    groups: 'Учебные группы',
    teachers: 'Преподаватели',
    rooms: 'Аудитории',
    students: 'Студенты',
    reviews: 'Работы на проверке',
    goJournal: 'Открыть журнал',
    timetable: 'Всё расписание',
    due: 'Сроки сдачи',
    allTasks: 'Все задания',
    allDone: 'Открытых заданий нет',
    noLessons: 'В расписании пока нет занятий',
    filters: 'Фильтры занятий',
    today: 'Сегодня',
    coursePlan: 'По учебному плану',
    teaching: 'По вашим назначениям',
    goPeople: 'Пользователи и группы',
    studentWork: 'Работы студентов',
    submitted: 'Сдано заданий',
    agenda: 'Ближайшие занятия',
    week: 'Расписание',
    remaining: 'Осталось',
    noReviews: 'Все присланные работы проверены',
  },
  kk: {
    greeting: 'Сәлеметсіз бе',
    average: 'Сабақтардың орташа балы',
    outOf: '/ 100',
    gradebook: 'Менің бағаларым',
    courses: 'Оқу пәндері',
    classGroups: 'Менің оқу топтарым',
    groups: 'Оқу топтары',
    teachers: 'Оқытушылар',
    rooms: 'Аудиториялар',
    students: 'Студенттер',
    reviews: 'Тексерілетін жұмыстар',
    goJournal: 'Журналды ашу',
    timetable: 'Толық кесте',
    due: 'Тапсыру мерзімдері',
    allTasks: 'Барлық тапсырмалар',
    allDone: 'Ашық тапсырмалар жоқ',
    noLessons: 'Кестеде әзірге сабақ жоқ',
    filters: 'Сабақ сүзгілері',
    today: 'Бүгін',
    coursePlan: 'Оқу жоспары бойынша',
    teaching: 'Сізге бекітілген',
    goPeople: 'Пайдаланушылар мен топтар',
    studentWork: 'Студенттердің жұмыстары',
    submitted: 'Тапсырылған жұмыстар',
    agenda: 'Алдағы сабақтар',
    week: 'Сабақ кестесі',
    remaining: 'Қалды',
    noReviews: 'Барлық жіберілген жұмыс тексерілді',
  },
  en: {
    greeting: 'Welcome back',
    average: 'Average class mark',
    outOf: 'out of 100',
    gradebook: 'My grades',
    courses: 'Subjects',
    classGroups: 'My teaching groups',
    groups: 'Study groups',
    teachers: 'Instructors',
    rooms: 'Classrooms',
    students: 'Students',
    reviews: 'Work to review',
    goJournal: 'Open gradebook',
    timetable: 'Full schedule',
    due: 'Assignment deadlines',
    allTasks: 'All assignments',
    allDone: 'No open assignments',
    noLessons: 'No classes scheduled',
    filters: 'Class filters',
    today: 'Today',
    coursePlan: 'In your curriculum',
    teaching: 'Assigned to you',
    goPeople: 'People and groups',
    studentWork: 'Student work',
    submitted: 'Submitted work',
    agenda: 'Upcoming classes',
    week: 'Schedule',
    remaining: 'Remaining',
    noReviews: 'All submitted work has been reviewed',
  },
};

type Metric = {
  label: string;
  value: string | number;
  icon: string;
  detail?: string;
  href?: string;
  linkText?: string;
  unit?: string;
  percent?: number;
};

export function DashboardHeader({
  metrics,
  action,
}: {
  metrics: [Metric, Metric, Metric];
  action?: ReactNode;
}) {
  const { user, now } = useStudyHub();
  const { locale } = useI18n();
  const name = user?.givenName || user?.name.split(' ')[0];
  const date = new Date(now);
  const weekday = formatWeekday(dateKey(date), locale, 'long');
  return (
    <div className={styles.summary}>
      <header className={styles.welcome}>
        <div>
          <time dateTime={date.toISOString()}>
            {weekday}, {formatDate(date.toISOString(), locale)}
          </time>
          <h1>
            {dashboardLabels[locale].greeting}
            {name && `, ${name}`}
          </h1>
        </div>
      </header>
      <dl className={styles.metrics}>
        {metrics.map((metric, i) => (
          <div
            key={metric.label}
            className={i === 0 ? styles.heroMetric : styles.metric}
            data-ring={metric.percent === undefined ? undefined : 'true'}
          >
            <dt>
              {metric.percent !== undefined ? (
                <span
                  aria-hidden="true"
                  className={styles.ring}
                  style={{
                    backgroundImage: `conic-gradient(from 0deg, #6556f4 0%, #aca9ff ${metric.percent}%, var(--line) ${metric.percent}% 100%)`,
                  }}
                >
                  <span>{metric.percent}%</span>
                </span>
              ) : (
                <span className={styles.metricIcon}>
                  <Icon name={metric.icon} />
                </span>
              )}
              {metric.label}
            </dt>
            <dd>
              {metric.value}
              {metric.unit && <small>{metric.unit}</small>}
            </dd>
            {metric.href && metric.linkText ? (
              <dd className={styles.metricFooter}>
                <Link href={metric.href}>
                  {metric.linkText}
                  <Icon name="arrow" className="sm" />
                </Link>
              </dd>
            ) : (
              metric.detail && <dd className={styles.metricFooter}>{metric.detail}</dd>
            )}
          </div>
        ))}
      </dl>
      {action && <div className={styles.headerAction}>{action}</div>}
    </div>
  );
}

export function DashboardPanel({
  title,
  href,
  linkText,
  children,
  icon,
  extra,
}: {
  title: string;
  href?: string;
  linkText?: string;
  children: ReactNode;
  icon: string;
  extra?: ReactNode;
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHead}>
        <h2>
          <span className={styles.panelIcon}>
            <Icon name={icon} />
          </span>
          {title}
        </h2>
        {href && linkText && (
          <Link href={href}>
            {linkText}
            <Icon name="arrow" className="sm" />
          </Link>
        )}
      </div>
      {extra}
      {children}
    </section>
  );
}

export function DashboardAgenda({ lessons, filters }: { lessons: Lesson[]; filters?: ReactNode }) {
  const { data, user, now } = useStudyHub();
  const { t, locale } = useI18n();
  const copy = dashboardLabels[locale];
  const today = dateKey(new Date(now));
  let firstDay = '';
  for (const lesson of lessons) {
    const day = lessonDay(lesson);
    if (
      !lesson.archivedAt &&
      lesson.status !== 'cancelled' &&
      day >= today &&
      (!firstDay || day < firstDay)
    )
      firstDay = day;
  }
  const agenda = lessons
    .filter(
      (l) => firstDay && lessonDay(l) === firstDay && !l.archivedAt && l.status !== 'cancelled',
    )
    .sort((a, b) => lessonSortKey(a, data.lessons).localeCompare(lessonSortKey(b, data.lessons)));
  return (
    <DashboardPanel
      title={firstDay === today ? copy.today : copy.agenda}
      icon="clock"
      extra={filters}
    >
      {agenda.length ? (
        <>
          <p className={styles.day}>{formatDate(firstDay, locale)}</p>
          <ol className={styles.agenda}>
            {agenda.slice(0, 5).map((lesson) => {
              const schedule = lessonSchedule(lesson, data.lessons);
              const topic =
                data.subjects.find((s) => s.id === lesson.subjectId)?.name || t('Предмет');
              const room = data.rooms.find((r) => r.id === schedule.roomId);
              const person =
                user?.role === 'student'
                  ? data.users.find((u) => u.id === lesson.teacherId)
                  : data.groups.find((g) => g.id === lesson.groupId);
              const current = lessonStatus(lesson, now) === 'current';
              const own = lesson.teacherId === user?.id;
              return (
                <li key={lesson.id} className={styles.agendaRow}>
                  <span className={styles.slotTime}>
                    <strong>{schedule.startsAt ? formatTime(schedule.startsAt) : t('СРСП')}</strong>
                    {schedule.endsAt && <small>{formatTime(schedule.endsAt)}</small>}
                  </span>
                  <div className={styles.agendaSubject}>
                    {own ? (
                      <Link
                        href={
                          lesson.kind === 'srsp'
                            ? '/assignments'
                            : `/journal?lesson=${encodeURIComponent(lesson.id)}`
                        }
                      >
                        {topic}
                      </Link>
                    ) : (
                      <strong>{topic}</strong>
                    )}
                    <span>{[room?.name, person?.name].filter(Boolean).join(' · ')}</span>
                    <CampusDirections
                      room={room}
                      showAddress={
                        !room?.buildingAddress || !room.name.includes(room.buildingAddress)
                      }
                    />
                  </div>
                  <span className={styles.kind} data-kind={current ? 'current' : lesson.kind}>
                    {t(academicTypeLabel(lesson.kind, locale))}
                    {current && ` · ${t('Сейчас')}`}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <p className={styles.empty}>{copy.noLessons}</p>
      )}
    </DashboardPanel>
  );
}

export function DashboardWeek({ lessons }: { lessons: Lesson[] }) {
  const { data, now } = useStudyHub();
  const { locale } = useI18n();
  const labels = dashboardLabels[locale];
  const today = dateKey(new Date(now));
  const stamp = Date.parse(today);
  const weekday = (new Date(stamp).getUTCDay() + 6) % 7;
  const dayMs = 86_400_000;
  const currentMonday = stamp - weekday * dayMs;
  const nextMonday = currentMonday + 7 * dayMs;
  const nextMondayKey = new Date(nextMonday).toISOString().slice(0, 10);
  const contactLessons = lessons.filter(
    (lesson) =>
      lesson.kind !== 'srsp' &&
      !lesson.archivedAt &&
      lesson.status !== 'cancelled' &&
      lesson.startsAt,
  );
  const useNextWeek =
    weekday > 4 &&
    !contactLessons.some((lesson) => {
      const day = lessonDay(lesson);
      return day >= today && day < nextMondayKey;
    });
  const monday = useNextWeek ? nextMonday : currentMonday;
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(monday + i * dayMs).toISOString().slice(0, 10),
  );
  const scheduled = contactLessons.filter((lesson) => days.includes(lessonDay(lesson)));
  const columns = days.filter((day, i) => i < 5 || scheduled.some((l) => lessonDay(l) === day));
  const articles = columns.map((day) =>
    scheduled
      .filter((l) => lessonDay(l) === day)
      .sort((a, b) => (a.startsAt || '').localeCompare(b.startsAt || '')),
  );
  return (
    <DashboardPanel
      title={labels.week}
      icon="calendar"
      href="/schedule"
      linkText={labels.timetable}
    >
      <p className={styles.day}>
        {formatDate(columns[0], locale)} – {formatDate(columns[columns.length - 1], locale)}
      </p>
      <div className={styles.weekScroll} role="region" aria-label={labels.week} tabIndex={0}>
        <div
          className={styles.week}
          style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(6.5rem, 1fr))` }}
        >
          {columns.map((day, i) => (
            <div key={day} className={styles.weekColumn}>
              <time
                className={styles.weekDay}
                dateTime={day}
                data-today={day === today || undefined}
              >
                {formatWeekday(day, locale)}
                <small>{Number(day.slice(8))}</small>
              </time>
              {articles[i].length ? (
                articles[i].slice(0, 2).map((l) => {
                  const subject = data.subjects.find((s) => s.id === l.subjectId)?.name || '';
                  return (
                    <div
                      key={l.id}
                      className={styles.weekLesson}
                      data-kind={l.kind}
                      title={`${subject} · ${formatTime(l.startsAt)}–${formatTime(l.endsAt)}`}
                    >
                      <strong>{subject}</strong>
                      <small>{formatTime(l.startsAt)}</small>
                    </div>
                  );
                })
              ) : (
                <span className={styles.weekEmpty}>—</span>
              )}
              {articles[i].length > 2 && (
                <span className={styles.more}>+{articles[i].length - 2}</span>
              )}
            </div>
          ))}
        </div>
      </div>
    </DashboardPanel>
  );
}

export function DashboardAnnouncements() {
  const { t, locale } = useI18n();
  const { data } = useStudyHub();
  const ordered = [...data.announcements].sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt),
  );
  const [lead, ...others] = ordered;
  return (
    <section className={styles.announcement} data-photo={lead ? 'true' : undefined}>
      <h2>
        <Icon name="megaphone" className="sm" />
        {t('Объявления')}
      </h2>
      {lead ? (
        <>
          <article className={styles.leadNotice}>
            <time dateTime={lead.publishedAt}>{formatDate(lead.publishedAt, locale)}</time>
            <h3>{lead.title}</h3>
            {lead.body.length > 240 ? (
              <details className={styles.fullNotice}>
                <summary>{t('Подробнее')}</summary>
                <p>{lead.body}</p>
              </details>
            ) : (
              <p>{lead.body}</p>
            )}
          </article>
          {others.map((item) => (
            <details key={item.id} className={styles.otherNotice}>
              <summary>{item.title}</summary>
              <time dateTime={item.publishedAt}>{formatDate(item.publishedAt, locale)}</time>
              <p>{item.body}</p>
            </details>
          ))}
        </>
      ) : (
        <p className={styles.empty}>{t('Новых объявлений нет')}</p>
      )}
    </section>
  );
}

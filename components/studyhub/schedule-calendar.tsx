'use client';

import { useState, type CSSProperties } from 'react';
import type { Lesson } from '@/lib/studyhub/api-contract';
import { calendarCopy } from '@/lib/studyhub/buildings';
import { calendarLayout, campusMinute } from '@/lib/studyhub/calendar-layout';
import {
  formatDate,
  formatTime,
  formatWeekday,
  lessonKindLabel,
} from '@/lib/studyhub/client-utils';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Modal } from './shared';
import { CampusDirections } from './campus-directions';
import styles from './schedule-calendar.module.css';

export function ScheduleCalendar({
  dates,
  lessonsByDay,
  today,
  selected,
  onDay,
  onEdit,
}: {
  dates: string[];
  lessonsByDay: Map<string, Lesson[]>;
  today: string;
  selected: string;
  onDay: (date: string) => void;
  onEdit?: (lesson: Lesson) => void;
}) {
  const { data, now } = useStudyHub();
  const { locale, t } = useI18n();
  const copy = calendarCopy[locale];
  const [details, setDetails] = useState<Lesson[]>([]);
  const week = dates.length > 1;
  const days = dates
    .filter((day, i) => i < 5 || day === selected || !!lessonsByDay.get(day)?.length)
    .map((day) => {
      const lessons = lessonsByDay.get(day) || [];
      return {
        day,
        clusters: calendarLayout(lessons),
        independent: lessons.filter((l) => l.kind === 'srsp' || !l.startsAt),
      };
    });
  const clusters = days.flatMap((d) => d.clusters);
  const begin = Math.floor(Math.min(480, ...clusters.map((c) => c.start)) / 60) * 60;
  const finish = Math.ceil(Math.max(1080, ...clusters.map((c) => c.end)) / 60) * 60;
  const current = campusMinute(new Date(now).toISOString());
  const subjects = new Map(data.subjects.map((s) => [s.id, s.name]));
  const groups = new Map(data.groups.map((g) => [g.id, g.name]));
  const rooms = new Map(data.rooms.map((r) => [r.id, r]));
  const roomLabel = (lesson: Lesson) => {
    const room = lesson.roomId && rooms.get(lesson.roomId);
    return room ? [room.buildingName, room.number || room.name].filter(Boolean).join(' · ') : '';
  };
  const clockLabel = (lesson: Lesson) =>
    lesson.startsAt && lesson.endsAt
      ? formatTime(lesson.startsAt) + '–' + formatTime(lesson.endsAt)
      : '';
  const title = (lesson: Lesson) => subjects.get(lesson.subjectId) || t('Предмет');
  const position = (start: number, end: number, column: number, count: number): CSSProperties => ({
    top: ((start - begin) / (finish - begin)) * 100 + '%',
    height: ((end - start) / (finish - begin)) * 100 + '%',
    insetInlineStart: (column / count) * 100 + '%',
    width: 100 / count + '%',
  });
  const maxColumns = week ? 2 : 3;
  return (
    <>
      <section className={styles.calendar} aria-label={t('Расписание')}>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label={t('Расписание')}>
          <div
            className={styles.grid}
            style={{ '--days': days.length, '--hours': (finish - begin) / 60 } as CSSProperties}
          >
            <span className={styles.corner} />
            {days.map(({ day }) => (
              <button
                type="button"
                key={day}
                className={styles.date}
                onClick={() => onDay(day)}
                aria-label={copy.openDay + ' · ' + formatDate(day, locale)}
                data-today={day === today || undefined}
                aria-current={day === today ? 'date' : undefined}
              >
                <span>{formatWeekday(day, locale)}</span>
                <strong>{Number(day.slice(-2))}</strong>
              </button>
            ))}
            {days.some((d) => d.independent.length > 0) && (
              <>
                <span className={styles.untimedLabel}>{t('СРСП')}</span>
                {days.map(({ day, independent }) => (
                  <div key={day} className={styles.untimedDay}>
                    {independent.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDetails(independent)}
                        title={independent.map(title).join(' · ')}
                      >
                        <strong>
                          {independent.length > 1
                            ? t('СРСП') + ' · ' + independent.length
                            : title(independent[0])}
                        </strong>
                        <span>{copy.untimed}</span>
                      </button>
                    )}
                  </div>
                ))}
              </>
            )}
            <div className={styles.hours}>
              {Array.from({ length: (finish - begin) / 60 }, (_, i) => (
                <time key={i}>{String(begin / 60 + i).padStart(2, '0')}:00</time>
              ))}
            </div>
            {days.map(({ day, clusters: placed }) => (
              <div key={day} className={styles.day} data-today={day === today || undefined}>
                {placed.map((cluster) =>
                  cluster.columns > maxColumns ? (
                    <button
                      key={cluster.events[0].lesson.id}
                      type="button"
                      className={styles.event}
                      data-kind="combined"
                      style={position(cluster.start, cluster.end, 0, 1)}
                      onClick={() => setDetails(cluster.events.map((e) => e.lesson))}
                    >
                      <strong>
                        {copy.lessons} · {cluster.events.length}
                      </strong>
                      <span>{formatTime(cluster.events[0].lesson.startsAt)}</span>
                    </button>
                  ) : (
                    cluster.events.map(({ lesson, start, end, column }) => (
                      <button
                        key={lesson.id}
                        type="button"
                        className={styles.event}
                        data-kind={lesson.kind}
                        data-cancelled={lesson.status === 'cancelled' || undefined}
                        style={position(start, end, column, cluster.columns)}
                        onClick={() => setDetails([lesson])}
                        aria-label={[title(lesson), clockLabel(lesson), roomLabel(lesson)]
                          .filter(Boolean)
                          .join(' · ')}
                        title={[title(lesson), clockLabel(lesson), roomLabel(lesson)]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        <strong>{title(lesson)}</strong>
                        <span>{roomLabel(lesson) || t(lessonKindLabel(lesson.kind))}</span>
                      </button>
                    ))
                  ),
                )}
                {day === today && current >= begin && current < finish && (
                  <span
                    aria-hidden="true"
                    className={styles.now}
                    style={{ top: ((current - begin) / (finish - begin)) * 100 + '%' }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
      {details.length > 0 && (
        <Modal title={formatDate(details[0].date, locale)} onClose={() => setDetails([])}>
          <div className={styles.detailList}>
            {details.map((lesson) => (
              <article key={lesson.id}>
                <span>
                  {[
                    t(lessonKindLabel(lesson.kind)),
                    clockLabel(lesson),
                    lesson.status === 'cancelled' && t('Отменено'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <h3>{title(lesson)}</h3>
                <p>
                  {[
                    groups.get(lesson.groupId),
                    data.users.find((u) => u.id === lesson.teacherId)?.name,
                    roomLabel(lesson),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {lesson.note && <p>{lesson.note}</p>}
                {lesson.roomId && <CampusDirections room={rooms.get(lesson.roomId)} />}
                {onEdit && (
                  <button
                    className="button small"
                    onClick={() => {
                      setDetails([]);
                      onEdit(lesson);
                    }}
                  >
                    {t('Изменить занятие')}
                  </button>
                )}
              </article>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

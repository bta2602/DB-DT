'use client';

import { CampusDirections } from './campus-directions';
import { streamLabel } from '@/lib/studyhub/group-cohorts.mjs';

import { useId, useState } from 'react';
import type { Lesson } from '@/lib/studyhub/api-contract';
import {
  formatTime,
  lessonKindLabel,
  lessonSchedule,
  lessonStatus,
  statusNames,
} from '@/lib/studyhub/client-utils';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Badge, Icon } from './shared';
import styles from './schedule.module.css';

export function ScheduleLessonCard({
  lesson,
  onEdit,
  now,
}: {
  lesson: Lesson;
  onEdit?: (lesson: Lesson) => void;
  now?: number;
}) {
  const { t, locale } = useI18n();
  const { data, now: snapshotTime } = useStudyHub();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const detailsId = `${id}-details`;
  const subjectId = `${id}-subject`;
  const subject = data.subjects.find((item) => item.id === lesson.subjectId)?.name || '—';
  const status = lessonStatus(lesson, now ?? snapshotTime);
  const schedule = lessonSchedule(lesson, data.lessons);
  const stream = data.groups.find((item) => item.id === lesson.groupId);
  const group = stream ? streamLabel(stream, locale) : undefined;
  const room = schedule.roomId ? data.rooms.find((item) => item.id === schedule.roomId) : null;

  return (
    <article className={styles.lesson} data-status={status} data-kind={lesson.kind}>
      <button
        type="button"
        className={styles.summary}
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className={styles.time}>
          {schedule.startsAt ? (
            <time dateTime={schedule.startsAt}>{formatTime(schedule.startsAt)}</time>
          ) : (
            <span>—</span>
          )}
          {schedule.endsAt && (
            <small>
              <time dateTime={schedule.endsAt}>{formatTime(schedule.endsAt)}</time>
            </small>
          )}
        </span>
        <span className={styles.subject}>
          <strong id={subjectId}>{subject}</strong>
          <span className={styles.metadata}>
            <span>{t(lessonKindLabel(lesson.kind))}</span>
            {group && <span>{group}</span>}
            {room && (
              <span className={styles.room}>
                <Icon name="pin" className="sm" />
                {room.number ? `${t('Аудитория')} ${room.number}` : room.name}
              </span>
            )}
          </span>
        </span>
        <Badge kind={status === 'current' ? '' : status === 'cancelled' ? 'red' : 'neutral'}>
          {t(statusNames[status])}
        </Badge>
        <span className={styles.disclosure}>
          <span>{expanded ? t('Свернуть') : t('Подробнее')}</span>
          <Icon name="down" className="sm" />
        </span>
      </button>
      <div id={detailsId} className={styles.details} hidden={!expanded}>
        <dl aria-labelledby={subjectId}>
          <div>
            <dt>{t('Преподаватель')}</dt>
            <dd>{data.users.find((item) => item.id === lesson.teacherId)?.name || '—'}</dd>
          </div>
          <div>
            <dt>{t('Группа')}</dt>
            <dd>{group || '—'}</dd>
          </div>
          {schedule.roomId && (
            <div>
              <dt>{t('Аудитория')}</dt>
              <dd>{room?.name || '—'}</dd>
              {room?.buildingAddress && (
                <dd>
                  <CampusDirections room={room} roomNameShown />
                </dd>
              )}
            </div>
          )}
          {lesson.note && (
            <div>
              <dt>{t('Примечание')}</dt>
              <dd>{lesson.note}</dd>
            </div>
          )}
        </dl>
        {onEdit && (
          <button
            type="button"
            className="button small"
            onClick={() => onEdit(lesson)}
            aria-label={t('Изменить занятие: {name}', { name: subject })}
          >
            <Icon name="edit" className="sm" />
            {t('Изменить занятие')}
          </button>
        )}
      </div>
    </article>
  );
}

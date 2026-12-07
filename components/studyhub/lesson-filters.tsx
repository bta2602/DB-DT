'use client';

import type { User } from '@/lib/studyhub/api-contract';
import { calendarCopy, roomBuildings } from '@/lib/studyhub/buildings';
import {
  scheduleFilterLabels,
  type scheduleScope,
  type ScheduleFilters,
} from '@/lib/studyhub/schedule-filters';
import { useI18n } from './preferences';
import { SearchSelect } from './search-select';
import { Select } from './select';
import { Field } from './shared';

export function LessonFilters({
  filters,
  onChange,
  scope,
  user,
  full = false,
  disabled = false,
  resetKey = 0,
}: {
  filters: ScheduleFilters;
  onChange: (next: ScheduleFilters) => void;
  scope: ReturnType<typeof scheduleScope>;
  user: User | null;
  full?: boolean;
  disabled?: boolean;
  resetKey?: number;
}) {
  const { t, locale } = useI18n();
  const labels = scheduleFilterLabels[locale];
  const select = (key: keyof ScheduleFilters) => (event: React.ChangeEvent<HTMLSelectElement>) =>
    onChange({ ...filters, [key]: event.target.value });
  return (
    <>
      {user?.role !== 'student' && (
        <SearchSelect
          autoMatch
          resetKey={resetKey}
          label={t('Группа')}
          options={scope.groups}
          placeholder={t('Все группы')}
          value={filters.group}
          disabled={disabled}
          onChange={(value) => onChange({ ...filters, group: value })}
        />
      )}
      {user?.role !== 'teacher' && (
        <SearchSelect
          resetKey={resetKey}
          label={t('Преподаватель')}
          options={scope.teachers}
          placeholder={labels.allTeachers}
          value={filters.teacher}
          disabled={disabled}
          onChange={(value) => onChange({ ...filters, teacher: value })}
        />
      )}
      <SearchSelect
        resetKey={resetKey}
        label={t('Предмет')}
        options={scope.subjects}
        placeholder={labels.allSubjects}
        value={filters.subject}
        disabled={disabled}
        onChange={(value) => onChange({ ...filters, subject: value })}
      />
      {full && (
        <>
          {(user?.role === 'admin' || user?.role === 'dean') && (
            <Field label={calendarCopy[locale].building}>
              <Select
                disabled={disabled}
                value={filters.building || ''}
                onChange={(event) =>
                  onChange({ ...filters, building: event.target.value, room: '' })
                }
              >
                <option value="">{calendarCopy[locale].allBuildings}</option>
                {roomBuildings(scope.rooms).map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <SearchSelect
            resetKey={resetKey}
            label={t('Аудитория')}
            options={scope.rooms.filter(
              (room) => !filters.building || room.buildingId === filters.building,
            )}
            placeholder={labels.allRooms}
            value={filters.room}
            disabled={disabled}
            onChange={(value) => onChange({ ...filters, room: value })}
          />
          <Field label={t('Тип занятия')}>
            <Select disabled={disabled} value={filters.kind} onChange={select('kind')}>
              <option value="">{labels.allKinds}</option>
              {scope.kinds.map((kind) => (
                <option key={kind} value={kind}>
                  {kind === 'lecture' || kind === 'practice' ? labels[kind] : t(kind)}
                </option>
              ))}
            </Select>
          </Field>
        </>
      )}
    </>
  );
}

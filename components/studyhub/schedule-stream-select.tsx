'use client';

import type { Group } from '@/lib/studyhub/api-contract';
import { streamLabel } from '@/lib/studyhub/group-cohorts.mjs';
import { useI18n } from './preferences';
import { Field } from './shared';
import { Select } from './select';

export function ScheduleStreamSelect({
  members,
  value,
  onChange,
}: {
  members: Group[];
  value: string;
  onChange: (value: string) => void;
}) {
  const { t, locale } = useI18n();
  if (members.length < 2) return null;
  return (
    <Field label={t('Подгруппа')}>
      <Select required value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{t('Выберите значение')}</option>
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {streamLabel(member, locale)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { useStudyHub } from './context';

type Display = { layout: 'list' | 'grid'; period: 'day' | 'week'; scope: 'mine' | 'school' };
type Saved = { [K in keyof Display]: Display[K] | null };
const endpoint = '/api/schedule-preferences';
const defaults: Saved = { layout: null, period: null, scope: null };

export function useScheduleDisplay(enabled = true) {
  const { user, request, notify } = useStudyHub();
  const profileId = enabled ? user?.id : undefined;
  const generation = useRef(0);
  const saving = useRef(false);
  const [record, setRecord] = useState({ owner: '', values: defaults, busy: false });
  useEffect(() => {
    const active = ++generation.current;
    saving.current = false;
    if (profileId) {
      request<Saved>(endpoint)
        .then((values) => {
          if (generation.current === active) setRecord({ owner: profileId, values, busy: false });
        })
        .catch(() => {
          if (generation.current !== active) return;
          setRecord({ owner: profileId, values: defaults, busy: false });
          notify('Не удалось загрузить настройки расписания.');
        });
    }
    return () => {
      generation.current = active + 1;
    };
  }, [profileId, request, notify]);
  const current = !!profileId && record.owner === profileId;
  async function choose<K extends keyof Display>(key: K, value: Display[K]) {
    if (!current || saving.current) return false;
    const active = generation.current;
    saving.current = true;
    setRecord({ ...record, busy: true, values: { ...record.values, [key]: value } });
    try {
      const values = await request<Saved>(endpoint, {
        method: 'PATCH',
        body: { profileId, key, value },
      });
      if (generation.current !== active) return false;
      setRecord({ owner: profileId, values, busy: false });
      return true;
    } catch {
      if (generation.current === active) {
        setRecord(record);
        notify('Не удалось сохранить настройки расписания. Повторите выбор.');
      }
      return false;
    } finally {
      if (generation.current === active) saving.current = false;
    }
  }
  return { values: current ? record.values : defaults, ready: current && !record.busy, choose };
}

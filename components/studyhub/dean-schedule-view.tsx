'use client';

import type { DeanScheduleView } from '@/lib/studyhub/schedule-filters';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import type { useScheduleDisplay } from './use-schedule-display';
import { useBrowserStorage } from './use-browser-storage';

const labels = {
  ru: { scope: 'Чьё расписание', mine: 'Мои занятия', school: 'Моя высшая школа' },
  kk: { scope: 'Кімнің кестесі', mine: 'Менің сабақтарым', school: 'Менің жоғары мектебім' },
  en: { scope: 'Schedule scope', mine: 'My classes', school: 'My school' },
};

export function useDeanScheduleView(display: ReturnType<typeof useScheduleDisplay>) {
  const { user } = useStudyHub();
  const legacy = useBrowserStorage<DeanScheduleView>({
    userId: user?.role === 'dean' ? user.id : null,
    area: 'filters',
    entityId: 'dean-schedule-view',
    fallback: 'school',
    validate: (value): value is DeanScheduleView => value === 'mine' || value === 'school',
  });
  return {
    value: display.values.scope ?? legacy.value,
    ready: display.ready && legacy.ready,
    setValue: (value: DeanScheduleView) => display.choose('scope', value),
  };
}

export function DeanViewSwitch({
  state,
  onChange,
}: {
  state: ReturnType<typeof useDeanScheduleView>;
  onChange?: () => void;
}) {
  const { locale } = useI18n();
  const l = labels[locale];
  return (
    <div className="report-tabs" role="group" aria-label={l.scope}>
      {(['mine', 'school'] as const).map((key) => (
        <button
          key={key}
          type="button"
          disabled={!state.ready}
          aria-pressed={state.value === key}
          onClick={async () => {
            if (state.value !== key && await state.setValue(key)) onChange?.();
          }}
        >
          {l[key]}
        </button>
      ))}
    </div>
  );
}

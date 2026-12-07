'use client';

import type { Room } from '@/lib/studyhub/api-contract';
import { useI18n } from './preferences';
import { Icon } from './shared';

export function CampusDirections({
  room,
  showAddress = true,
}: {
  room?: Room;
  showAddress?: boolean;
}) {
  const { t } = useI18n();
  const address = room?.buildingAddress?.trim();
  if (!address) return null;
  const target = 'https://2gis.kz/astana/search/' + encodeURIComponent(address);
  return (
    <span className="campus-directions">
      {showAddress && <span>{address}</span>}
      <a
        href={target}
        target="_blank"
        rel="noopener noreferrer"
        title={t('Открыть в 2ГИС') + ' · ' + address}
        onClick={(e) => {
          if (!window.confirm(t('Открыть адрес «{address}» в 2ГИС?', { address })))
            e.preventDefault();
        }}
      >
        <Icon name="pin" className="sm" />
        {t('Открыть в 2ГИС')}
      </a>
    </span>
  );
}

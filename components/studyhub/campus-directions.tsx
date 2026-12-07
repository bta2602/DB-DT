'use client';

import type { Room } from '@/lib/studyhub/api-contract';
import { useI18n } from './preferences';
import { Icon } from './shared';

export function CampusDirections({
  room,
  roomNameShown = false,
}: {
  room?: Room;
  roomNameShown?: boolean;
}) {
  const { t } = useI18n();
  const address = room?.buildingAddress?.trim();
  if (!room || !address) return null;
  // Seeded room names often contain the complete street address without the city.
  const street = address.replace(/^(?:г\.\s*)?(?:Астана|Astana),\s*/i, '').trim();
  const alreadyShown =
    roomNameShown && street.length > 0 && room.name.toLowerCase().includes(street.toLowerCase());
  const target = 'https://2gis.kz/astana/search/' + encodeURIComponent(address);
  return (
    <span className="campus-directions">
      {!alreadyShown && <span>{address}</span>}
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

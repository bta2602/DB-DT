import type { Room } from './api-contract';

export function roomBuildings(rooms: Room[]) {
  const names = new Map<string, string>();
  for (const room of rooms)
    if (room.buildingId && room.buildingName) names.set(room.buildingId, room.buildingName);
  return [...names]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export const calendarCopy = {
  ru: {
    building: 'Корпус',
    allBuildings: 'Все корпуса',
    pickBuilding: 'Выберите корпус',
    noBuilding: 'Высшей школе не назначен корпус с аудиториями.',
    untimed: 'Без времени',
    allDay: 'Самостоятельная работа',
    lessons: 'Занятия',
    openDay: 'Открыть день',
    groupCount: 'Ещё занятий',
  },
  kk: {
    building: 'Корпус',
    allBuildings: 'Барлық корпустар',
    pickBuilding: 'Корпусты таңдаңыз',
    noBuilding: 'Жоғары мектепке аудиториялары бар корпус бекітілмеген.',
    untimed: 'Уақытсыз',
    allDay: 'Өзіндік жұмыс',
    lessons: 'Сабақтар',
    openDay: 'Күнді ашу',
    groupCount: 'Басқа сабақтар',
  },
  en: {
    building: 'Building',
    allBuildings: 'All buildings',
    pickBuilding: 'Select a building',
    noBuilding: 'The school has no assigned building with classrooms.',
    untimed: 'Unscheduled time',
    allDay: 'Independent study',
    lessons: 'Classes',
    openDay: 'Open day',
    groupCount: 'More classes',
  },
} as const;

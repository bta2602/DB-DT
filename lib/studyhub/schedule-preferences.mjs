import { getDatabase } from '../../database/connection.mjs';
import { AuthError } from './auth-store.mjs';

const values = new Map([
  ['layout', ['grid', 'list']],
  ['period', ['day', 'week']],
  ['scope', ['mine', 'school']],
]);

export async function readSchedulePreferences(user) {
  const db = await getDatabase();
  return (
    (await db
      .prepare('SELECT layout,period,scope FROM auth_schedule_preferences WHERE profile_id=?')
      .get(user.id)) ?? { layout: null, period: null, scope: null }
  );
}

export async function saveSchedulePreference(user, input) {
  if (input.profileId !== user.id)
    throw new AuthError(409, 'PROFILE_CHANGED', 'Активный профиль изменился. Обновите страницу.');
  const { key, value } = input;
  if (!values.get(key)?.includes(value) || (key === 'scope' && user.role !== 'dean'))
    throw new AuthError(422, 'INVALID_PREFERENCE', 'Некорректный запрос.');
  const db = await getDatabase();
  // Each write touches only the chosen setting, including simultaneous writes from other devices.
  return db
    .prepare(
      `INSERT INTO auth_schedule_preferences(profile_id,${key}) VALUES(?,?)
    ON CONFLICT(profile_id) DO UPDATE SET ${key}=excluded.${key} RETURNING layout,period,scope`,
    )
    .get(user.id, value);
}

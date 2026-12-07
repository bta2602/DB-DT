// Only fictional accounts created by the campus seed scripts have illustrated portraits.
const campusFixture = /^(?:aiu-|x[12]-aiu-|u26-|t26-|demo-|academic-)/;
export function profileAvatarUrl(user) {
  if (user?.photoId) return '/api/profile/photos/' + encodeURIComponent(user.photoId);
  if (!campusFixture.test(user?.id ?? '')) return '/icon.svg';
  const ending = (user?.patronymic || '').toLowerCase();
  const family = (user?.familyName || '').toLowerCase();
  let series = null;
  if (/(кызы|қызы|ична|вна)$/u.test(ending)) series = 'f';
  else if (/(улы|ұлы|вич|ьич)$/u.test(ending)) series = 'm';
  else if (/(ова|ева|ёва|ская|цкая)$/u.test(family)) series = 'f';
  else if (/(ов|ев|ёв|ский|цкий)$/u.test(family)) series = 'm';
  if (!series) return '/avatars/neutral.webp';
  const name = (user?.name || '').normalize('NFC').toLowerCase().trim();
  let hash = 2166136261;
  for (const letter of name) hash = Math.imul(hash ^ letter.codePointAt(0), 16777619);
  const student = user.role === 'student';
  const number = ((hash >>> 0) % (student ? 12 : 4)) + (student ? 1 : 13);
  const portrait = series + '-' + String(number).padStart(2, '0');
  return '/avatars/' + portrait + '.webp' + (portrait === 'f-10' ? '?v=2' : '');
}

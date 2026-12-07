import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { preferenceValue } from './cookie-choice';
import { LOCALE_COOKIE, normalizeLocale, translate } from './i18n';

export async function pageMetadata(title: string): Promise<Metadata> {
  const cookieStore = await cookies();
  const locale = normalizeLocale(preferenceValue(cookieStore, LOCALE_COOKIE));
  return {
    title: `StudyHub · ${translate(title, locale)}`,
    description: translate(
      'Расписание, задания и единый журнал оценок в одном учебном пространстве.',
      locale,
    ),
  };
}

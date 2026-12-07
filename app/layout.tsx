import type { Viewport } from 'next';
import localFont from 'next/font/local';
import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { cookies } from 'next/headers';
import { StudyHubProvider } from '@/components/studyhub/context';
import { TeacherWorkspaceProvider } from '@/components/studyhub/teacher-context';
import { PreferencesProvider } from '@/components/studyhub/preferences';
import { SkipLink } from '@/components/studyhub/preference-controls';
import { LegalDialogProvider } from '@/components/studyhub/legal-dialog';
import { CookieNotice } from '@/components/studyhub/cookie-notice';
import { CHOICE_COOKIE, decodeChoice, preferenceValue } from '@/lib/studyhub/cookie-choice';
import {
  LOCALE_COOKIE,
  THEME_COOKIE,
  normalizeLocale,
  normalizeTheme,
  translate,
} from '@/lib/studyhub/i18n';
import { bootstrapFor, readSession } from '@/lib/studyhub/auth-store.mjs';
import { emptyData } from '@/lib/studyhub/client-utils';
import type { Bootstrap, Session } from '@/lib/studyhub/api-contract';
import './styles/tokens.css';
import './styles/styles.css';
import './styles/teacher.css';
import './styles/admin.css';
import './styles/publication.css';
import './globals.css';
import './styles/preferences.css';
import './styles/dark.css';
import './styles/table-tools.css';
import './styles/interface.css';
import './styles/hallmark.css';
import './styles/hallmark-shell.css';
import './styles/campus.css';
import './styles/campus-academic.css';
import './styles/campus-shell.css';
import './styles/workspace-tools.css';
import './styles/select-menus.css';

const inter = localFont({
  src: './fonts/InterVariable.woff2',
  variable: '--font-inter',
  display: 'swap',
  weight: '100 900',
});

export async function generateMetadata() {
  return pageMetadata('Учебное пространство');
}
export async function generateViewport(): Promise<Viewport> {
  const theme = normalizeTheme(preferenceValue(await cookies(), THEME_COOKIE));
  return { themeColor: theme === 'dark' ? '#131726' : '#eff1f8' };
}
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const locale = normalizeLocale(preferenceValue(cookieStore, LOCALE_COOKIE));
  const theme = normalizeTheme(preferenceValue(cookieStore, THEME_COOKIE));
  const choice = decodeChoice(cookieStore.get(CHOICE_COOKIE)?.value);
  const token = cookieStore.get('studyhub_session')?.value;
  const stored = token ? await readSession(token) : null;
  const initialSession = stored
    ? ({
        user: stored.user,
        ownBirthDate: stored.ownBirthDate,
        availableModes: stored.availableModes,
        accountEmail: stored.accountEmail,
        csrfToken: stored.csrfToken,
        demoEnabled: false,
        demoRoles: [],
      } as Session)
    : null;
  // Large staff timetables travel once as JSON instead of being embedded in the HTML and RSC payload.
  const deferWorkspace = Boolean(stored?.user && stored.user.role !== 'student');
  const initialData: Bootstrap =
    stored?.user && !deferWorkspace
      ? JSON.parse(JSON.stringify(await bootstrapFor(stored.user, { workspace: true })))
      : emptyData();
  // eslint-disable-next-line react-hooks/purity -- A single request-time clock snapshot is serialized for identical SSR and hydration.
  const initialNow = Date.now();
  return (
    <html lang={locale} data-theme={theme} className={inter.variable}>
      <body>
        <PreferencesProvider initialLocale={locale} initialTheme={theme} initialChoice={choice}>
          <LegalDialogProvider>
            <SkipLink />
            <CookieNotice />
            <StudyHubProvider
              initialSession={initialSession}
              deferWorkspace={deferWorkspace}
              initialData={initialData}
              initialNow={initialNow}
            >
              <TeacherWorkspaceProvider>{children}</TeacherWorkspaceProvider>
            </StudyHubProvider>
          </LegalDialogProvider>
        </PreferencesProvider>
        <noscript>
          {translate('Для работы StudyHUB включите JavaScript в браузере.', locale)}
        </noscript>
      </body>
    </html>
  );
}

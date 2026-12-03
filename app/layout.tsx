import type { Viewport } from 'next';
import localFont from 'next/font/local';
import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { cookies } from 'next/headers';
import { StudyHubProvider } from '@/components/studyhub/context';
import { TeacherWorkspaceProvider } from '@/components/studyhub/teacher-context';
import { PreferencesProvider } from '@/components/studyhub/preferences';
import { SkipLink } from '@/components/studyhub/preference-controls';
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

const inter = localFont({
  src: './fonts/InterVariable.woff2',
  variable: '--font-inter',
  display: 'swap',
  weight: '100 900',
});

export async function generateMetadata() {
  return pageMetadata('Учебное пространство');
}
export const viewport: Viewport = { themeColor: '#f7f4f1' };
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const locale = normalizeLocale(cookieStore.get(LOCALE_COOKIE)?.value);
  const theme = normalizeTheme(cookieStore.get(THEME_COOKIE)?.value);
  const token = cookieStore.get('studyhub_session')?.value;
  const stored = token ? await readSession(token) : null;
  const initialSession = stored
    ? ({
        user: stored.user,
        availableModes: stored.availableModes,
        accountEmail: stored.accountEmail,
        csrfToken: stored.csrfToken,
        demoEnabled: false,
        demoRoles: [],
      } as Session)
    : null;
  const initialData: Bootstrap = stored?.user
    ? JSON.parse(JSON.stringify(await bootstrapFor(stored.user, { workspace: true })))
    : emptyData();
  // eslint-disable-next-line react-hooks/purity -- A single request-time clock snapshot is serialized for identical SSR and hydration.
  const initialNow = Date.now();
  return (
    <html lang={locale} data-theme={theme} className={inter.variable}>
      <head>
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&amp;display=swap" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- This App Router root layout covers every route. */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400&amp;display=swap" />
      </head>
      <body>
        <PreferencesProvider initialLocale={locale} initialTheme={theme}>
          <SkipLink />
          <StudyHubProvider
            initialSession={initialSession}
            initialData={initialData}
            initialNow={initialNow}
          >
            <TeacherWorkspaceProvider>{children}</TeacherWorkspaceProvider>
          </StudyHubProvider>
        </PreferencesProvider>
        <noscript>
          {translate('Для работы StudyHUB включите JavaScript в браузере.', locale)}
        </noscript>
      </body>
    </html>
  );
}

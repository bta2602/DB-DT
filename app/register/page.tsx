import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { readSession } from '@/lib/studyhub/auth-store.mjs';
import { homeSection } from '@/lib/studyhub/client-utils';

export async function generateMetadata() {
  return pageMetadata('Регистрация');
}

export default async function Page() {
  const token = (await cookies()).get('studyhub_session')?.value;
  const user = token ? (await readSession(token))?.user : null;
  if (user) redirect('/' + homeSection(user.role, user.groupId));
  return <StudyHubApp section="register" />;
}

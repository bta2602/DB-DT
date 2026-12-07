import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { readSession } from '@/lib/studyhub/auth-store.mjs';
import { isAwaitingGroup } from '@/lib/studyhub/client-utils';
import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { DocumentsPage } from '@/components/studyhub/documents-page';

export async function generateMetadata() {
  return pageMetadata('Справки');
}

export default async function Page() {
  const token = (await cookies()).get('studyhub_session')?.value;
  const user = token ? (await readSession(token))?.user : null;
  if (isAwaitingGroup(user?.role, user?.groupId)) redirect('/welcome');
  return (
    <StudyHubApp section="documents">
      <DocumentsPage />
    </StudyHubApp>
  );
}

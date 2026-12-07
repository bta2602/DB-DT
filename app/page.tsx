import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { readSession } from '@/lib/studyhub/auth-store.mjs';
import { homeSection } from '@/lib/studyhub/client-utils';

export default async function HomePage() {
  const token = (await cookies()).get('studyhub_session')?.value;
  const user = token ? (await readSession(token))?.user : null;
  redirect(user ? '/' + homeSection(user.role, user.groupId) : '/login');
}

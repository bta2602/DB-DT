import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { WelcomePage } from '@/components/studyhub/welcome-page';
import { pageMetadata } from '@/lib/studyhub/page-metadata';

export async function generateMetadata() {
  return pageMetadata('Знакомство с университетом');
}
export default function Page() {
  return (
    <StudyHubApp section="welcome">
      <WelcomePage />
    </StudyHubApp>
  );
}

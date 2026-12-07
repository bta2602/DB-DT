import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { SupportPage } from '@/components/studyhub/support-page';
export async function generateMetadata() {
  return pageMetadata('Айна');
}
export default function Page() {
  return (
    <StudyHubApp section="support">
      <SupportPage />
    </StudyHubApp>
  );
}

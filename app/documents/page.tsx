import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { DocumentsPage } from '@/components/studyhub/documents-page';

export async function generateMetadata() {
  return pageMetadata('Справки и транскрипт');
}

export default function Page() {
  return (
    <StudyHubApp section="documents">
      <DocumentsPage />
    </StudyHubApp>
  );
}

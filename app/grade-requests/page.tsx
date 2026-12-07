import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { GradeRequests } from '@/components/studyhub/grade-requests';
export async function generateMetadata() {
  return pageMetadata('Запросы на исправление');
}
export default function Page() {
  return (
    <StudyHubApp section="grade-requests">
      <GradeRequests />
    </StudyHubApp>
  );
}

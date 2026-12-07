import { pageMetadata } from '@/lib/studyhub/page-metadata';
import { StudyHubApp } from '@/components/studyhub/studyhub-app';
import { StatisticsPage } from '@/components/studyhub/statistics-page';

export async function generateMetadata() {
  return pageMetadata('Статистика');
}

export default function Page() {
  return (
    <StudyHubApp section="statistics">
      <StatisticsPage />
    </StudyHubApp>
  );
}

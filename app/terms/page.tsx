import { LegalDocument } from '@/components/studyhub/legal-page';
import { pageMetadata } from '@/lib/studyhub/page-metadata';

export const generateMetadata = () => pageMetadata('Условия использования');

export default function Page() {
  return <LegalDocument page="terms" />;
}

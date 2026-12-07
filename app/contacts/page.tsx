import { LegalDocument } from '@/components/studyhub/legal-page';
import { pageMetadata } from '@/lib/studyhub/page-metadata';

export const generateMetadata = () => pageMetadata('Контакты и реквизиты');

export default function Page() {
  return <LegalDocument page="contacts" />;
}

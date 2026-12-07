import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { readIssuedRecord } from '@/lib/studyhub/issued-records';
import { RecordPaper } from '@/components/studyhub/record-paper';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'StudyHub',
  robots: { index: false, follow: false, noarchive: true },
  referrer: 'no-referrer',
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const issued = await readIssuedRecord(token);
  if (!issued) notFound();
  return (
    <main id="main" tabIndex={-1} className="verified-record" lang={issued.language}>
      <RecordPaper {...issued} />
    </main>
  );
}

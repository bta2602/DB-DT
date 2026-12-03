import { periodMarksMutation, semesterJournalRead } from '@/lib/studyhub/auth-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const PUT = periodMarksMutation;
export const GET = semesterJournalRead;

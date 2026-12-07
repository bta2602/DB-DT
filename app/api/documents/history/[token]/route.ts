import type { NextRequest } from 'next/server';
import { historicalDocument } from '@/lib/studyhub/auth-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  return historicalDocument(request, (await params).token);
}

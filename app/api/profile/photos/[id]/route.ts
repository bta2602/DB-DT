import type { NextRequest } from 'next/server';
import { profilePhoto } from '@/lib/studyhub/auth-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return profilePhoto(request, (await params).id);
}

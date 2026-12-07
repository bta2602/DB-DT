import type { NextRequest } from 'next/server';
import { scheduleDraftRequest } from '@/lib/studyhub/auth-http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const POST = async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  scheduleDraftRequest(request, (await params).id);

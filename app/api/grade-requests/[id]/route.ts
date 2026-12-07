import type { NextRequest } from 'next/server';
import { gradePermissionMutation } from '@/lib/studyhub/auth-http';

export const runtime = 'nodejs';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return gradePermissionMutation(request, (await params).id);
}

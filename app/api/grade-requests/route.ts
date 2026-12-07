import type { NextRequest } from 'next/server';
import { gradePermissionList, gradePermissionMutation } from '@/lib/studyhub/auth-http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = gradePermissionList;
export function POST(request: NextRequest) {
  return gradePermissionMutation(request);
}

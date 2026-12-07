import { ownProfile, updateProfile } from '@/lib/studyhub/auth-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = ownProfile;
export const PATCH = updateProfile;

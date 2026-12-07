import Image from 'next/image';
import type { User } from '@/lib/studyhub/api-contract';
import { profileAvatarUrl } from '@/lib/studyhub/profile-avatar.mjs';
import styles from './profile-photo.module.css';

export function ProfileAvatar({
  user,
  preview,
  size = 40,
}: {
  user?: User | null;
  preview?: string;
  size?: number;
}) {
  return (
    <Image
      alt=""
      aria-hidden="true"
      src={preview || profileAvatarUrl(user)}
      width={size}
      height={size}
      unoptimized
      className={styles.portrait}
    />
  );
}

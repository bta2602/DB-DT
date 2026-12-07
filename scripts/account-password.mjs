import { randomBytes } from 'node:crypto';
import { meetsPasswordPolicy } from '../lib/studyhub/password-policy.mjs';

export function generateAccountPassword(bytes = 24) {
  let password;
  do {
    password = randomBytes(bytes).toString('base64url');
  } while (!meetsPasswordPolicy(password));
  return password;
}

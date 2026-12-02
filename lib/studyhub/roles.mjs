/** @param {string | null | undefined} role */
export function isInstructorRole(role) {
  return role === 'teacher' || role === 'dean';
}

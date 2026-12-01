// Account form validation (pure; shared by the UI and tests). Better Auth enforces the same password rules server-side.
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export function validateNewPassword(next: string, again: string, current?: string): string | null {
  if (next.length < PASSWORD_MIN) return `New password needs at least ${PASSWORD_MIN} characters`;
  if (next.length > PASSWORD_MAX) return `New password is too long (max ${PASSWORD_MAX})`;
  if (!next.trim()) return "New password can't be only spaces";
  if (next !== again) return "The two new passwords don't match";
  if (current != null && next === current) return "Pick a password different from the current one";
  return null;
}
/** Matches Better Auth's username plugin defaults: 3–30 of a-z 0-9 _ . */
export function validateUsername(u: string): string | null {
  if (u.length < 3) return "Username needs at least 3 characters";
  if (u.length > 30) return "Username is too long (max 30)";
  if (!/^[a-zA-Z0-9_.]+$/.test(u)) return "Username can only use letters, numbers, _ and .";
  return null;
}
export function validateEmail(e: string): string | null {
  if (!e) return "Email can't be empty";
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return "That doesn't look like an email address";
  return null;
}

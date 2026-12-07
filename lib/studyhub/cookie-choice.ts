export const CHOICE_COOKIE = 'studyhub_cookie_choice';
export const PREFERENCE_SECONDS = 365 * 24 * 60 * 60;
export type CookieChoice = 'essential' | 'preferences';

export function decodeChoice(value?: string): CookieChoice | null {
  if (value === 'v1.essential') return 'essential';
  if (value === 'v1.preferences') return 'preferences';
  return null;
}

type CookieReader = { get(name: string): { value: string } | undefined };

export function preferenceValue(jar: CookieReader, name: string) {
  if (decodeChoice(jar.get(CHOICE_COOKIE)?.value) === 'preferences') return jar.get(name)?.value;
}

export function currentChoice() {
  try {
    const prefix = CHOICE_COOKIE + '=';
    const entry = document.cookie
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(prefix));
    return decodeChoice(entry?.slice(prefix.length));
  } catch {
    return null;
  }
}

export function setBrowserCookie(name: string, value: string, seconds = PREFERENCE_SECONDS) {
  try {
    document.cookie =
      name +
      '=' +
      value +
      '; Path=/; Max-Age=' +
      seconds +
      '; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '');
  } catch {
    // The current UI can still be used if the browser disallows cookies.
  }
}

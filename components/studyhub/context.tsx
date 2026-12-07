'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AccountMode, Bootstrap, Session, User } from '@/lib/studyhub/api-contract';
import { emptyData } from '@/lib/studyhub/client-utils';
import { useI18n } from './preferences';

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type RequestOptions = { method?: string; body?: unknown | FormData };
type StudyHubContextValue = {
  user: User | null;
  data: Bootstrap;
  ready: boolean;
  error: string;
  now: number;
  availableModes: AccountMode[];
  accountEmail?: string;
  switchingRole: boolean;
  request: <T = unknown>(path: string, options?: RequestOptions) => Promise<T>;
  refresh: () => Promise<void>;
  reloadSession: () => Promise<Session>;
  switchRole: (role: AccountMode) => Promise<Session>;
  saveProfilePhoto: (user: User, file: File | null) => Promise<void>;
  mutate: (method: string, path: string, body: unknown) => Promise<void>;
  notify: (message: string) => void;
  downloadFile: (id: string, name?: string) => Promise<void>;
};

const StudyHubContext = createContext<StudyHubContextValue | null>(null);
const workspacePath =
  typeof DecompressionStream === 'function'
    ? '/api/bootstrap?view=workspace&encoding=gzip'
    : '/api/bootstrap?view=workspace';

function validateData(data: Bootstrap) {
  if (Object.keys(emptyData()).some((key) => !Array.isArray(data[key as keyof Bootstrap]))) {
    throw new Error('Не удалось прочитать учебные данные.');
  }
  return data;
}

export function StudyHubProvider({
  children,
  initialSession,
  deferWorkspace,
  initialData,
  initialNow,
}: {
  children: ReactNode;
  initialSession: Session | null;
  deferWorkspace: boolean;
  initialData: Bootstrap;
  initialNow: number;
}) {
  const { t } = useI18n();
  const translator = useRef(t);
  useEffect(() => {
    translator.current = t;
  }, [t]);
  const [now, setNow] = useState(initialNow);
  const [session, setSession] = useState<Session | null>(initialSession);
  const user = session?.user ?? null;
  const [data, setData] = useState<Bootstrap>(initialData);
  const [ready, setReady] = useState(Boolean(initialSession) && !deferWorkspace);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const token = useRef(initialSession?.csrfToken || '');
  const loadEpoch = useRef(0);
  const startup = useRef<Promise<Session | void> | null>(null);
  const roleSwitch = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const request = useCallback(
    async <T = unknown,>(path: string, options: RequestOptions = {}): Promise<T> => {
      if (!path.startsWith('/api/')) throw new ApiError('Некорректный адрес запроса.');
      const method = options.method || 'GET';
      const multipart = options.body instanceof FormData;
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (options.body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
      if (method !== 'GET') headers['X-CSRF-Token'] = token.current;

      let response: Response;
      try {
        response = await fetch(path, {
          method,
          headers,
          credentials: 'same-origin',
          cache: 'no-store',
          signal: AbortSignal.timeout(multipart || path === workspacePath || path.startsWith('/api/schedule-drafts') ? 60000 : 20000),
          body:
            options.body === undefined
              ? undefined
              : multipart
                ? (options.body as FormData)
                : JSON.stringify(options.body),
        });
      } catch {
        throw new ApiError(
          'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.',
        );
      }

      const body =
        response.body && response.headers.get('content-type') === 'application/gzip'
          ? new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
          : response;
      const result =
        response.status === 204
          ? {}
          : await body.json().catch(() => {
              throw new ApiError('Сервер вернул некорректный ответ.', response.status);
            });
      if (!response.ok) {
        if (response.status === 401) {
          loadEpoch.current++;
          setSession(null);
          setData(emptyData());
          token.current = '';
          // Get a guest token so the login form can be used after a session expires.
          if (path !== '/api/session') {
            try {
              const recovery = await fetch('/api/session', {
                credentials: 'same-origin',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
              });
              if (recovery.ok) {
                const session: Session = await recovery.json();
                token.current = session.csrfToken;
                if (!session.user) setSession(session);
              }
            } catch {
              setError('Не удалось обновить сессию. Нажмите «Повторить».');
            }
          }
        }
        throw new ApiError(
          translator.current(result.error?.message || 'Не удалось выполнить действие.'),
          response.status,
          Object.fromEntries(
            Object.entries(result.error?.fields || {}).map(([key, value]) => [
              key,
              translator.current(String(value)),
            ]),
          ),
        );
      }
      if (typeof result.csrfToken === 'string') token.current = result.csrfToken;
      if (path === '/api/auth/logout') {
        loadEpoch.current++;
        setSession(null);
        setData(emptyData());
      }
      return result as T;
    },
    [],
  );

  const reloadSession = useCallback(async () => {
    const epoch = ++loadEpoch.current;
    let session: Session | null = null;
    try {
      session = await request<Session>('/api/session');
      if (epoch !== loadEpoch.current) return session;
      const next = session.user
        ? validateData(await request<Bootstrap>(workspacePath))
        : emptyData();
      if (epoch !== loadEpoch.current) return session;
      // Replace the account and its records together after login or role switching.
      setSession(session);
      setData(next);
      setError('');
      return session;
    } catch (cause) {
      if (epoch === loadEpoch.current) {
        setSession(session);
        setData(emptyData());
        setError(cause instanceof Error ? cause.message : 'Не удалось обновить данные.');
      }
      throw cause;
    } finally {
      if (epoch === loadEpoch.current) setReady(true);
    }
  }, [request]);

  const refresh = useCallback(async () => {
    if (!user || roleSwitch.current) return;
    // Another tab can change the active mode in this browser's session.
    if (session?.availableModes?.length) {
      await reloadSession();
      return;
    }
    const epoch = ++loadEpoch.current;
    try {
      const next = validateData(await request<Bootstrap>(workspacePath));
      if (epoch !== loadEpoch.current) return;
      setData(next);
      setSession((current) => {
        if (!current?.user) return current;
        const userId = current.user.id;
        const updated = next.users.find((item) => item.id === userId);
        return updated && updated.version >= current.user.version
          ? { ...current, user: updated }
          : current;
      });
      setError('');
    } catch (cause) {
      if (epoch === loadEpoch.current) {
        setError(cause instanceof Error ? cause.message : 'Не удалось обновить данные.');
      }
      throw cause;
    }
  }, [request, user, session?.availableModes, reloadSession]);

  useEffect(() => {
    if ((!initialSession || deferWorkspace) && !startup.current) {
      startup.current = reloadSession().catch((cause) => {
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить сессию.');
      });
    }
  }, [initialSession, deferWorkspace, reloadSession]);

  const switchRole = useCallback(
    async (role: AccountMode) => {
      if (roleSwitch.current) throw new ApiError('Дождитесь переключения роли.');
      roleSwitch.current = true;
      setSwitchingRole(true);
      loadEpoch.current++;
      try {
        await request('/api/auth/mode', { method: 'POST', body: { role } });
        return await reloadSession();
      } finally {
        roleSwitch.current = false;
        setSwitchingRole(false);
      }
    },
    [request, reloadSession],
  );

  const mutate = useCallback(
    async (method: string, path: string, body: unknown) => {
      await request(path, { method, body });
      try {
        await refresh();
      } catch {
        setError('Изменение сохранено, но список не обновился. Нажмите «Обновить данные».');
      }
    },
    [request, refresh],
  );

  const saveProfilePhoto = useCallback(
    async (user: User, file: File | null) => {
      let body: FormData | { version: number; resetPhoto: true };
      if (file) {
        body = new FormData();
        body.set('version', String(user.version));
        body.set('file', file);
      } else {
        body = { version: user.version, resetPhoto: true };
      }
      const { photo } = await request<{
        photo: { id: string; photoId: string | null; version: number };
      }>('/api/profile', { method: 'PATCH', body });
      const applyPhoto = (entry: User) =>
        entry.id === photo.id && entry.version <= photo.version
          ? { ...entry, version: photo.version, photoId: photo.photoId ?? undefined }
          : entry;
      setSession((current) =>
        current?.user ? { ...current, user: applyPhoto(current.user) } : current,
      );
      setData((current) => ({ ...current, users: current.users.map(applyPhoto) }));
    },
    [request],
  );

  const notify = useCallback((message: string) => setNotice(message), []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timeout);
  }, [notice]);

  const downloadFile = useCallback(async (id: string, fallbackName = 'material') => {
    let response: Response;
    let blob: Blob;
    try {
      response = await fetch(`/api/files/${encodeURIComponent(id)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok)
        throw new ApiError('Файл недоступен или у вас нет доступа.', response.status);
      blob = await response.blob();
    } catch (cause) {
      if (cause instanceof ApiError) throw cause;
      throw new ApiError(
        'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.',
      );
    }
    const disposition = response.headers.get('Content-Disposition') || '';
    const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const plainName = disposition.match(/filename="([^"]+)"/i)?.[1];
    let name = plainName || fallbackName;
    if (encodedName) {
      try {
        name = decodeURIComponent(encodedName);
      } catch {
        /* Keep the safe fallback. */
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  return (
    <StudyHubContext.Provider
      value={{
        user,
        data,
        ready,
        error: t(error),
        now,
        availableModes: session?.availableModes ?? [],
        accountEmail: session?.accountEmail,
        switchingRole,
        request,
        refresh,
        reloadSession,
        switchRole,
        saveProfilePhoto,
        mutate,
        notify,
        downloadFile,
      }}
    >
      {children}
      <div className={`toast ${notice ? 'visible' : ''}`} role="status" aria-live="polite">
        {t(notice)}
      </div>
    </StudyHubContext.Provider>
  );
}

export function useStudyHub() {
  const context = useContext(StudyHubContext);
  if (!context) throw new Error('StudyHubProvider is required');
  return context;
}

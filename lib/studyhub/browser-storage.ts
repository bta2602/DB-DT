export type StorageRead<T> = {
  value: T;
  status: 'loaded' | 'empty' | 'invalid' | 'unavailable';
};

export type BrowserStorageStatus =
  StorageRead<unknown>['status'] | 'loading' | 'saved' | 'temporary' | 'error';

// Private to this page/tab and partitioned by the same account keys as persistent storage.
const workingValues = new Map<string, unknown>();

export function removeStoredWorkspacePreferences(legacyKeys: string[]) {
  try {
    const storage = window.localStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key && (key.startsWith('studyhub:v1:user:') || legacyKeys.includes(key))) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Storage may already be blocked by the browser.
  }
}

export function storageKey(userId: string, area: string, entityId?: string) {
  if (!userId) throw new Error('Для личных данных нужен пользователь.');
  const parts = ['studyhub', 'v1', 'user', userId, area];
  if (entityId !== undefined) parts.push(entityId);
  return parts.map(encodeURIComponent).join(':');
}

export function readLocal<T>(
  key: string,
  validate: (value: unknown) => value is T,
  fallback: T,
): StorageRead<T> {
  if (typeof window === 'undefined') return { value: fallback, status: 'unavailable' };
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return { value: fallback, status: 'unavailable' };
  }
  if (raw === null) return { value: fallback, status: 'empty' };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('version' in parsed) ||
      parsed.version !== 1 ||
      !('value' in parsed) ||
      !validate(parsed.value)
    ) {
      return { value: fallback, status: 'invalid' };
    }
    return { value: parsed.value, status: 'loaded' };
  } catch {
    return { value: fallback, status: 'invalid' };
  }
}

export function writeLocal<T>(key: string, value: T) {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ version: 1, savedAt: new Date().toISOString(), value }),
    );
    return true;
  } catch {
    return false;
  }
}

export function removeLocal(key: string) {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export type BrowserStorageSnapshot<T> = {
  value: T;
  status: BrowserStorageStatus;
  ready: boolean;
};

/**
 * One mounted consumer's lifecycle. Construction and server snapshots never
 * access the browser. Only explicit edits write; restoring cannot erase a draft.
 */
export function createBrowserStore<T>(
  key: string | null,
  validate: (value: unknown) => value is T,
  fallback: T,
  allowed: () => boolean = () => true,
) {
  const initial: BrowserStorageSnapshot<T> = { value: fallback, status: 'loading', ready: false };
  let snapshot = initial;
  let active = false;
  let persistent = false;
  const listeners = new Set<() => void>();
  const publish = (next: BrowserStorageSnapshot<T>) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(remember = true) {
      active = true;
      const wasPersistent = persistent;
      persistent = remember && allowed();
      if (key && !persistent) {
        if (
          wasPersistent &&
          snapshot.ready &&
          ['loaded', 'saved', 'error'].includes(snapshot.status)
        ) {
          workingValues.set(key, snapshot.value);
        }
        const current = workingValues.get(key);
        publish(
          validate(current)
            ? { value: current, status: 'temporary', ready: true }
            : { value: fallback, status: 'empty', ready: true },
        );
        return;
      }
      if (key && persistent && workingValues.has(key)) {
        const current = workingValues.get(key);
        if (validate(current)) {
          const saved = writeLocal(key, current);
          if (saved) workingValues.delete(key);
          publish({ value: current, status: saved ? 'saved' : 'error', ready: true });
          return;
        }
      }
      const restored: StorageRead<T> = key
        ? readLocal(key, validate, fallback)
        : { value: fallback, status: 'unavailable' };
      publish({ ...restored, ready: true });
    },
    stop() {
      active = false;
    },
    setValue(next: T | ((previous: T) => T)) {
      if (!active || !snapshot.ready) return;
      const value =
        typeof next === 'function' ? (next as (previous: T) => T)(snapshot.value) : next;
      if (!validate(value)) {
        publish({ ...snapshot, status: 'error' });
        return;
      }
      // Write immediately, before a dialog closes, navigation or account change.
      if (key && (!persistent || !allowed())) {
        workingValues.set(key, value);
        publish({ value, status: 'temporary', ready: true });
        return;
      }
      const saved = key !== null && writeLocal(key, value);
      publish({ value, status: saved ? 'saved' : 'error', ready: true });
    },
    clear() {
      if (!active || !snapshot.ready) return;
      if (key && (!persistent || !allowed())) {
        workingValues.delete(key);
        publish({ value: fallback, status: 'empty', ready: true });
        return;
      }
      if (key !== null && removeLocal(key)) {
        publish({ value: fallback, status: 'empty', ready: true });
      } else {
        // Keep the visible draft if removal was denied, so it can be copied.
        publish({ ...snapshot, status: 'error' });
      }
    },
    reset() {
      if (!active || !snapshot.ready) return;
      if (key && (!persistent || !allowed())) {
        workingValues.delete(key);
        publish({ value: fallback, status: 'empty', ready: true });
        return;
      }
      const removed = key !== null && removeLocal(key);
      // Filters must still reset in memory when storage is blocked. Drafts use
      // clear() instead, retaining their text if durable removal fails.
      publish({ value: fallback, status: removed ? 'empty' : 'error', ready: true });
    },
  };
}

export type AssignmentProgress = {
  note: string;
  completed: number[];
  stepsSignature: string;
};

export function isAssignmentProgress(value: unknown): value is AssignmentProgress {
  if (!value || typeof value !== 'object') return false;
  if (!('note' in value) || typeof value.note !== 'string') return false;
  if (!('stepsSignature' in value) || typeof value.stepsSignature !== 'string') return false;
  if (!('completed' in value) || !Array.isArray(value.completed)) return false;
  try {
    const steps: unknown = JSON.parse(value.stepsSignature);
    return (
      Array.isArray(steps) &&
      steps.every((step) => typeof step === 'string') &&
      value.completed.every(
        (index) => Number.isInteger(index) && index >= 0 && index < steps.length,
      ) &&
      new Set(value.completed).size === value.completed.length
    );
  } catch {
    return false;
  }
}

/** Updated instructions retain the student's note, but never reuse stale ticks. */
export function progressForSteps(value: AssignmentProgress, steps: string[]): AssignmentProgress {
  const stepsSignature = JSON.stringify(steps);
  return value.stepsSignature === stepsSignature
    ? value
    : { note: value.note, completed: [], stepsSignature };
}

export function isFavoriteIds(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((id) => typeof id === 'string' && id.length > 0) &&
    new Set(value).size === value.length
  );
}

export function availableFavorites(ids: string[], materials: { id: string }[]): string[] {
  const available = new Set(materials.map((material) => material.id));
  return [...new Set(ids)].filter((id) => available.has(id));
}

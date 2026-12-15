import {useSyncExternalStore} from 'react';

/** In-memory only. A send can complete while its editor is unmounted or showing another thread. */
export function createThreadDrafts<T>(empty: T, isEmpty: (draft: T) => boolean) {
  const drafts = new Map<string, T>();
  const pending = new Set<string>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const get = (id: string) => drafts.get(id) ?? empty;
  function set(id: string, draft: T) {
    if (isEmpty(draft)) drafts.delete(id);
    else drafts.set(id, draft);
    notify();
  }
  async function submit(id: string, send: () => Promise<void>) {
    if (pending.has(id)) return;
    const draft = get(id);
    pending.add(id);
    notify();
    try {
      await send();
      if (get(id) === draft) set(id, empty);
    } finally {
      pending.delete(id);
      notify();
    }
  }
  function useDraft(id: string) {
    const draft = useSyncExternalStore(subscribe, () => get(id));
    const saving = useSyncExternalStore(subscribe, () => pending.has(id));
    return {draft, saving, setDraft: (value: T) => set(id, value), submit: (send: () => Promise<void>) => submit(id, send)};
  }
  function clear() {
    drafts.clear();
    notify();
  }
  return {useDraft, get, set, submit, clear};
}

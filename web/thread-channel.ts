import type {QueueEvent, QueueInput, QueueState} from '../shared/queue';

type Api = (url: string, body?: unknown) => Promise<any>;
export type QueueAction = {type: 'send' | 'remove'; id: string} | {type: 'release'};

/** Each selection owns one stream. A late poll must never put a delivered item back in the queue. */
export function threadChannel<T extends QueueState & {id: string}>(id: string, api: Api, offline = false) {
  const path = '/threads/' + encodeURIComponent(id);
  let revision = 0;
  let latest: QueueState = {};
  let request = 0;
  let refresh: (() => void) | undefined;

  async function read(): Promise<T | undefined> {
    const at = revision;
    const ticket = ++request;
    const thread: T = await api(path);
    if (ticket !== request || thread.id !== id) return;
    return at === revision ? thread : {...thread, ...latest};
  }

  function subscribe(onQueue: (state: QueueState) => void, onEvent: (event: any) => void, reload: () => void) {
    if (offline) {
      refresh = reload;
      return () => {
        refresh = undefined;
        request++;
      };
    }
    const stream = new EventSource('/api' + path + '/events');
    refresh = reload;
    stream.onmessage = (message) => {
      const event = JSON.parse(message.data);
      // Older services omit the queue on reconnect. Read the thread in that case.
      if (event.type === 'QUEUE' || event.type === 'snapshot') {
        if (Array.isArray(event.queue)) {
          const {queue, held}: QueueEvent = event;
          latest = {queue, queueHeld: held};
          revision++;
          onQueue(latest);
        } else reload();
      }
      onEvent(event);
    };
    return () => {
      stream.onmessage = null;
      stream.close();
      refresh = undefined;
      request++;
    };
  }

  // Events may precede the HTTP acknowledgement, even delivery or removal. Never append the
  // POST response. Read the authoritative queue as a fallback for offline preview or a dropped SSE.
  async function post(suffix: string, body: QueueInput | Record<string, never>) {
    try {
      await api(path + '/queue' + suffix, body);
    } finally {
      refresh?.();
    }
  }
  return {
    id,
    read,
    subscribe,
    enqueue: (input: QueueInput) => post('', input),
    act: (action: QueueAction) => {
      const suffix = action.type === 'release' ? '/release' : '/' + encodeURIComponent(action.id) + '/' + action.type;
      return post(suffix, {});
    },
  };
}

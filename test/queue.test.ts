import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QueuePanel} from '../web/queue.tsx';
import {threadChannel} from '../web/thread-channel.ts';
import {createThreadDrafts} from '../web/thread-drafts.ts';
import type {QueueItem, QueueState} from '../shared/queue.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
}

const item: QueueItem = {id: 'next', text: 'Review export', created: 1, parts: []};

test('an event beats a stale poll, a delayed POST cannot resurrect delivery, and cleanup invalidates reads', async t => {
  let stream: FakeSource;
  class FakeSource {
    closed = false;
    onmessage: ((message: {data: string}) => void) | null = null;
    constructor(url: string) {
      assert.equal(url, '/api/threads/a/events');
      stream = this;
    }
    emit(event: unknown) {
      this.onmessage?.({data: JSON.stringify(event)});
    }
    close() {
      this.closed = true;
    }
  }
  const original = globalThis.EventSource;
  Object.assign(globalThis, {EventSource: FakeSource});
  t.after(() => { Object.assign(globalThis, {EventSource: original}); });
  const read = deferred<{id: string; queue: QueueItem[]}>();
  const post = deferred<QueueItem>();
  const requests: string[] = [];
  const channel = threadChannel('a', async (url, body) => {
    requests.push(url);
    return body ? post.promise : read.promise;
  });
  const states: QueueState[] = [];
  let reloads = 0;
  const close = channel.subscribe(state => states.push(state), () => {}, () => reloads++);
  stream!.emit({type: 'snapshot', queue: [item], held: true});
  assert.deepEqual(states.at(-1), {queue: [item], queueHeld: true});
  const poll = channel.read();
  const sending = channel.enqueue({text: item.text});
  stream!.emit({type: 'QUEUE', queue: [item], held: false});
  stream!.emit({type: 'QUEUE', queue: [], held: false});
  post.resolve(item);
  await sending;
  read.resolve({id: 'a', queue: [item]});
  assert.deepEqual(await poll, {id: 'a', queue: [], queueHeld: false});
  assert.deepEqual(states.at(-1), {queue: [], queueHeld: false});
  assert.equal(reloads, 1);
  stream!.emit({type: 'snapshot'}); // Older service.
  assert.equal(reloads, 2);
  const last = channel.read();
  close();
  assert.equal(stream!.closed, true);
  stream!.emit({type: 'QUEUE', queue: [item], held: true});
  assert.equal(states.length, 3);
  assert.equal(await last, undefined);
  assert.deepEqual(requests, ['/threads/a', '/threads/a/queue', '/threads/a']);
});

test('drafts lock per thread, preserve failed attachments and do not clear newer edits', async () => {
  const drafts = createThreadDrafts({text: '', images: [] as string[]}, d => !d.text && !d.images.length);
  const first = {text: 'Check export', images: ['fixture.png']};
  drafts.set('a', first);
  const delivery = deferred<void>();
  const pending = drafts.submit('a', () => delivery.promise);
  await drafts.submit('a', async () => assert.fail('duplicate submission'));
  drafts.set('b', {text: 'Unrelated', images: []});
  await drafts.submit('b', async () => {});
  assert.equal(drafts.get('b').text, '');
  delivery.reject(new Error('Offline'));
  await assert.rejects(pending, /Offline/);
  assert.deepEqual(drafts.get('a'), first);
  await drafts.submit('a', async () => drafts.set('a', {...first, text: 'New draft'}));
  assert.equal(drafts.get('a').text, 'New draft');
});

test('queue distinguishes a discussion from an interrupted run and renders only saved image links', () => {
  const held: QueueItem = {
    ...item, held: 'discussion', from: 'Dana', note: 'Same export',
    parts: [
      {type: 'image', source: {type: 'url', value: '/api/uploads/abc-123.png'}},
      {type: 'image', source: {type: 'url', value: 'https://example.invalid/other.png'}},
      {type: 'image', source: {type: 'url', value: '/api/uploads/../settings'}},
    ],
  };
  const panel = (queue: QueueItem[]) => renderToStaticMarkup(createElement(QueuePanel, {
    thread: {queue, queueHeld: true}, running: false, act: async () => {}, report: assert.fail,
  }));
  const html = panel([held]);
  assert.match(html, /Being discussed/);
  assert.match(html, /From Dana/);
  assert.match(html, /Same export/);
  assert.match(html, /abc-123.png/);
  assert.doesNotMatch(html, /example.invalid|settings|Resume queue/);
  const mixed = panel([held, {...item, id: 'sent', steering: true}]);
  assert.match(mixed, /Resume queue/);
  assert.match(mixed, /Sent ·/);
  assert.equal(mixed.match(/aria-label="Send now"/g)?.length, 1);
});

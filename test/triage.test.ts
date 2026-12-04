import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = path.join(mkdtempSync(path.join(os.tmpdir(), 'muster-triage-')), '.local', 'data');
const {applyResult, buildPrompt} = await import('../server/triage.js');

const item = (n: number, text: string, author = 'Dana') => ({
  key: `teams:inbox:${n}`, module: 'teams', feed: 'inbox', source: 'Teams', id: String(n), title: author, text, author,
  time: new Date(Date.UTC(2026, 10, 24, 10, n)).toISOString(), read: false, added: 0,
});

test('the prompt lists open requests and new messages with short refs, oldest first', () => {
  const open = [{id: 'r1', title: 'Fix the Acme sync', summary: '64 users did not sync', people: ['Dana'], items: ['teams:inbox:1'], priority: 'high', kind: 'task', status: 'open', created: 0, updated: 0}] as any;
  const fresh = [item(2, 'logs are in s3'), item(3, 'thanks!', 'Pat')];
  const prompt = buildPrompt(open, fresh, new Map([[ 'teams:inbox:1', item(1, 'acme sync failed') ]]) as any);
  assert.match(prompt, /\[R1\] Fix the Acme sync \| 64 users did not sync \| from Dana \| latest: Dana: acme sync failed/);
  assert(prompt.indexOf('[m1]') < prompt.indexOf('[m2]'));
  assert.match(prompt, /\[m2\] 2026-11-24 10:03 UTC \| Teams .* from Pat\nthanks!/);
});

test('model answers become requests: follow-ups join open ones, non-requests and skipped messages are set aside', () => {
  const open = [{id: 'r1', title: 'Fix the Acme sync', summary: '', people: ['Dana'], items: ['teams:inbox:1'], priority: 'normal', kind: 'task', status: 'open', created: 0, updated: 0}];
  const store = {requests: [...open], triaged: [] as string[], ignored: [] as string[]};
  const fresh = [item(2, 'logs are in s3'), item(3, 'thanks!', 'Pat'), item(4, 'can you approve PR 12?', 'Sam'), item(5, 'lunch?', 'Lee')];
  applyResult(store as any, {
    requests: [
      {request: 'R1', title: 'Find why the Acme sync failed', summary: 'Logs in S3.', people: ['Dana'], priority: 'high', kind: 'task', items: ['m1', 'm9']},
      {request: 'new', title: 'Approve PR 12', summary: 'Sam needs a review.', people: ['Sam'], priority: 'normal', kind: 'review', items: ['m3', 'm1']},
      {request: 'new', title: 'Empty', summary: '', people: [], priority: 'low', kind: 'task', items: []},
    ],
    ignore: ['m2'],
  }, open as any, fresh as any, 1000);
  assert.equal(store.requests.length, 2, 'a new request with no messages is dropped');
  const [sync, pr] = store.requests;
  assert.deepEqual(sync.items, ['teams:inbox:1', 'teams:inbox:2']);
  assert.equal(sync.title, 'Find why the Acme sync failed');
  assert.equal(sync.priority, 'high');
  assert.deepEqual(pr.items, ['teams:inbox:4'], 'a message is used once, unknown refs are ignored');
  assert.equal(pr.kind, 'review');
  assert.deepEqual(store.ignored.sort(), ['teams:inbox:3', 'teams:inbox:5'], 'thanks and the skipped message are set aside');
  assert.equal(store.triaged.length, 4);
});

test('new messages on a request that has a thread are reported as follow-ups for that thread', () => {
  const thread = '11111111-2222-3333-4444-555555555555';
  const open = [
    {id: 'r1', title: 'Fix the export', summary: '', people: ['Dana'], items: ['teams:inbox:1'], priority: 'high', kind: 'task', status: 'open', created: 0, updated: 0, thread},
    {id: 'r2', title: 'Approve PR 12', summary: '', people: ['Sam'], items: ['teams:inbox:2'], priority: 'normal', kind: 'review', status: 'open', created: 0, updated: 0},
  ];
  const store = {requests: [...open], triaged: [] as string[], ignored: [] as string[]};
  const fresh = [item(3, 'finance moved the deadline to noon'), item(4, 'also PR 13 please', 'Sam')];
  const followUps = applyResult(store as any, {
    requests: [
      {request: 'R1', title: 'Fix the export by noon', summary: '', people: ['Dana'], priority: 'high', kind: 'task', items: ['m1']},
      {request: 'R2', title: 'Approve PRs 12 and 13', summary: '', people: ['Sam'], priority: 'normal', kind: 'review', items: ['m2']},
    ],
    ignore: [],
  }, open as any, fresh as any, 2000);
  assert.deepEqual(followUps.map(f => [f.request.id, f.keys]), [['r1', ['teams:inbox:3']]], 'only the request with a thread');
});

test('a message the owner marks as a request is grouped again and becomes one even if the model sets it aside', () => {
  const fresh = [item(6, 'ER and related ticket have been logged, details in the ticket', 'Priya'), item(7, 'thanks!', 'Pat')];
  const forced = new Set(['teams:inbox:6']);
  const prompt = buildPrompt([], fresh as any, new Map() as any, forced);
  assert.match(prompt, /ticket have been logged, details in the ticket\n\(The owner marked this message as a request: put it in one\.\)/);
  assert.doesNotMatch(prompt, /thanks!\n\(The owner marked/);
  const store = {requests: [] as any[], triaged: [] as string[], ignored: [] as string[], forced: ['teams:inbox:6']};
  applyResult(store as any, {requests: [], ignore: ['m1', 'm2']}, [], fresh as any, 3000, forced);
  assert.equal(store.requests.length, 1);
  assert.deepEqual(store.requests[0].items, ['teams:inbox:6']);
  assert.deepEqual(store.requests[0].people, ['Priya']);
  assert.deepEqual(store.ignored, ['teams:inbox:7'], 'only the thanks stays aside');
  assert.deepEqual(store.forced, [], 'the mark is used once');
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = path.join(mkdtempSync(path.join(os.tmpdir(), 'muster-triage-')), '.local', 'data');
const {applyResult, buildPrompt, startable} = await import('../server/triage.js');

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
  assert.match(prompt, /Conversation 2: Teams \| \n\[m2\] 2026-11-24 10:03 UTC \| from Pat\nthanks!/);
});

test('each conversation is shown whole: earlier messages, the owner\'s replies in between, and agent threads at work', () => {
  const chat = (n: number, text: string, author = 'Dana', context?: string) => ({...item(n, text, author), group: 'chat-dana', place: 'Direct message', context});
  const open = [{id: 'r1', title: 'Refresh Acme on Dev2', summary: '', people: ['Dana'], items: ['teams:inbox:1'], priority: 'normal', kind: 'task', status: 'open', created: 0, updated: 0, thread: 'x'}] as any;
  const all = new Map<string, any>([
    ['teams:inbox:1', chat(1, 'they need a pre prod instance, it just needs a refresh')],
    ['teams:inbox:2', {...item(2, 'sure, lunch at noon', 'Pat'), group: 'chat-pat'}],
  ]);
  const fresh = [
    chat(3, 'Correct', 'Dana', 'Dana: they need a pre prod instance, it just needs a refresh\nRam: so only Acme, right?'),
    chat(4, 'only 3 automations will get the impact', 'Dana', 'Dana: Correct'),
  ];
  const threads = [{id: 't-priya', title: 'Related list passthrough', cwd: '/w/server', updated: 1000, working: true, last: 'Branch pushed, PR next.'}];
  const prompt = buildPrompt(open, fresh as any, all, new Set(), threads, 2000);
  assert.match(prompt, /\[R1\] Refresh Acme on Dev2 .*an agent thread is on it/);
  assert.match(prompt, /\[T1\] Related list passthrough \| folder \/w\/server \| working now \| latest reply: Branch pushed, PR next\./);
  assert.match(prompt, /Conversation 1: Teams \| Direct message\n  earlier 2026-11-24 10:01 Dana: they need a pre prod instance, it just needs a refresh \(in R1\)\n/);
  assert.doesNotMatch(prompt, /lunch/, 'other conversations stay out');
  assert.match(prompt, /\(just before, including the owner's replies: .*Ram: so only Acme, right\?\)\n\[m1\] .*\nCorrect/);
  assert.equal(prompt.match(/just before/g)!.length, 1, 'context that only repeats shown messages is left out');
  assert.equal(prompt.match(/Conversation \d/g)!.length, 1, 'both new messages are one conversation');
});

test('a new request that continues an agent thread\'s work goes to that thread instead of starting a new one', () => {
  const threads = [{id: 't-acme', title: 'Acme refresh', cwd: '/w', updated: 0, working: false}];
  const store = {requests: [] as any[], triaged: [] as string[], ignored: [] as string[]};
  const fresh = [item(8, 'here is the SQL for the env swap', 'Dana'), item(9, 'can you review PR 12?', 'Sam')];
  const followUps = applyResult(store as any, {
    requests: [
      {request: 'new', thread: 'T1', title: 'Run the env-swap SQL after the refresh', summary: '', people: ['Dana'], priority: 'normal', kind: 'task', items: ['m1']},
      {request: 'new', thread: 'T7', title: 'Review PR 12', summary: '', people: ['Sam'], priority: 'normal', kind: 'review', items: ['m2']},
    ],
    ignore: [],
  }, [], fresh as any, 4000, new Set(), threads);
  assert.equal(store.requests[0].thread, 't-acme');
  assert.equal(store.requests[1].thread, undefined, 'an unknown T-ref starts fresh');
  assert.deepEqual(followUps.map(f => [f.request.thread, f.keys]), [['t-acme', ['teams:inbox:8']]]);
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

test('follow-ups say how settled they are and why they joined; a debate on new work leaves it forming until decided', () => {
  const thread = '11111111-2222-3333-4444-555555555555';
  const open = [
    {id: 'r1', title: 'Add the region column to the Acme export', summary: '', people: ['Dana'], items: ['teams:inbox:1'], priority: 'normal', kind: 'task', status: 'open', created: 0, updated: 0, thread},
  ];
  const store = {requests: [...open], triaged: [] as string[], ignored: [] as string[]};
  const fresh = [item(2, 'what if we kept the old column too?', 'Sam'), item(3, 'confirmed: drop the old column', 'Dana'), item(4, 'should the new dashboard be weekly or daily?', 'Priya')];
  const followUps = applyResult(store as any, {
    requests: [
      {request: 'R1', title: 'Discuss keeping the old column', summary: '', people: ['Sam'], priority: 'normal', kind: 'task', items: ['m1'], reason: 'Same export, same chat', state: 'discussion'},
      {request: 'R1', title: 'Add the region column', summary: '', people: ['Dana'], priority: 'normal', kind: 'task', items: ['m2'], reason: 'Dana confirms the column change', state: 'decided', changes_scope: true},
      {request: 'new', title: 'Choose the dashboard schedule', summary: 'Weekly or daily', people: ['Priya'], priority: 'low', kind: 'decision', items: ['m3'], reason: 'Priya asks about the schedule', state: 'discussion'},
    ],
    ignore: [],
  }, open as any, fresh as any, 2000);
  assert.deepEqual(followUps.map(f => [f.keys, f.state, f.scope, f.reason]), [
    [['teams:inbox:2'], 'discussion', false, 'Same export, same chat'],
    [['teams:inbox:3'], 'decided', true, 'Dana confirms the column change'],
  ]);
  const r1 = store.requests[0] as any;
  assert.equal(r1.title, 'Add the region column', 'named by the decision, not the open question');
  assert.deepEqual(r1.states, {'teams:inbox:2': 'discussion', 'teams:inbox:3': 'decided'});
  assert.equal(r1.reason, 'Dana confirms the column change');
  const forming = store.requests[1] as any;
  assert.equal(forming.stage, 'forming');
  assert.match(buildPrompt([forming], [], new Map()), /Choose the dashboard schedule .*still being discussed/);
  // Nothing starts on it while it is debated.
  assert.deepEqual(startable(store.requests as any, new Set(['r1']), new Set()), []);

  // A later decision makes it ready, and only then may work start.
  const known = new Set(store.requests.map((r: any) => r.id));
  applyResult(store as any, {
    requests: [{request: 'R1', title: 'Run the dashboard daily', summary: '', people: ['Priya'], priority: 'low', kind: 'decision', items: ['m1'], reason: 'Priya settles it', state: 'decided'}],
    ignore: [],
  }, [forming], [item(5, 'ok, daily it is', 'Priya')] as any, 3000);
  assert.equal(forming.stage, undefined);
  assert.deepEqual(startable(store.requests as any, known, new Set([forming.id])).map((r: any) => r.title), ['Run the dashboard daily']);
});

test('an unlabelled follow-up counts as a detail, so it is never held back by mistake', () => {
  const thread = '11111111-2222-3333-4444-555555555555';
  const open = [{id: 'r1', title: 'Fix TIC400123', summary: '', people: ['Dana'], items: ['teams:inbox:1'], priority: 'normal', kind: 'task', status: 'open', created: 0, updated: 0, thread}];
  const store = {requests: [...open], triaged: [] as string[], ignored: [] as string[]};
  const followUps = applyResult(store as any, {
    requests: [{request: 'R1', title: 'Fix TIC400123', summary: '', people: ['Dana'], priority: 'normal', kind: 'task', items: ['m1']}],
    ignore: [],
  }, open as any, [item(2, 'logs are in the shared folder')] as any, 2000);
  assert.deepEqual(followUps.map(f => [f.state, f.scope]), [['detail', false]]);
});

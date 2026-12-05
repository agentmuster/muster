import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'muster-automations-'));
const {automations, checkedTrigger, due, instructions} = await import('../server/automations.js');

const sent: {thread: string; text: string; from: string; images?: string[]}[] = [];
let threads = 0;
const live = new Set<string>();
const titles = new Map<string, string>();
automations.host = {
  createThread: (_cwd, title) => {
    const id = 't' + ++threads;
    titles.set(id, title);
    live.add(id);
    return id;
  },
  hasThread: id => live.has(id),
  send: (thread, text, options) => void sent.push({thread, text, from: options.from, images: options.images}),
  canonicalCwd: cwd => cwd || '/w',
  lastReply: () => '',
  busy: () => false,
};

test('schedules: every N minutes, and daily at a time (optionally weekdays only)', () => {
  const base = {created: Date.parse('2026-12-02T08:00:00'), threadFor: {}, runs: {}} as any;
  assert(!due({...base, trigger: {kind: 'every', minutes: 30}}, new Date('2026-12-02T08:20:00')));
  assert(due({...base, trigger: {kind: 'every', minutes: 30}}, new Date('2026-12-02T08:31:00')));
  const daily = {...base, trigger: {kind: 'daily', at: '09:00'}};
  assert(!due(daily, new Date('2026-12-02T08:59:00')));
  assert(due(daily, new Date('2026-12-02T09:01:00')));
  assert(!due({...daily, lastRun: Date.parse('2026-12-02T09:00:30')}, new Date('2026-12-02T15:00:00')), 'once a day');
  assert(!due({...base, trigger: {kind: 'daily', at: '09:00', weekdays: true}}, new Date('2026-12-05T10:00:00')), 'Saturday');
});

test('triggers are checked: sane intervals and HH:MM times', () => {
  assert.throws(() => checkedTrigger({kind: 'every', minutes: 1}), /every 5 minutes/);
  assert.throws(() => checkedTrigger({kind: 'daily', at: '9am'}), /HH:MM/);
  assert.throws(() => checkedTrigger({kind: 'item', module: 'servis-tickets'}), /when it runs/);
  assert.deepEqual(checkedTrigger({kind: 'request', contains: 'export', highOnly: true}), {kind: 'request'});
});

test('runs say who started them and how far the agent may go', () => {
  assert.match(instructions({name: 'Tickets', autonomy: 'act'} as any), /automation "Tickets", not by the owner.*open a pull request.*Do not merge, deploy/);
  assert.match(instructions({name: 'Tickets', autonomy: 'prepare'} as any), /Investigate and prepare only.*not change files/);
});

test('the Inbox automation gives each request its own thread; there is only one Inbox automation', () => {
  const a = automations.save({name: 'Inbox', prompt: 'Work it.', trigger: {kind: 'request'}, threads: 'same', autonomy: 'act'});
  assert.equal(automations.list().find(entry => entry.id === a.id)!.threads, 'item', 'thread choice follows the trigger');
  assert.throws(() => automations.save({name: 'Second', prompt: 'Also.', trigger: {kind: 'request'}}), /already an Inbox automation/);
  sent.length = 0;
  const first = automations.onRequest({id: 'r1', title: 'Fix the export'}, 'Dana: the export drops accounts', ['/api/uploads/shot.png']);
  const second = automations.onRequest({id: 'r2', title: 'Approve PR 12'}, 'Sam: PR 12 please');
  assert(first && second && first !== second, 'one thread per request');
  assert.equal(titles.get(first!), 'Fix the export', 'named after the request, not the automation');
  assert.match(sent[0].text, /automation "Inbox"[\s\S]*Work it\.[\s\S]*the export drops accounts/);
  assert.equal(sent[0].from, 'Automation · Inbox');
  assert.deepEqual(sent[0].images, ['/api/uploads/shot.png'], 'the request\'s images go with it');
  automations.save({...automations.list().find(entry => entry.id === a.id), enabled: false});
  assert.equal(automations.onRequest({id: 'r3', title: 'Lunch?'}, ''), undefined, 'a paused automation starts nothing');
  automations.remove(a.id);
});

test('older automations that watched one feed or shared a thread become an Inbox automation or new threads', () => {
  const file = path.join(process.env.MUSTER_DATA_DIR!, 'automations.json');
  const old = (id: string, trigger: any, threads: string) => ({id, name: id, enabled: true, trigger, prompt: 'p', cwd: '/w', threads, autonomy: 'act', maxRuns: 10, created: 1, updated: 1, threadFor: {}, runs: {}});
  writeFileSync(file, JSON.stringify({automations: [old('teams', {kind: 'item', module: 'microsoft-teams', feed: 'inbox'}, 'same'), old('morning', {kind: 'daily', at: '09:00'}, 'same')]}));
  const [teams, morning] = automations.list();
  assert.deepEqual([teams.trigger, teams.threads], [{kind: 'request'}, 'item']);
  assert.equal(morning.threads, 'new');
  sent.length = 0;
  automations.fire(morning.id);
  automations.fire(morning.id);
  assert.notEqual(sent[0].thread, sent[1].thread, 'a schedule runs in a new thread each time');
  writeFileSync(file, JSON.stringify({automations: []}));
});

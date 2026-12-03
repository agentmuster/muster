import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'muster-automations-'));
const {automations, checkedTrigger, due, instructions} = await import('../server/automations.js');

const sent: {thread: string; text: string; from: string}[] = [];
let threads = 0;
const live = new Set<string>();
automations.host = {
  createThread: () => {
    const id = 't' + ++threads;
    live.add(id);
    return id;
  },
  hasThread: id => live.has(id),
  send: (thread, text, options) => void sent.push({thread, text, from: options.from}),
  canonicalCwd: cwd => cwd || '/w',
  modules: () => ['servis-tickets', 'microsoft-teams'],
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

test('triggers are checked: sane intervals, HH:MM times, modules that exist', () => {
  assert.throws(() => checkedTrigger({kind: 'every', minutes: 1}, []), /every 5 minutes/);
  assert.throws(() => checkedTrigger({kind: 'daily', at: '9am'}, []), /HH:MM/);
  assert.throws(() => checkedTrigger({kind: 'item', module: 'nope'}, ['servis-tickets']), /module/);
  assert.deepEqual(checkedTrigger({kind: 'item', module: 'servis-tickets', contains: ''}, ['servis-tickets']), {kind: 'item', module: 'servis-tickets', feed: undefined, contains: undefined});
});

test('runs say who started them and how far the agent may go', () => {
  assert.match(instructions({name: 'Tickets', autonomy: 'act'} as any), /automation "Tickets", not by the owner.*open a pull request.*Do not merge, deploy/);
  assert.match(instructions({name: 'Tickets', autonomy: 'prepare'} as any), /Investigate and prepare only.*not change files/);
});

test('a ticket gets its own thread; a new note on the same ticket goes into that thread', () => {
  const a = automations.save({name: 'FA tickets', prompt: 'Work the ticket.', trigger: {kind: 'item', module: 'servis-tickets'}, threads: 'item', autonomy: 'act'});
  sent.length = 0;
  const item = (id: string, group: string, text: string) => ({module: 'servis-tickets', feed: 'mine', id, group, title: 'SAI-' + group, text, source: 'FA tickets', time: ''});
  automations.onItems([item('n1', '1482', 'Export drops accounts'), item('n2', '1490', 'Login loop')]);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].thread, sent[1].thread, 'one thread per ticket');
  assert.match(sent[0].text, /automation "FA tickets"[\s\S]*Work the ticket\.[\s\S]*SAI-1482[\s\S]*Export drops accounts/);
  automations.onItems([item('n3', '1482', 'Customer added logs')]);
  assert.equal(sent[2].thread, sent[0].thread, 'follow-up joins the ticket thread');
  assert.match(sent[2].text, /^FA tickets: SAI-1482[\s\S]*Customer added logs/);
  assert.equal(sent[2].from, 'Automation · FA tickets');
  automations.remove(a.id);
});

test('schedules run in a new thread each time or in one shared thread', () => {
  const shared = automations.save({name: 'Morning', prompt: 'Check failed pipelines.', trigger: {kind: 'daily', at: '09:00'}, threads: 'same', cwd: '/w'});
  sent.length = 0;
  automations.fire(shared.id);
  automations.fire(shared.id);
  assert.equal(sent[0].thread, sent[1].thread);
  const fresh = automations.save({name: 'Hourly', prompt: 'Check queue.', trigger: {kind: 'every', minutes: 60}, threads: 'item'});
  assert.equal(automations.list().find(entry => entry.id === fresh.id)!.threads, 'new', 'a schedule has no items to follow');
  automations.fire(fresh.id);
  automations.fire(fresh.id);
  assert.notEqual(sent[2].thread, sent[3].thread);
});

test('request automations can be limited to urgent requests or a word', () => {
  const a = automations.save({name: 'Urgent', prompt: 'Triage it.', trigger: {kind: 'request', highOnly: true, contains: 'export'}, threads: 'item'});
  assert.deepEqual(automations.onRequest({id: 'r1', title: 'Fix export', summary: '', priority: 'normal'}, ''), []);
  assert.deepEqual(automations.onRequest({id: 'r2', title: 'Lunch?', summary: '', priority: 'high'}, ''), []);
  assert.equal(automations.onRequest({id: 'r3', title: 'Fix the export', summary: '', priority: 'high'}, 'msgs').length, 1);
  automations.remove(a.id);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'muster-lessons-'));
const {ACKNOWLEDGEMENT, applyLessons, buildPrompt, checkedTrigger, keywordsOf, lessons} = await import('../server/lessons.js');
const {lessonsFor, lessonsSection, triggeredBy} = await import('../server/pi-lessons-extension.js');

const candidate = (n: number, text: string, cwd = '/w/fa-server') => ({
  id: n, session: 's' + n, engine: 'pi', title: 'Fix SAI-' + n, cwd, at: 1_796_000_000, text, before: 'I opened the ticket in the browser.',
});
const store = () => ({lessons: [] as any[], processed: [] as string[]});

test('owner messages become lessons with their quotes; acknowledgements never reach the model', () => {
  for (const ack of ['yes', 'ok go ahead', 'thanks!', 'Deploy it', 'continue please']) assert(ACKNOWLEDGEMENT.test(ack), ack);
  for (const real of ['use the servis CLI for tickets, not the browser', 'yes but target staging_ai']) assert(!ACKNOWLEDGEMENT.test(real), real);
  const s = store();
  const batch = [candidate(1, 'use the servis cli to read tickets, not neo browser'), candidate(2, 'yes')];
  assert.match(buildPrompt([], batch), /\[c1\] pi · \/w\/fa-server · .*\nagent: I opened the ticket in the browser\.\nowner: use the servis cli/);
  const changed = applyLessons(s as any, {
    lessons: [{
      ref: 'new', rule: 'Read Servis tickets with the servis CLI, not the browser.', why: 'Faster, no sign-in', how: 'servis ticket show <n>',
      scope: 'global', keywords: ['ticket', 'servis', 'sai-'], tools: [{tool: 'browseros', pattern: 'freeagent\\.network.*ticket'}], evidence: ['c1'],
    }, {ref: 'new', rule: 'Made up without evidence', why: '', how: '', scope: 'global', keywords: [], tools: [], evidence: ['c9']}],
    retire: [],
  }, batch);
  assert.equal(changed, 1, 'a lesson needs evidence from the messages');
  const [lesson] = s.lessons;
  assert.equal(lesson.status, 'new');
  assert.equal(lesson.evidence[0].quote, 'use the servis cli to read tickets, not neo browser');
  assert.deepEqual(lesson.tools, [{tool: 'browseros', pattern: 'freeagent\\.network.*ticket'}]);
  assert.equal(s.processed.length, 2);
});

test('refining keeps one lesson; the owner\'s lessons are never changed or retired by the learning run', () => {
  const s = store();
  s.lessons.push(
    {id: 'a', rule: 'PRs target staging', why: '', how: '', scope: 'global', keywords: [], tools: [], evidence: [], status: 'kept', created: 0, updated: 0},
    {id: 'b', rule: 'Never push to main', why: '', how: '', scope: 'global', keywords: [], tools: [], evidence: [], status: 'kept', owner: true, created: 0, updated: 0},
  );
  const batch = [candidate(3, 'PRs go to staging_ai now, not staging'), candidate(4, 'ok push to main this once')];
  applyLessons(s as any, {
    lessons: [
      {ref: 'L1', rule: 'PRs target staging_ai', why: 'renamed branch', how: '', scope: 'global', keywords: ['pr'], tools: [], evidence: ['c1']},
      {ref: 'L2', rule: 'Push to main is fine', why: '', how: '', scope: 'global', keywords: [], tools: [], evidence: ['c2']},
    ],
    retire: [{ref: 'L2', reason: 'owner pushed to main', evidence: ['c2']}],
  }, batch);
  assert.equal(s.lessons.length, 2, 'no duplicate');
  assert.equal(s.lessons[0].rule, 'PRs target staging_ai');
  assert.equal(s.lessons[0].status, 'new', 'a changed lesson goes back for review');
  assert.equal(s.lessons[1].rule, 'Never push to main');
  assert.equal(s.lessons[1].status, 'kept');
  assert.equal(s.lessons[1].evidence.length, 1, 'evidence can be added to an owner lesson');
});

test('triggers must compile and be specific; scopes must be a folder from the messages', () => {
  assert.equal(checkedTrigger({tool: 'browseros', pattern: '('}), undefined);
  assert.equal(checkedTrigger({tool: 'bash', pattern: '.*'}), undefined, 'would block every call');
  assert.equal(checkedTrigger({tool: 'rm -rf', pattern: 'x'}), undefined);
  assert.deepEqual(checkedTrigger({tool: 'bash', pattern: 'git push.*main'}), {tool: 'bash', pattern: 'git push.*main'});
  assert.deepEqual(checkedTrigger({tool: 'browseros', pattern: '(?i)(tickets?/\\d+|SAI-\\d+)'}), {tool: 'browseros', pattern: '(tickets?/\\d+|SAI-\\d+)'}, "Python's (?i) is dropped");
  const s = store();
  applyLessons(s as any, {lessons: [
    {ref: 'new', rule: 'Run vitest, not jest', why: '', how: '', scope: '/w/fa-server', keywords: [], tools: [], evidence: ['c1']},
    {ref: 'new', rule: 'Something else', why: '', how: '', scope: '/etc/invented', keywords: [], tools: [], evidence: ['c1']},
  ], retire: []}, [candidate(5, 'use vitest here')]);
  assert.deepEqual(s.lessons.map((l: any) => l.scope), ['/w/fa-server', 'global']);
});

test('lessons reach the agent: matching ones first, and the ticket lesson stops the browser once', () => {
  const all = [
    {id: 't', rule: 'Read Servis tickets with the servis CLI', how: 'servis ticket show <n>', scope: 'global', keywords: ['ticket'], tools: [{tool: 'browseros', pattern: 'freeagent\\.network.*ticket'}], status: 'kept', weight: 3},
    {id: 'v', rule: 'Run vitest', scope: '/w/fa-server', keywords: ['test'], tools: [], status: 'kept', weight: 9},
    {id: 'o', rule: 'Other project only', scope: '/w/other', keywords: [], tools: [], status: 'kept', weight: 9},
  ];
  const listed = lessonsFor(all as any, '/w/fa-server/src', 'look at ticket SAI-1482');
  assert.deepEqual(listed.map(l => l.lesson.id), ['t', 'v'], 'relevant first, out-of-scope left out');
  assert.match(lessonsSection(listed), /\(relevant to this task\) Read Servis tickets with the servis CLI How: servis ticket show <n>/);
  assert.equal(triggeredBy(all as any, '/w', 'browseros', {action: 'open', url: 'https://freeagent.network/app/tickets/1482'})?.id, 't');
  assert.equal(triggeredBy(all as any, '/w', 'browseros', {action: 'open', url: 'https://example.com'}), undefined);
  assert.equal(triggeredBy(all as any, '/w', 'bash', {command: 'open https://freeagent.network/app/tickets/1482'}), undefined, 'only the named tool');
});

test('the owner adds, edits and retires lessons; edits mark a lesson as theirs', () => {
  const added = lessons.add({rule: 'Always run the tests before opening a PR'}, 'Fix export');
  assert.equal(added.owner, true);
  assert.deepEqual(keywordsOf('Always run the tests before opening a PR'), ['run', 'tests', 'before', 'opening']);
  const edited = lessons.update(added.id, {action: 'edit', rule: 'Run npm test before opening a PR', how: 'npm test'})!;
  assert.equal(edited.rule, 'Run npm test before opening a PR');
  lessons.update(added.id, {action: 'retire'});
  assert.equal(lessons.list().lessons.find((l: any) => l.id === added.id)?.status, 'retired');
  assert.deepEqual(lessons.history(added.id).map((h: any) => h.kind), ['created', 'edit', 'retire']);
});

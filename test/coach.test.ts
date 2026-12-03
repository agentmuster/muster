import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'muster-coach-'));
process.env.MUSTER_DATA_DIR = path.join(dir, 'data');
process.env.PI_BIN = path.resolve(import.meta.dirname, 'fake-coach-pi.mjs');
const project = path.join(dir, 'work', 'fa-web');
const lesson = (id: string, rule: string, extra: Record<string, unknown> = {}) => ({
  id, rule, why: '', how: '', scope: 'global', keywords: [], tools: [], evidence: [], status: 'kept', created: 1, updated: 1, ...extra,
});
mkdirSync(path.join(dir, 'data', 'lessons'), {recursive: true});
writeFileSync(path.join(dir, 'data', 'lessons', 'lessons.json'), JSON.stringify({processed: [], lessons: [
  lesson('a', 'Read Servis tickets with the servis CLI, not the browser', {how: 'servis ticket show <n>', keywords: ['ticket'], tools: [{tool: 'browseros', pattern: 'tickets?/\\d+'}]}),
  lesson('b', 'Other project only', {scope: '/elsewhere'}),
  lesson('c', 'PRs target staging first', {owner: true}),
]}));
mkdirSync(path.join(dir, 'work', 'sai-skills', 'skills', 'servis-tickets'), {recursive: true});
writeFileSync(path.join(dir, 'work', 'sai-skills', 'skills', 'servis-tickets', 'SKILL.md'), '---\nname: servis-tickets\ndescription: >\n  CLI to read and update Servis.ai tickets on FreeAgent.\n---\n# Servis');
mkdirSync(project, {recursive: true});
writeFileSync(path.join(project, 'AGENTS.md'), 'PRs always target staging_ai.');

const {lessons, buildPrompt, applyLessons} = await import('../server/lessons.js');
// Writes active.json from the store above, as the app does after any change.
lessons.update('c', {action: 'keep'});
const {coach, coachModel, coachPrompt, sameNote} = await import('../server/coach.js');
const {ledger} = await import('../server/coach-ledger.js');
const {skillCatalog} = await import('../server/skills-catalog.js');
const {flagged, reviewDue} = await import('../server/pi-lessons-extension.js');
coach.roots = [path.join(dir, 'work')];
const told: string[] = [];
coach.tell = (_thread, text) => told.push(text);
after(() => {
  coach.reset();
  rmSync(dir, {recursive: true, force: true});
});

const digest = (task: string, actions: any[] = [{tool: 'bash', args: '{"command":"ls"}', ok: true, result: 'src'}]) => ({task, actions, text: 'Looking at it.'});

test('the coach sees the lessons for the folder, skills from other projects, the folder rules and its earlier notes', () => {
  const notes = [
    {id: 'n0', thread: 't', cwd: project, at: 1, kind: 'review' as const, note: 'Earlier note', lessons: [], skills: [], outcome: 'followed' as const},
    {id: 'n1', thread: 't', cwd: project, at: 2, kind: 'before-call' as const, tool: 'browseros', note: 'Use the CLI', lessons: ['a'], skills: [], outcome: 'pending' as const},
  ];
  const actions = [{tool: 'browseros', args: '{"action":"open"}', ok: false, coach: 'n1'}, {tool: 'bash', args: 'servis ticket show 1', ok: true}];
  const prompt = coachPrompt({mode: 'watch', cwd: project, digest: digest('What does ticket SAI-1482 say?', actions), notes, skills: skillCatalog([path.join(dir, 'work')])});
  assert.match(prompt, /\[L1\] Read Servis tickets with the servis CLI, not the browser \| how: servis ticket show <n>/);
  assert(!prompt.includes('Other project only'), 'lessons for other folders are left out');
  assert.match(prompt, /\[S1\] servis-tickets: CLI to read and update Servis\.ai tickets on FreeAgent\. \(.*sai-skills\/skills\/servis-tickets\/SKILL\.md\)/);
  assert.match(prompt, /\[R1\] .*fa-web\/AGENTS\.md\nPRs always target staging_ai\./);
  assert.match(prompt, /- \(note, followed\) Earlier note\n- \[N1\] \(stopped browseros, not judged yet\) Use the CLI/);
  assert.match(prompt, /- browseros \{"action":"open"\} \(stopped by coach note \[N1\]\)\n- bash servis ticket show 1/);
  assert.match(prompt, /judge from what the agent did after it/);
  const gate = coachPrompt({mode: 'gate', cwd: project, digest: digest('x'), call: {tool: 'browseros', args: '{"action":"open"}'}, notes: [], skills: []});
  assert.match(gate, /The call it is about to make\nbrowseros/);
  assert(!gate.includes('Rules files'), 'a look before a call stays short');
  const settle = coachPrompt({mode: 'settle', cwd: project, digest: digest('x'), notes, skills: []});
  assert(!settle.includes('Lessons from the owner') && settle.includes('The run has ended'));
});

test('flagged calls: opening pages, risky commands, and anything a lesson points at', () => {
  const list = [{id: 'a', rule: '', scope: 'global', keywords: [], tools: [{tool: 'bash', pattern: 'curl.*freeagent'}], status: 'kept', weight: 1}];
  assert(flagged(list as any, '/w', 'browseros', {action: 'open', url: 'https://x'}));
  assert(!flagged(list as any, '/w', 'browseros', {action: 'click', selector: 'a'}), 'clicks are not slowed down');
  assert(flagged(list as any, '/w', 'bash', {command: 'git push origin main'}));
  assert(flagged(list as any, '/w', 'bash', {command: 'curl https://freeagent.network/api'}));
  assert(!flagged(list as any, '/w', 'bash', {command: 'npm test'}));
});

test('reviews come after a few steps and some time, or after a minute of any activity; never while idle', () => {
  assert(!reviewDue(5, 10_000), 'busy, but too soon');
  assert(reviewDue(3, 20_000), 'three steps and twenty seconds');
  assert(!reviewDue(1, 40_000), 'one slow step: wait for the minute');
  assert(reviewDue(1, 60_000));
  assert(!reviewDue(0, 600_000), 'nothing new, nothing to review');
});

test('the model: gpt-6.1-terra when Pi has it, else gpt-5.6-terra', async () => {
  assert.equal(await coachModel([{id: 'openai-codex/gpt-5.6-terra', model: 'gpt-5.6-terra'}, {id: 'openai-codex/gpt-6.1-terra', model: 'gpt-6.1-terra'}]), 'openai-codex/gpt-6.1-terra');
  assert.equal(await coachModel([{id: 'openai-codex/gpt-5.6-terra', model: 'gpt-5.6-terra'}]), 'openai-codex/gpt-5.6-terra');
});

test('notes go into the ledger with the lessons they rely on, and later reviews judge them', async () => {
  const given = await coach.watch('t1', project, digest('Read ticket SAI-1482 in servis'));
  assert.equal(given?.note, 'Use the servis-tickets skill for tickets.');
  const [note] = ledger.forThread('t1');
  assert.deepEqual(note.lessons, ['a']);
  assert.match(note.skills[0], /servis-tickets\/SKILL\.md$/);
  assert.equal(note.outcome, 'pending');
  // The next review sees where the note reached the agent and what it did after.
  const after = [{tool: 'coach', args: '', coach: note.id}, {tool: 'bash', args: 'servis ticket show 1482', ok: true}];
  assert.equal(await coach.watch('t1', project, digest('Read ticket SAI-1482 in servis', after)), undefined, 'not repeated');
  assert.equal(ledger.forThread('t1')[0].outcome, 'followed');
  assert.equal(await coach.watch('t2', project, digest('Refactor the parser')), undefined, 'nothing to say');
});

test('a look before a call can stop it; repeating the call is an override; a slow look lets the call through', async () => {
  const stopped = await coach.gate('t3', project, digest('Read ticket 1482'), {tool: 'browseros', args: '{"action":"open","url":"https://freeagent.network/app/tickets/1482"}'});
  assert.equal(stopped?.note, 'Read the ticket with servis_read_ticket instead of the browser.');
  coach.override('t9', stopped!.id);
  assert.equal(ledger.forThread('t3')[0].outcome, 'pending', 'another thread cannot judge it');
  coach.override('t3', stopped!.id);
  assert.equal(ledger.forThread('t3')[0].outcome, 'overridden');
  const started = Date.now();
  assert.equal(await coach.gate('t4', project, digest('SLOW'), {tool: 'bash', args: 'git push'}), undefined);
  assert(Date.now() - started < 7500, 'the look gives up after about 6 seconds');
});

test('at the end of a run, notes no review got to are judged', async () => {
  const given = await coach.watch('t5', project, digest('Read ticket SAI-77 in servis'));
  await coach.settle('t5', project, digest('Read ticket SAI-77 in servis', [{tool: 'coach', args: '', coach: given!.id}, {tool: 'browseros', args: '{"action":"open"}', ok: true}]));
  assert.equal(ledger.forThread('t5')[0].outcome, 'ignored');
  const stats = ledger.stats(0);
  assert.equal(stats.notes, 2);
  assert.equal(stats.stopped, 1);
  assert.deepEqual([stats.followed, stats.ignored, stats.overridden], [1, 1, 1]);
  assert.deepEqual(ledger.byLesson().get('a'), {coached: 3, followed: 1, ignored: 1, overridden: 1});
  assert.equal(lessons.list().lessons.find(l => l.id === 'a')?.fired, 3, 'each note counts as a use of the lesson');
});

test("the owner's corrections become lessons at once; ordinary messages teach nothing", async () => {
  const thread = {id: 't6', cwd: project, title: 'Look into ACME-12'};
  assert.equal(await coach.learn(thread, 'yes, go ahead', ''), undefined, 'acknowledgements never reach the model');
  assert.equal(await coach.learn(thread, 'Now add a test for the empty case please', 'Done.'), undefined);
  const learned = await coach.learn(thread, "Don't open Jira in the browser for this repo, use the jira CLI", 'I opened ACME-12 in the browser.');
  assert.equal(learned?.created, true);
  assert.equal(learned?.lesson.status, 'new');
  assert.equal(learned?.lesson.scope, project, 'a folder lesson stays in its folder');
  assert.match(told.at(-1)!, /^Learned from your message: “Read Jira issues with the jira CLI, not the browser”/);
  const active = (await import('node:fs')).readFileSync(path.join(dir, 'data', 'lessons', 'active.json'), 'utf8');
  assert(active.includes('Read Jira issues with the jira CLI'), 'the next run and the next coach check see it');
  // Saying it again adds evidence to the lesson the agent should have followed.
  const again = await coach.learn(thread, 'Again: tickets come from the servis CLI', '');
  assert.equal(again?.created, false);
  assert.equal(lessons.list().lessons.find(l => l.id === 'a')?.evidence.length, 1);
});

test('the learning run sees how lessons landed and can sharpen, retire or flag them', () => {
  const misses = ledger.misses(0);
  assert.equal(misses.length, 2);
  const store = {lessons: lessons.list().lessons.map(({coached, ...l}: any) => l), processed: []};
  const prompt = buildPrompt(store.lessons as any, [], {tallies: ledger.byLesson(), misses});
  assert.match(prompt, /Read Servis tickets with the servis CLI, not the browser \| how: servis ticket show <n> \| scope: global \| coached 3: followed 1, ignored 1, overridden 1/);
  assert.match(prompt, /\[o1\] about L\d · overridden · .* · stopped browseros: Read the ticket with servis_read_ticket/);
  assert.match(prompt, /New owner messages:\n\n\(none\)/);
  const ref = (id: string) => `L${store.lessons.filter((l: any) => l.status !== 'retired').findIndex((l: any) => l.id === id) + 1}`;
  const changed = applyLessons(store as any, {
    lessons: [
      {ref: ref('a'), rule: 'Read Servis ticket pages with the servis CLI', why: '', how: 'servis ticket show <n>', scope: 'global', keywords: ['ticket'], tools: [], evidence: ['o1']},
      {ref: 'new', rule: 'Lessons need the owner\'s words', why: '', how: '', scope: 'global', keywords: [], tools: [], evidence: ['o2']},
    ],
    retire: [],
    attention: [{ref: ref('c'), reason: 'Agents keep going ahead anyway'}],
  }, [], Date.now(), misses);
  assert.equal(changed, 2);
  assert.equal(store.lessons.find((l: any) => l.id === 'a')!.rule, 'Read Servis ticket pages with the servis CLI');
  assert(!store.lessons.some((l: any) => l.rule.startsWith('Lessons need')), 'coach notes alone never make a new lesson');
  assert.equal((store.lessons.find((l: any) => l.id === 'c') as any).attention.reason, 'Agents keep going ahead anyway');
});

test('a note said again in other words counts as a repeat', () => {
  const first = 'For the Learnings UI acceptance check, use the installed playwright-cli skill at `/w/.pi/skills/playwright-cli/SKILL.md` rather than maintaining an ad-hoc `playwright-core` script; capture the persisted lesson and the later relevant-run injection as the L13 evidence.';
  const again = 'Use the installed playwright-cli skill (`/w/.pi/skills/playwright-cli/SKILL.md`) for the Learnings UI acceptance check, not the ad-hoc playwright-core script. Capture the persisted corrective lesson and its later relevant-run injection as the L13 evidence.';
  assert(sameNote(first, again));
  assert(!sameNote(first, 'Run the test suite before pushing; the AGENTS.md rule says PRs target staging_ai.'));
});

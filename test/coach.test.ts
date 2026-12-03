import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'muster-coach-'));
process.env.MUSTER_DATA_DIR = path.join(dir, 'data');
process.env.PI_BIN = path.resolve(import.meta.dirname, 'fake-coach-pi.mjs');
mkdirSync(path.join(dir, 'data', 'lessons'), {recursive: true});
writeFileSync(path.join(dir, 'data', 'lessons', 'active.json'), JSON.stringify({lessons: [
  {id: 'a', rule: 'Read Servis tickets with the servis CLI, not the browser', how: 'servis ticket show <n>', scope: 'global', keywords: ['ticket'], tools: [{tool: 'browseros', pattern: 'tickets?/\\d+'}], status: 'kept', weight: 2},
  {id: 'b', rule: 'Other project only', scope: '/elsewhere', keywords: [], tools: [], status: 'kept', weight: 1},
]}));
const project = path.join(dir, 'work', 'fa-web');
mkdirSync(path.join(dir, 'work', 'sai-skills', 'skills', 'servis-tickets'), {recursive: true});
writeFileSync(path.join(dir, 'work', 'sai-skills', 'skills', 'servis-tickets', 'SKILL.md'), '---\nname: servis-tickets\ndescription: >\n  CLI to read and update Servis.ai tickets on FreeAgent.\n---\n# Servis');
mkdirSync(project, {recursive: true});
writeFileSync(path.join(project, 'AGENTS.md'), 'PRs always target staging_ai.');

const {coach, coachModel, coachPrompt} = await import('../server/coach.js');
const {skillCatalog} = await import('../server/skills-catalog.js');
const {flagged, reviewDue} = await import('../server/pi-lessons-extension.js');
coach.roots = [path.join(dir, 'work')];
after(() => {
  coach.reset();
  rmSync(dir, {recursive: true, force: true});
});

const digest = (task: string) => ({task, actions: [{tool: 'bash', args: '{"command":"ls"}', ok: true, result: 'src'}], text: 'Looking at it.'});

test('the coach sees the lessons for the folder, skills from other projects and the folder rules', () => {
  const prompt = coachPrompt({mode: 'watch', cwd: project, digest: digest('What does ticket SAI-1482 say?'), given: ['Earlier note'], skills: skillCatalog([path.join(dir, 'work')])});
  assert.match(prompt, /\[L1\] Read Servis tickets with the servis CLI, not the browser \| how: servis ticket show <n>/);
  assert(!prompt.includes('Other project only'), 'lessons for other folders are left out');
  assert.match(prompt, /\[S1\] servis-tickets: CLI to read and update Servis\.ai tickets on FreeAgent\. \(.*sai-skills\/skills\/servis-tickets\/SKILL\.md\)/);
  assert.match(prompt, /\[R1\] .*fa-web\/AGENTS\.md\nPRs always target staging_ai\./);
  assert.match(prompt, /Notes already given in this session\n- Earlier note/);
  const gate = coachPrompt({mode: 'gate', cwd: project, digest: digest('x'), call: {tool: 'browseros', args: '{"action":"open"}'}, given: [], skills: []});
  assert.match(gate, /The call it is about to make\nbrowseros/);
  assert(!gate.includes('Rules files'), 'a look before a call stays short');
});

test('flagged calls: opening pages, risky commands, and anything a lesson points at', () => {
  const lessons = [{id: 'a', rule: '', scope: 'global', keywords: [], tools: [{tool: 'bash', pattern: 'curl.*freeagent'}], status: 'kept', weight: 1}];
  assert(flagged(lessons as any, '/w', 'browseros', {action: 'open', url: 'https://x'}));
  assert(!flagged(lessons as any, '/w', 'browseros', {action: 'click', selector: 'a'}), 'clicks are not slowed down');
  assert(flagged(lessons as any, '/w', 'bash', {command: 'git push origin main'}));
  assert(flagged(lessons as any, '/w', 'bash', {command: 'curl https://freeagent.network/api'}));
  assert(!flagged(lessons as any, '/w', 'bash', {command: 'npm test'}));
});

test('the model: gpt-6.1-terra when Pi has it, else gpt-5.6-terra', async () => {
  assert.equal(await coachModel([{id: 'openai-codex/gpt-5.6-terra', model: 'gpt-5.6-terra'}, {id: 'openai-codex/gpt-6.1-terra', model: 'gpt-6.1-terra'}]), 'openai-codex/gpt-6.1-terra');
  assert.equal(await coachModel([{id: 'openai-codex/gpt-5.6-terra', model: 'gpt-5.6-terra'}]), 'openai-codex/gpt-5.6-terra');
});

test('a review returns a note once; a look before a call can stop it; a slow look lets the call through', async () => {
  const note = await coach.watch('t1', project, digest('Read ticket SAI-1482 in servis'));
  assert.equal(note, 'Use the servis-tickets skill for tickets.');
  assert.equal(await coach.watch('t1', project, digest('Read ticket SAI-1482 in servis')), undefined, 'not repeated');
  assert.equal(await coach.watch('t2', project, digest('Refactor the parser')), undefined, 'nothing to say');
  const reason = await coach.gate('t3', project, digest('Read ticket 1482'), {tool: 'browseros', args: '{"action":"open","url":"https://freeagent.network/app/tickets/1482"}'});
  assert.equal(reason, 'Read the ticket with servis_read_ticket instead of the browser.');
  const started = Date.now();
  assert.equal(await coach.gate('t4', project, digest('SLOW'), {tool: 'bash', args: 'git push'}), undefined);
  assert(Date.now() - started < 7500, 'the look gives up after about 6 seconds');
});

test('reviews come after a few steps and some time, or after a minute of any activity; never while idle', () => {
  assert(!reviewDue(5, 10_000), 'busy, but too soon');
  assert(reviewDue(3, 20_000), 'three steps and twenty seconds');
  assert(!reviewDue(1, 40_000), 'one slow step: wait for the minute');
  assert(reviewDue(1, 60_000));
  assert(!reviewDue(0, 600_000), 'nothing new, nothing to review');
});

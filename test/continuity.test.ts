import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, realpathSync, writeFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'muster-continuity-')));
process.env.MUSTER_DATA_DIR = path.join(home, 'data');
process.env.MUSTER_WORKSPACE_ROOTS = home;
process.env.HOME = home;
const repo = path.join(home, 'demo');
mkdirSync(repo);
const git = (...args: string[]) => execFileSync('git', args, {cwd: repo});
git('init', '-q', '-b', 'main');
git('remote', 'add', 'origin', 'https://github.com/test/example.git');
git('-c', 'user.email=a@example.org', '-c', 'user.name=sample', 'commit', '--allow-empty', '-qm', 'start');
const {review, checkout, prFinding} = await import('../server/continuity.js');
const thread: any = {id: 'test', cwd: repo, context: [], messages: []};
after(() => rmSync(home, {force: true, recursive: true}));
test('bind checks to requested PR and target, distinguish an open and unverified PR', () => {
  const url = 'https://github.com/test/example/pull/1';
  const p = {
    repository: 'test/example',
    number: 1,
    target: 'main',
    head: 'a'.repeat(40),
    checks: [],
    state: 'merged' as const,
    included: true,
  };
  assert.equal(prFinding(url, p, 'main').state, 'confirmed');
  assert.equal(prFinding(url, {...p, included: false}, 'main').state, 'unknown');
  assert.equal(prFinding(url, {...p, state: 'open'}, 'main').state, 'changed');
  assert.throws(() => prFinding(url, p, 'other'));
});
test('stale and cross-project drafts fail closed', async () => {
  const first = await review(thread, {});
  await review(thread, {accept: first.version});
  assert.equal(first.checkout.repo, 'test/example');
  writeFileSync(path.join(repo, 'new'), 'draft');
  assert.notEqual((await checkout(repo)).stamp, first.checkout.stamp);
  await assert.rejects(() => review(thread, {accept: first.version}), /Evidence changed/);
  await assert.rejects(() => review(thread, {links: ['https://github.com/another/example/pull/1']}), /checkout/);
  const offline = await review(thread, {links: ['https://github.com/test/example/pull/1']});
  assert(offline.facts.find((f) => f.url)?.state === 'unknown');
  assert.equal((await checkout(home)).revision, '');
});
import {compareContext} from '../shared/recovery.js';
test('missing wording is a candidate, preserved wording is excluded', () => {
  const turns = [
    {id: 'one', role: 'user', text: 'Leave retries unchanged. Keep local copies.'},
    {id: 'two', role: 'assistant', text: 'The first build failed.'},
  ];
  assert.deepEqual(
    compareContext(turns, 'Keep local copies').map((m) => m.text),
    ['Leave retries unchanged.', 'The first build failed.'],
  );
});
test('approved practice interrupts once, records actual reuse, and respects rollback', async () => {
  const {replay} = await import('../server/practice.js');
  const {default: extension} = await import('../server/practice-extension.js');
  const {rule, passed} = replay(
    [1, 2, 3].map((at) => ({failed: 'npm test', then: 'pnpm test', engine: 'pi', at})),
    'legacy',
  );
  assert(passed);
  const file = path.join(home, 'practice');
  process.env.MUSTER_PRACTICE = file;
  process.env.MUSTER_PRACTICE_SETUP = file + '.setup';
  writeFileSync(file + '.setup', JSON.stringify({scope: 'legacy'}));
  writeFileSync(file, JSON.stringify({active: rule}));
  const hooks: any = {};
  extension({on: (event: string, hook: any) => (hooks[event] = hook)});
  hooks.before_agent_start();
  const trigger = {toolName: 'bash', input: {command: 'npm test'}};
  assert.equal(hooks.tool_call(trigger).block, true);
  assert.equal(hooks.tool_call(trigger), undefined);
  hooks.tool_result({toolName: 'bash', input: {command: 'pnpm test'}, isError: false});
  const {readFileSync} = await import('node:fs');
  assert.match(readFileSync(file + '.events', 'utf8'), /succeeded/);
  writeFileSync(file, '{}');
  hooks.before_agent_start();
  assert.equal(hooks.tool_call(trigger), undefined);
});
test('correct selected drafts only, protect later edits and filter outdated checkpoints', async () => {
  const {memory, currentItems} = await import('../server/memory.js');
  const {jobs} = await import('../server/jobs.js');
  const {lessons} = await import('../server/lessons.js');
  const {storeRecord, readRecord} = await import('../server/continuity.js');
  const folder = path.join(home, 'data', 'lessons');
  mkdirSync(folder, {recursive: true});
  const rule = 'Use npm test.';
  const example = {id: 'A', status: 'kept', scope: repo, rule, evidence: [], updated: 1};
  writeFileSync(
    path.join(folder, 'lessons.json'),
    JSON.stringify({lessons: [example, {...example, id: 'B', scope: path.join(home, 'elsewhere')}]}),
  );
  const t = {...thread, appliedLessons: [{id: 'A', rule}]};
  jobs.threads.set(t.id, t);
  const source = [{id: 'message', text: rule, role: 'user'}];
  const key = 'handoff:' + t.id;
  storeRecord(key, {version: '1', text: rule});
  const start = await memory(t, {});
  assert.equal(start.rules.length, 1);
  const mode = {mode: 'change', rule: 'Use pnpm test.', selected: [t.id]};
  const changed = await memory(t, {...mode, version: start.version});
  assert.equal(readRecord<any>(key, {}).text, mode.rule);
  assert.deepEqual(currentItems(t, source), []);
  assert.equal(lessons.list().lessons.find((x) => x.id === 'B')?.rule, rule);
  const restored = await memory(t, {mode: 'undo', version: changed.version});
  assert.deepEqual(currentItems(t, source), source);
  assert.equal(readRecord<any>(key, {}).text, rule);
  const next = await memory(t, {...mode, version: restored.version});
  storeRecord(key, {version: '1', text: 'A manual edit'});
  await assert.rejects(() => memory(t, {mode: 'undo', version: next.version}), /Guidance or drafts changed/);
  assert.equal(readRecord<any>(key, {}).text, 'A manual edit');
  jobs.threads.delete(t.id);
});
test('separate edits on different paths or base lines stay independent', async () => {
  const {hunks} = await import('../server/coordination.js');
  const line = (file: string, at: number, value: string) =>
    hunks('diff --git a/x b/x\n+++ b/' + file + '\n@@ -' + at + ' +1 @@\n-old\n+' + value);
  const key = [...line('api', 1, 'one').keys()][0];
  assert(!line('elsewhere', 1, 'one').has(key));
  assert(!line('api', 2, 'one').has(key));
  assert.equal(line('api', 1, 'two').get(key)?.after, 'two');
});
test('completion evidence distinguishes absent, failing, cancelled and stale tests', async () => {
  const {verification} = await import('../server/verification.js');
  const file = path.join(repo, 'fixture.test.mjs');
  const start = async () => verification(thread, {mode: 'run', approval: (await verification(thread, {})).approval});
  assert.equal((await start()).last?.result, 'No passing tests');
  writeFileSync(file, 'throw Error("intentional")');
  assert.equal((await start()).last?.result, 'Failed');
  const old = await verification(thread, {});
  writeFileSync(file, 'import test from "node:test";test("wait",async()=>await new Promise(resolve=>setTimeout(resolve,5000)));');
  await assert.rejects(() => verification(thread, {mode: 'run', approval: old.approval}), /Checkout changed/);
  const pending = start();
  for (let i = 0; i < 15 && !(await verification(thread, {})).active; i++) await new Promise((r) => setTimeout(r, 30));
  await new Promise((r) => setTimeout(r, 160));
  const startCancel = Date.now();
  await verification(thread, {mode: 'cancel'});
  assert.equal((await pending).last?.result, 'Cancelled');
  assert(Date.now() - startCancel < 4000);
  rmSync(file);
});
test('a different held-out command cannot qualify an automatic suggestion', async () => {
  const {replay} = await import('../server/practice.js');
  const runs = [1, 2, 3].map((at) => ({at, engine: 'pi', failed: 'npm test', then: at === 3 ? 'yarn test' : 'pnpm test'}));
  assert(!replay(runs, 'legacy').passed);
});
test('failures stay quiet for polls and reset on a new input, success or dismissal', async () => {
  const {observe, repeated} = await import('../server/repetition.js');
  const task = {...thread, id: 'retry', run: {id: 'run'}, events: [], messages: [], title: 'demo', updated: Date.now()};
  const fail = (cmd = 'npm test') => observe(task, cmd, 'missing module', true, 'run');
  for (let i = 0; i < 3; i++) await fail('npm test --watch');
  assert(!(await repeated(task, {})).item);
  await fail();
  await fail();
  writeFileSync(path.join(repo, 'input'), 'changed');
  await fail();
  assert(!(await repeated(task, {})).item);
  await fail();
  await fail();
  const warning = (await repeated(task, {})).item;
  assert.equal(warning?.count, 3);
  await repeated(task, {dismiss: warning?.key});
  await fail();
  assert(!(await repeated(task, {})).item);
  await observe(task, 'npm test', 'ok', false, 'run');
  await fail();
  assert(!(await repeated(task, {})).item);
});

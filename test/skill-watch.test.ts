import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = path.join(mkdtempSync(path.join(os.tmpdir(), 'muster-toolsmith-')), '.local', 'data');
const {SkillWatch, runDigest, worthWatching, readFindings, improveText, failed} = await import('../server/skill-watch.js');

const skills = [
  {name: 'acme-tickets', description: 'Read Acme tickets', path: '/skills/acme-tickets/SKILL.md', project: 'global'},
  {name: 'db-query', description: 'Query the database', path: '/skills/db-query/SKILL.md', project: 'global'},
];

/** A run: the owner's ask, then tool calls with their results; true marks a failure. */
function run(ask: string, calls: [string, string, boolean][]) {
  const messages: any[] = [{role: 'user', content: 'earlier ask'}, {role: 'assistant', content: 'earlier reply'}, {role: 'user', content: ask}];
  calls.forEach(([name, args, bad], i) => {
    messages.push({role: 'assistant', content: '', toolCalls: [{id: 'c' + i, function: {name, arguments: args}}]});
    messages.push({role: 'tool', toolCallId: 'c' + i, content: bad ? 'Error: 401 Unauthorized' : 'fine'});
  });
  messages.push({role: 'assistant', content: 'Done: the ticket is updated.'});
  return messages;
}

test('the digest covers the last run only, numbers each step and shows why failures failed', () => {
  const digest = runDigest(run('Update TIC400123', [
    ['bash', '{"command":"cat ~/skills/acme-tickets/SKILL.md"}', false],
    ['bash', '{"command":"acme ticket show 400123"}', true],
    ['bash', '{"command":"acme login"}', false],
  ]));
  assert.equal(digest.ask, 'Update TIC400123');
  assert.equal(digest.calls, 3);
  assert.equal(digest.errors, 1);
  assert.match(digest.steps[1], /^\[2\] bash .*acme ticket show 400123.* → FAILED: Error: 401 Unauthorized$/);
  assert.deepEqual(digest.skillFiles, ['~/skills/acme-tickets/SKILL.md']);
  assert.equal(digest.reply, 'Done: the ticket is updated.');
});

test('only runs that used a skill or struggled are worth a look', () => {
  const ok = (n: number) => Array.from({length: n}, (_, i) => ['bash', `{"command":"ls ${i}"}`, false] as [string, string, boolean]);
  assert.equal(worthWatching(runDigest(run('quick', ok(3)))), false);
  assert.equal(worthWatching(runDigest(run('plain', ok(8)))), false);
  assert.equal(worthWatching(runDigest(run('struggled', [...ok(3), ['bash', '{}', true], ['bash', '{}', true]]))), true);
  assert.equal(worthWatching(runDigest(run('skill', [...ok(3), ['read', '{"path":"/x/skills/db-query/SKILL.md"}', false]]))), true);
});

test('shell failures count by exit code as well as by error marks', () => {
  assert.equal(failed('output\n\nCommand exited with code 2'), true);
  assert.equal(failed('Command exited with code 0'), false);
  assert.equal(failed('all good'), false);
});

test('findings name a known skill or a new one, are capped at three and lose secrets', () => {
  const found = readFindings(
    {
      findings: [
        {skill: 'S1', gap: 'The skill never says a 401 after refresh means the API client user is inactive.', fix: 'script', change: 'Add `acme doctor` that checks the token user.'},
        {skill: 'S9', gap: 'unknown ref', fix: 'skill', change: 'x'},
        {skill: 'new', name: 'Dev2 Refresh!', gap: 'No skill for refreshing a tenant.', fix: 'both', change: 'Use key sk-abcdefghijklmnopqrstuvwxyz123456 in a script.'},
        {skill: 'S2', gap: '', fix: 'skill', change: 'empty gap'},
        {skill: 'S2', gap: 'fourth', fix: 'odd', change: 'dropped by the cap'},
      ],
    },
    skills as any,
    {id: 't1', title: 'Update the ticket'},
    1000,
  );
  assert.deepEqual(found.map(f => [f.key, f.skill, f.fix]), [
    ['/skills/acme-tickets/SKILL.md', 'acme-tickets', 'script'],
    ['new:dev2-refresh', 'dev2-refresh', 'both'],
  ]);
  assert.doesNotMatch(found[1].change, /sk-abcdefghij/);
});

test('a run is judged once; findings group by skill; approving starts one thread and clears the proposal', async () => {
  const watch = new SkillWatch();
  const started: {cwd: string; title: string; text: string}[] = [];
  const messages = run('Update TIC400123', [
    ['bash', '{"command":"cat ~/skills/acme-tickets/SKILL.md"}', false],
    ['bash', '{"command":"acme ticket show 400123"}', true],
    ['bash', '{"command":"grep -r token ~/skills/acme-tickets/lib"}', false],
    ['bash', '{"command":"acme ticket show 400123"}', true],
  ]);
  const prompts: string[] = [];
  watch.host = {
    enabled: () => true,
    thread: id => ({id, title: 'Update ticket ' + id, cwd: '/work', messages}),
    skills: () => skills as any,
    startThread: (cwd, title, text) => (started.push({cwd, title, text}), 'improver'),
    threadExists: id => id === 'improver',
    defaultCwd: () => '/work',
  };
  watch.ask = (async (options: any) => {
    prompts.push(options.prompt);
    return {findings: [{skill: 'S1', gap: 'The token user check is missing.', fix: 'script', change: 'Add `acme doctor`.'}]};
  }) as any;

  assert.equal((await watch.check('a')).length, 1);
  assert.equal((await watch.check('a')).length, 0, 'the same run is not judged twice');
  await watch.check('b');
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /\[S1\] acme-tickets/);
  assert.match(prompts[0], /4 tool calls, 2 failed/);

  let list = watch.list();
  assert.equal(list.proposals.length, 1);
  assert.equal(list.proposals[0].findings.length, 2);
  assert.equal(list.proposals[0].fix, 'script');

  assert.equal(watch.improve('/skills/acme-tickets/SKILL.md'), 'improver');
  assert.equal(started.length, 1);
  assert.equal(started[0].cwd, '/skills/acme-tickets');
  assert.equal(started[0].title, 'Improve the acme-tickets skill');
  assert.match(started[0].text, /SKILL\.md stays brief/);
  assert.match(started[0].text, /extend the skill's existing CLI/);
  list = watch.list();
  assert.equal(list.proposals.length, 0);
  assert.deepEqual(list.improving, [{key: '/skills/acme-tickets/SKILL.md', skill: 'acme-tickets', thread: 'improver'}]);
  assert.throws(() => watch.improve('/skills/acme-tickets/SKILL.md'), /gone/);
});

test('dismissing hides a proposal until a newer finding arrives; nothing is watched while learning is off', async () => {
  const watch = new SkillWatch();
  let enabled = false;
  let calls = 0;
  const messages = run('Query', [
    ['read', '{"path":"/skills/db-query/SKILL.md"}', false],
    ['bash', '{}', true],
    ['bash', '{}', true],
    ['bash', '{}', false],
  ]);
  watch.host = {...watch.host, enabled: () => enabled, thread: id => ({id, title: id, cwd: '/w', messages}), skills: () => skills as any, threadExists: () => false};
  watch.ask = (async () => (calls++, {findings: [{skill: 'S2', gap: 'Writes are not covered.', fix: 'skill', change: 'One line on writes.'}]})) as any;
  watch.observe('x');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls, 0);
  enabled = true;
  await watch.check('d1');
  watch.dismiss('/skills/db-query/SKILL.md');
  assert.equal(watch.list().proposals.some((p: any) => p.key === '/skills/db-query/SKILL.md'), false);
  await new Promise(resolve => setTimeout(resolve, 5));
  await watch.check('d2');
  assert.equal(watch.list().proposals.find((p: any) => p.key === '/skills/db-query/SKILL.md')?.findings.length, 1);
  assert.match(improveText({key: 'new:x', skill: 'x', findings: [], fix: 'script'}), /a new skill "x"/);
});

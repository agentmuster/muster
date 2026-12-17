import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MUSTER_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'muster-lessons-'));
const {ACKNOWLEDGEMENT, BAR_VERSION, SCOPE_VERSION, applyAudit, applyLessons, applyRescope, auditPrompt, buildPrompt, learningState, lessons, rescopePrompt, unaudited, unscoped} = await import('../server/lessons.js');
const {lessonsFor, lessonsSection} = await import('../server/pi-lessons-extension.js');

const candidate = (n: number, text: string, cwd = '/w/fa-server') => ({
  id: n, session: 's' + n, engine: 'pi', title: 'Fix SAI-' + n, cwd, at: 1_796_000_000, text, before: 'I opened the ticket in the browser.',
});
const store = () => ({lessons: [] as any[], processed: [] as string[]});

test('owner messages become lessons with their quotes; acknowledgements never reach the model', () => {
  for (const ack of ['yes', 'ok go ahead', 'thanks!', 'Deploy it', 'continue please']) assert(ACKNOWLEDGEMENT.test(ack), ack);
  for (const real of ['use the servis CLI for tickets, not the browser', 'yes but target staging_ai']) assert(!ACKNOWLEDGEMENT.test(real), real);
  const s = store();
  const batch = [candidate(1, 'use the servis cli to read tickets, not neo browser'), candidate(2, 'yes')];
  assert.match(buildPrompt([], batch), /\[c1\] \d{4}-\d\d-\d\d \d\d:\d\d · pi · \/w\/fa-server · no project\nagent: I opened the ticket in the browser\.\nowner: use the servis cli/);
  const changed = applyLessons(s as any, {
    lessons: [{
      ref: 'new', kind: 'how-to-work', later: 'Looking up any ticket', rule: 'Read Servis tickets with the servis CLI, not the browser.', why: 'Faster, no sign-in', how: 'servis ticket show <n>',
      scope: 'global', evidence: ['c1'],
    }, {ref: 'new', kind: 'how-to-work', later: 'x', rule: 'Made up without evidence', why: '', how: '', scope: 'global', evidence: ['c9']},
      {ref: 'new', kind: 'what-to-build', later: '', rule: 'Show a spinner while threads load', why: '', how: '', scope: 'global', evidence: ['c1']},
      {ref: 'new', kind: 'how-to-work', later: '', rule: 'No future task named', why: '', how: '', scope: 'global', evidence: ['c1']}],
    retire: [],
  }, batch);
  assert.equal(changed, 1, 'a lesson needs evidence, the how-to-work kind and a later task it would change');
  const [lesson] = s.lessons;
  assert.equal(lesson.status, 'new');
  assert.equal(lesson.evidence[0].quote, 'use the servis cli to read tickets, not neo browser');
  assert.equal(s.processed.length, 2);
});

test('refining keeps one lesson; the owner\'s lessons are never changed or retired by the learning run', () => {
  const s = store();
  s.lessons.push(
    {id: 'a', rule: 'PRs target staging', why: '', how: '', scope: 'global', evidence: [], status: 'kept', created: 0, updated: 0},
    {id: 'b', rule: 'Never push to main', why: '', how: '', scope: 'global', evidence: [], status: 'kept', owner: true, created: 0, updated: 0},
  );
  const batch = [candidate(3, 'PRs go to staging_ai now, not staging'), candidate(4, 'ok push to main this once')];
  applyLessons(s as any, {
    lessons: [
      {ref: 'L1', kind: 'how-to-work', later: 'Any PR', rule: 'PRs target staging_ai', why: 'renamed branch', how: '', scope: 'global', evidence: ['c1']},
      {ref: 'L2', kind: 'how-to-work', later: 'Any push', rule: 'Push to main is fine', why: '', how: '', scope: 'global', evidence: ['c2']},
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

test('scopes must be a folder from the messages', () => {
  const s = store();
  applyLessons(s as any, {lessons: [
    {ref: 'new', kind: 'how-to-work', later: 'Any test run', rule: 'Run vitest, not jest', why: '', how: '', scope: '/w/fa-server', evidence: ['c1']},
    {ref: 'new', kind: 'how-to-work', later: 'Anything', rule: 'Something else', why: '', how: '', scope: '/etc/invented', evidence: ['c1']},
  ], retire: []}, [candidate(5, 'use vitest here')]);
  assert.deepEqual(s.lessons.map((l: any) => l.scope), ['/w/fa-server', 'global']);
});

test('every lesson for the folder reaches the agent, the owner\'s first; none from other folders', () => {
  const all = [
    {id: 't', rule: 'Read Servis tickets with the servis CLI', how: 'servis ticket show <n>', scope: 'global', status: 'kept', weight: 3},
    {id: 'v', rule: 'Run vitest', scope: '/w/fa-server', status: 'kept', weight: 9},
    {id: 'm', rule: 'Mine', scope: 'global', status: 'kept', owner: true, weight: 0},
    {id: 'o', rule: 'Other project only', scope: '/w/other', status: 'kept', weight: 9},
  ];
  const listed = lessonsFor(all as any, '/w/fa-server/src');
  assert.deepEqual(listed.map(l => l.id), ['m', 'v', 't']);
  assert.match(lessonsSection(listed), /\n- Read Servis tickets with the servis CLI How: servis ticket show <n>$/);
  // In another clone of fa-server, Muster passes the project, and the lesson for it applies there too.
  const clone = [{...all[1], scope: 'projects:bitbucket.org/acme/fa-server', projects: ['bitbucket.org/acme/fa-server']}];
  assert.deepEqual(lessonsFor(clone as any, '/staging/server-staging').map(l => l.id), []);
  // A thread started in the home folder that works in fa-server gets it too.
  process.env.MUSTER_PROJECTS = JSON.stringify(['github.com/agentmuster/muster', 'bitbucket.org/acme/fa-server']);
  assert.deepEqual(lessonsFor(clone as any, '/home/dana').map(l => l.id), ['v']);
  delete process.env.MUSTER_PROJECTS;
});

test('the owner adds, edits and retires lessons; edits mark a lesson as theirs', () => {
  const added = lessons.add({rule: 'Always run the tests before opening a PR'}, 'Fix export');
  assert.equal(added.owner, true);
  const edited = lessons.update(added.id, {action: 'edit', rule: 'Run npm test before opening a PR', how: 'npm test'})!;
  assert.equal(edited.rule, 'Run npm test before opening a PR');
  lessons.update(added.id, {action: 'retire'});
  assert.equal(lessons.list().lessons.find((l: any) => l.id === added.id)?.status, 'retired');
  assert.deepEqual(lessons.history(added.id).map((h: any) => h.kind), ['created', 'edit', 'retire']);
});

test('the audit retires product decisions and one-offs that were learned as lessons, never the owner\'s', () => {
  const lesson = (id: string, rule: string, extra: Record<string, unknown> = {}) => ({id, rule, why: '', how: '', scope: 'global', evidence: [{session: 's', engine: 'pi', title: 't', quote: 'q ' + id, at: 1}], status: 'new', created: 0, updated: 0, ...extra});
  const s = {processed: [] as string[], lessons: [
    lesson('w', 'Read tickets with the servis CLI'),
    lesson('b', 'Show a spinner while threads load'),
    lesson('o', 'Clone the Acme demo tenant with metadata only'),
    lesson('m', 'Keep the installer to one command', {owner: true}),
    lesson('d', 'Already judged', {audited: BAR_VERSION}),
  ] as any[]};
  const list = unaudited(s as any);
  assert.deepEqual(list.map((l: any) => l.id), ['w', 'b', 'o'], 'owner lessons and judged ones are left out');
  assert.match(auditPrompt(list), /\[A2\] Show a spinner while threads load \| scope: global \| from: "q b"/);
  const retired = applyAudit(s as any, list, {lessons: [
    {ref: 'A1', kind: 'how-to-work', reason: 'Tool choice'},
    {ref: 'A2', kind: 'what-to-build', reason: 'Loading state of the app'},
    {ref: 'A3', kind: 'one-off', reason: 'One clone'},
  ]}, 5, false);
  assert.deepEqual(retired.map(r => r.lesson.id), ['b', 'o']);
  assert.equal(retired[0].reason, 'A product decision, not a lesson: Loading state of the app');
  assert.deepEqual(s.lessons.map((l: any) => [l.id, l.status, l.audited]), [['w', 'new', BAR_VERSION], ['b', 'retired', BAR_VERSION], ['o', 'retired', BAR_VERSION], ['m', 'new', undefined], ['d', 'new', BAR_VERSION]]);
});

test('later guidance wins: older messages never change or retire a lesson said more recently', () => {
  const day = 86_400;
  const at = (n: number) => 1_796_000_000 + n * day;
  const s = {processed: [] as string[], lessons: [
    {id: 'p', rule: 'PRs target staging_ai', why: '', how: '', scope: 'global', status: 'kept', created: 0, updated: 0,
      evidence: [{session: 's1', engine: 'pi', title: 't', quote: 'PRs go to staging_ai now', at: at(10)}]},
  ] as any[]};
  const msg = (n: number, text: string, when: number) => ({id: n, session: 's' + n, engine: 'claude', title: 't', cwd: '/w', at: when, text, before: 'Opened the PR.'});
  // An older message saying the opposite: the lesson stays, and nothing is logged as changed.
  applyLessons(s as any, {lessons: [{ref: 'L1', kind: 'how-to-work', later: 'Any PR', rule: 'PRs target staging', why: '', how: '', scope: 'global', evidence: ['c1']}], retire: [{ref: 'L1', reason: 'old', evidence: ['c1']}], attention: []}, [msg(1, 'PRs go to staging', at(3))]);
  assert.equal(s.lessons[0].rule, 'PRs target staging_ai');
  assert.equal(s.lessons[0].status, 'kept');
  // An older message restating it adds evidence, kept in time order.
  applyLessons(s as any, {lessons: [{ref: 'L1', kind: 'how-to-work', later: 'Any PR', rule: 'PRs target staging_ai', why: '', how: '', scope: 'global', evidence: ['c1']}], retire: [], attention: []}, [msg(2, 'staging_ai for PRs', at(5))]);
  assert.deepEqual(s.lessons[0].evidence.map((e: any) => e.at), [at(5), at(10)]);
  // A newer message changes it.
  applyLessons(s as any, {lessons: [{ref: 'L1', kind: 'how-to-work', later: 'Any PR', rule: 'PRs target release-next', why: '', how: '', scope: 'global', evidence: ['c1']}], retire: [], attention: []}, [msg(3, 'PRs go to release-next from now on', at(12))]);
  assert.equal(s.lessons[0].rule, 'PRs target release-next');
  assert.equal(s.lessons[0].status, 'new', 'a changed lesson goes back for review');
  assert.match(buildPrompt(s.lessons as any, [msg(4, 'x', at(13))]), /last said \d{4}-\d\d-\d\d \d\d:\d\d[\s\S]*New owner messages, oldest first:\n\n\[c1\] \d{4}-\d\d-\d\d \d\d:\d\d · claude/);
});

test('a new install asks before learning; an answer sticks; installs that learned before keep learning', async () => {
  assert.equal(learningState({}), 'ask');
  assert.equal(learningState({lastRun: 1}), 'on', 'learned before the question existed');
  assert.equal(learningState({learning: 'off', lastRun: 1}), 'off');
  const read: number[] = [];
  lessons.source = async since => {
    read.push(since);
    return [];
  };
  const days = (since: number) => Math.round((Date.now() / 1000 - since) / 86_400);
  assert.equal(lessons.setLearning(false).learning, 'off');
  assert.equal(read.length, 0, 'no means no run');
  lessons.setLearning(true);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(lessons.list().learning, 'on');
  assert.deepEqual(read.map(days), [30], 'the first run reads 30 days back');
  lessons.source = undefined;
});

test('lessons are scoped to the projects their sessions worked in, by P-ref; a service used from anywhere stays global', () => {
  const server = {key: 'bitbucket.org/acme/fa-server', name: 'fa-server'};
  const web = {key: 'bitbucket.org/acme/fa-web', name: 'fa-web'};
  const fromHome = {...candidate(1, 'two PRs please, one to staging and one to main'), cwd: '/home/dana', projects: [server, web]};
  const anywhere = {...candidate(2, 'read tickets with the API, not the browser'), cwd: '/home/dana'};
  const batch = [fromHome, anywhere];
  const prompt = buildPrompt([], batch);
  assert.match(prompt, /^Projects:\n\[P1\] fa-server \(bitbucket\.org\/acme\/fa-server\)\n\[P2\] fa-web/);
  assert.match(prompt, /\[c1\] .* · \/home\/dana · works in P1, P2\n/);
  assert.match(prompt, /\[c2\] .* · \/home\/dana · no project\n/);
  const s = store();
  applyLessons(s as any, {
    lessons: [
      {ref: 'new', kind: 'how-to-work', later: 'Any fix', rule: 'Open one PR to staging and one to main.', why: '', how: '', scope: 'P1, P2', evidence: ['c1']},
      {ref: 'new', kind: 'how-to-work', later: 'Any ticket', rule: 'Read tickets with the API.', why: '', how: '', scope: 'global', evidence: ['c2']},
      {ref: 'new', kind: 'how-to-work', later: 'Any', rule: 'A made-up project ref falls back to global.', why: '', how: '', scope: 'P9', evidence: ['c2']},
    ],
    retire: [],
  }, batch);
  assert.deepEqual(s.lessons.map((l: any) => l.scope), ['projects:bitbucket.org/acme/fa-server,bitbucket.org/acme/fa-web', 'global', 'global']);
  assert.deepEqual(s.lessons[0].evidence[0].projects, [server.key, web.key], 'evidence remembers where it was said');
  assert.equal(s.lessons[0].scoped, SCOPE_VERSION);
  // The learner sees the scope by P-ref next time.
  assert.match(buildPrompt(s.lessons, []), /Open one PR to staging and one to main\. \| scope: P1, P2/);
});

test('lessons learned before projects are scoped again from where their sessions worked; the owner\'s are left alone', () => {
  const server = {key: 'bitbucket.org/acme/fa-server', name: 'fa-server'};
  const old = (id: string, rule: string, extra = {}) => ({id, rule, why: '', how: '', scope: 'global', status: 'new', created: 1, updated: 1, evidence: [{session: 's-' + id, engine: 'pi', title: '', quote: rule, at: 1}], ...extra});
  const s = {...store(), lessons: [old('a', 'Commit as dana@acme.com'), old('b', 'Summaries in plain language'), old('c', 'Mine', {owner: true})]};
  const list = unscoped(s as any);
  assert.deepEqual(list.map((l: any) => l.id), ['a', 'b']);
  const table = [server];
  const prompt = rescopePrompt(list, new Map([['s-a', [server]]]), table);
  assert.match(prompt, /\[A1\] Commit as dana@acme\.com \| scope now: global \| from: "Commit as dana@acme\.com" \(works in P1\)/);
  assert.match(prompt, /\[A2\] .*\(no project\)/);
  const changed = applyRescope(s as any, list, {lessons: [{ref: 'A1', scope: 'P1', reason: 'repo work'}, {ref: 'A2', scope: 'global', reason: 'anywhere'}]}, table, 5, false);
  assert.deepEqual(changed.map(c => c.lesson.id), ['a']);
  assert.deepEqual(s.lessons.map((l: any) => [l.scope, l.scoped]), [['projects:bitbucket.org/acme/fa-server', SCOPE_VERSION], ['global', SCOPE_VERSION], ['global', undefined]]);
  assert.equal(unscoped(s as any).length, 0);
});

test('unknown scope is held for review instead of silently becoming an active global lesson',()=>{
  const s=store();
  const row={ref:'new',kind:'how-to-work',later:'Test another change',rule:'Check local test fixtures.',scope:'P99',evidence:['c1']};
  applyLessons(s,{lessons:[row]},[candidate(1,'Check local test fixtures.')]);
  assert.equal(s.lessons[0].reviewScope,true);
  assert.match(s.lessons[0].attention.reason,/project/);
});

test('an initial import resumes after a quota failure and processes every correction, including a retry beyond 20,000 hashes', async () => {
  const previous = lessons.infer;
  const source=lessons.source;
  const start=1796000000-365*86400;
  const rows=Array.from({length:20005},(_,n)=>candidate(n,n<6004?'Check each test on branch '+n:'yes',''));
  const options={since:start,model:'fixture/model',active:()=>true};
  const calls:number[]=[];
  lessons.source=async since=>{assert.equal(since,start);return rows;};
  lessons.infer=async ({prompt,model})=>{
    assert.equal(model,'fixture/model');
    const first=Number(prompt.match(/test on branch (\d+)/)?.[1]);
    calls.push(first);
    if(calls.length===2)throw Error('Provider quota reached');
    return {lessons:[{ref:'new',kind:'how-to-work',later:'shipping',rule:'Always test the branch.',scope:'global',evidence:['c1']}]};
  };
  try{
    assert.equal((await lessons.run(0,options)).ok,false);
    assert.equal((await lessons.run(0,options)).ok,true);
    assert.deepEqual(calls.slice(0,3),[0,150,150]);
    assert.equal(calls.at(-1),6000);
    assert.equal(lessons.list().lessons.filter(l=>l.rule==='Always test the branch.').length,1);
    const total=calls.length;
    await lessons.run(0,options);
    assert.equal(calls.length,total);
  }finally{
    lessons.source=source;
    lessons.infer=previous;
  }
});

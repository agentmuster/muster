import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'muster-coach-'));
process.env.MUSTER_DATA_DIR = path.join(dir, 'data');
process.env.PI_BIN = path.resolve(import.meta.dirname, 'fake-coach-pi.mjs');
const work = path.join(dir, 'work');
const home = path.join(dir, 'home');
const project = path.join(work, 'fa-web');
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(file), {recursive: true});
  writeFileSync(file, text);
};
const skill = (folder: string, name: string, description: string) => put(path.join(folder, name, 'SKILL.md'), `---\nname: ${name}\ndescription: >\n  ${description}\n---\n# ${name}`);
const repo = (root: string, remote?: string, used = Date.now() / 1000) => {
  put(path.join(root, '.git', 'config'), remote ? `[remote "origin"]\n\turl = ${remote}\n` : '');
  put(path.join(root, '.git', 'index'), '');
  utimesSync(path.join(root, '.git', 'index'), used, used);
};
// A skill library, and an old clone of it with a skill the library has since dropped.
repo(path.join(work, 'sai-skills'), 'git@bitbucket.org:acme/sai-skills.git');
skill(path.join(work, 'sai-skills', 'skills'), 'servis-tickets', 'CLI to read and update Servis.ai tickets on FreeAgent.');
repo(path.join(work, 'research', 'sai-skills-old'), 'https://bitbucket.org/acme/sai-skills', Date.now() / 1000 - 86_400 * 90);
skill(path.join(work, 'research', 'sai-skills-old', 'skills'), 'servis-tickets', 'Old copy.');
skill(path.join(work, 'research', 'sai-skills-old', 'skills'), 'dropped-skill', 'Removed from the library since.');
// A project with its own skills, and a worktree of it with one in progress.
repo(project, 'git@bitbucket.org:acme/fa-web.git');
put(path.join(project, 'package.json'), JSON.stringify({name: 'fa-web', description: 'The FreeAgent web app'}));
put(path.join(project, 'AGENTS.md'), 'PRs always target staging_ai.');
skill(path.join(project, '.pi', 'skills'), 'playwright-cli', 'Drive the FreeAgent web app in a signed-in browser for UI checks.');
put(path.join(work, 'fa-web-wt', '.git'), `gitdir: ${path.join(project, '.git', 'worktrees', 'wt')}\n`);
skill(path.join(work, 'fa-web-wt', '.pi', 'skills'), 'playwright-cli', 'Worktree copy.');
skill(path.join(work, 'fa-web-wt', '.pi', 'skills'), 'wip-skill', 'Being written in a worktree.');
// Muster itself: no skills of its own; a folder that is not a repository, with skills.
repo(path.join(work, 'muster'), 'https://github.com/agentmuster/muster.git');
put(path.join(work, 'muster', 'README.md'), '# Muster\n\nYour agents\' history and your work queue, in one place.');
put(path.join(work, 'muster', 'AGENTS.md'), 'Write prose in the no-ai-slop style.');
skill(path.join(work, 'reviewer', '.pi', 'skills'), 'account-review', 'Review an account.');
// Two skills sharing a name in different folders of the library, and a group one level deeper.
skill(path.join(work, 'sai-skills', 'cica', 'skills'), 'integration-testing', 'Integration tests for Cica.');
skill(path.join(work, 'sai-skills', 'sia', 'skills'), 'integration-testing', 'Integration tests for Sia.');
skill(path.join(work, 'sai-skills', 'hermes', 'skills', 'servis'), 'pi-dev', 'Pi development for Hermes.');
skill(path.join(home, '.pi', 'agent', 'skills'), 'perplexity-search', 'Web search with sources.');
// Skills synced from the Claude app sit a level deeper in a global folder; no agent here loads them.
skill(path.join(home, '.claude', 'skills', 'synced', 'abc'), 'computer-use', 'Claude app only.');

const lesson = (id: string, rule: string, extra: Record<string, unknown> = {}) => ({
  id, rule, why: '', how: '', scope: 'global', evidence: [], status: 'kept', created: 1, updated: 1, ...extra,
});
put(path.join(dir, 'data', 'lessons', 'lessons.json'), JSON.stringify({processed: [], lessons: [
  lesson('a', 'Read Servis tickets with the servis CLI, not the browser', {how: 'servis ticket show <n>'}),
  lesson('b', 'Other project only', {scope: '/elsewhere'}),
  lesson('c', 'PRs target staging first', {owner: true}),
  lesson('d', 'Muster screenshots use made-up data', {scope: path.join(work, 'muster')}),
]}));

const {lessons, buildPrompt, applyLessons} = await import('../server/lessons.js');
// Writes active.json from the store above, as the app does after any change.
lessons.update('c', {action: 'keep'});
const {coach, coachModel, coachPrompt, namedRefs, sameNote, systemPrompt} = await import('../server/coach.js');
const {ledger} = await import('../server/coach-ledger.js');
const {skillCatalog, workingProjects} = await import('../server/skills-catalog.js');
const {coachText, flagged, reviewDue} = await import('../server/pi-lessons-extension.js');
coach.roots = [work];
coach.home = home;
const catalog = () => skillCatalog([work, home], home);
const told: string[] = [];
coach.tell = (_thread, text) => told.push(text);
after(() => {
  coach.reset();
  rmSync(dir, {recursive: true, force: true});
});

test('the skill list: each project once, from the checkout in use and its worktrees; global skills apart', () => {
  const listed = catalog().map(s => `${s.project}/${s.name}`);
  assert.deepEqual(listed, ['global/perplexity-search', 'fa-web/playwright-cli', 'fa-web/wip-skill', 'reviewer/account-review', 'sai-skills/integration-testing', 'sai-skills/integration-testing', 'sai-skills/pi-dev', 'sai-skills/servis-tickets']);
  assert.deepEqual(catalog().filter(s => s.name === 'integration-testing').map(s => s.description).sort(), ['Integration tests for Cica.', 'Integration tests for Sia.']);
  const tickets = catalog().find(s => s.name === 'servis-tickets')!;
  assert.equal(tickets.path, path.join(work, 'sai-skills', 'skills', 'servis-tickets', 'SKILL.md'), 'not the old clone');
  assert.equal(catalog().find(s => s.name === 'playwright-cli')!.path, path.join(project, '.pi', 'skills', 'playwright-cli', 'SKILL.md'), 'the main checkout over the worktree');
  const system = systemPrompt(catalog());
  assert.match(system, /## Global skills: available in every project\n\[S1\] perplexity-search: Web search with sources\./);
  assert.match(system, /## Skills of the project fa-web \(.*\/fa-web\): The FreeAgent web app\n\[S2\] playwright-cli: Drive the FreeAgent web app/);
  assert.match(system, /Judge fit by meaning, never by shared words/);
});

test('the projects an agent works in come from its folder and the files its steps touch', () => {
  const projects = workingProjects(work, [`{"path":"${work}/muster/web/lessons.tsx"}`, `{"command":"cd ${work}/muster && npm test"}`, '{"command":"ls /nowhere/at/all"}'], home);
  assert.deepEqual(projects.map(p => p.name), ['muster']);
  assert.equal(projects[0].about, "Your agents' history and your work queue, in one place.");
  assert.deepEqual(workingProjects(path.join(work, 'fa-web-wt'), [], home).map(p => p.name), ['fa-web'], 'a worktree is its project');
});

const digest = (task: string, actions: any[] = [{tool: 'bash', args: '{"command":"ls"}', ok: true, result: 'src'}]) => ({task, actions, text: 'Looking at it.'});

test('the coach sees where the agent works, that project\'s lessons and rules, and its earlier notes', () => {
  const notes = [
    {id: 'n0', thread: 't', cwd: project, at: 1, kind: 'review' as const, note: 'Earlier note', lessons: [], skills: [], outcome: 'followed' as const},
    {id: 'n1', thread: 't', cwd: project, at: 2, kind: 'before-call' as const, tool: 'browseros', note: 'Use the CLI', lessons: ['a'], skills: [], outcome: 'pending' as const},
  ];
  const actions = [{tool: 'browseros', args: '{"action":"open"}', ok: false, coach: 'n1'}, {tool: 'bash', args: 'servis ticket show 1', ok: true}];
  const prompt = coachPrompt({mode: 'watch', cwd: project, digest: digest('What does ticket SAI-1482 say?', actions), notes, skills: catalog(), home});
  assert.match(prompt, /Projects it is working in, most active first:\n- fa-web \(.*\/fa-web\): The FreeAgent web app Its own skills: S2, S3\./);
  assert.match(prompt, /\[L1\] Read Servis tickets with the servis CLI, not the browser \| how: servis ticket show <n>/);
  assert(!prompt.includes('Other project only') && !prompt.includes('made-up data'), 'lessons for other folders are left out');
  assert.match(prompt, /\[R1\] .*fa-web\/AGENTS\.md\nPRs always target staging_ai\./);
  assert.match(prompt, /- \(note, followed\) Earlier note\n- \[N1\] \(stopped browseros, not judged yet\) Use the CLI/);
  assert.match(prompt, /- browseros \{"action":"open"\} \(stopped by coach note \[N1\]\)\n- bash servis ticket show 1/);
  // Started in the workspace folder, working in Muster: Muster's lessons and rules apply.
  const muster = coachPrompt({mode: 'watch', cwd: work, digest: digest('Fix the panel', [{tool: 'edit', args: `{"path":"${work}/muster/web/lessons.tsx"}`}]), notes: [], skills: catalog(), home});
  assert.match(muster, /- muster \(.*\/muster\): Your agents' history and your work queue, in one place\. It has no skills of its own\./);
  assert.match(muster, /Muster screenshots use made-up data \| for muster\n/);
  assert.match(muster, /muster\/AGENTS\.md\nWrite prose in the no-ai-slop style\./);
  const gate = coachPrompt({mode: 'gate', cwd: project, digest: digest('x'), call: {tool: 'browseros', args: '{"action":"open"}'}, notes: [], skills: catalog(), home});
  assert.match(gate, /The call it is about to make\nbrowseros/);
  assert(!gate.includes('Rules files'), 'a look before a call stays short');
  const settle = coachPrompt({mode: 'settle', cwd: project, digest: digest('x'), notes, skills: catalog(), home});
  assert(!settle.includes('Lessons from the owner') && settle.includes('The run has ended'));
});

test('the coach looks before calls that are slow to undo or leave the computer, whatever the lessons say', () => {
  assert(flagged('browseros', {action: 'open', url: 'https://x'}));
  assert(!flagged('browseros', {action: 'click', selector: 'a'}), 'clicks are not slowed down');
  // Pages opened through BrowserOS neo's MCP tools get the same look, whichever way the agent calls them.
  assert(flagged('mcp', {server: 'browseros-neo', tool: 'navigate', args: {page: 1, url: 'https://x'}}));
  assert(flagged('mcp', {tool: 'browseros_neo_navigate', args: '{"url":"https://x"}'}));
  assert(flagged('mcp__browseros_neo', {tool: 'navigate', args: {url: 'https://x'}}));
  assert(flagged('mcp__browseros_neo', {tool: 'browseros-neo_navigate', args: {page: 2, url: 'https://x'}}), 'the name Pi actually sends');
  assert(flagged('browseros_neo_navigate', {url: 'https://x'}));
  assert(!flagged('mcp', {server: 'browseros-neo', tool: 'navigate', args: {action: 'back'}}), 'going back opens nothing new');
  assert(!flagged('mcp', {server: 'browseros-neo', tool: 'act', args: {ref: 'e1'}}));
  assert(!flagged('mcp', {server: 'acme', tool: 'navigate', args: {url: 'https://x'}}));
  assert(flagged('bash', {command: 'git push origin main'}));
  assert(!flagged('bash', {command: 'curl https://freeagent.network/api'}), 'no lesson text decides when to look');
  assert(!flagged('bash', {command: 'npm test'}));
  assert(flagged('bash', {command: 'npm run deploy'}));
  assert(flagged('bash', {command: './deploy.sh staging'}));
  assert(flagged('bash', {command: 'git commit -qm "Fix deploy" && git push -q origin main'}), 'the push still counts');
});

test('words inside a heredoc, a commit message or echoed text are not commands (the false "deploying" block)', () => {
  // The command the old coach stopped: a script editing the guide, whose text says "pushing, deploying or deleting".
  const docsEdit = [
    "cd ~/meta-agent && python3 - <<'EOF'",
    "p='docs/guide.md'; s=open(p).read()",
    's=s.replace("Before opening a page, pushing, deploying, deleting", "Before opening a page, pushing, deploying or deleting")',
    "open(p,'w').write(s)",
    'EOF',
    'npx tsc --noEmit && npm run build',
  ].join('\n');
  assert(!flagged('bash', {command: docsEdit}));
  assert(!flagged('bash', {command: 'git commit -m "Explain deploy steps and rm -rf caveats"'}));
  assert(!flagged('bash', {command: "echo 'run terraform apply later'"}));
  assert(!flagged('bash', {command: 'grep -rn deploying docs/'}), 'deploying is not deploy');
  assert(flagged('bash', {command: ['cat <<EOF > notes.txt', 'hello', 'EOF', 'git push origin main'].join('\n')}), 'a push after a heredoc still counts');
});

test('reviews come after a few steps and some time, or after a minute of any activity; never while idle', () => {
  assert(!reviewDue(5, 10_000), 'busy, but too soon');
  assert(reviewDue(3, 20_000), 'three steps and twenty seconds');
  assert(!reviewDue(1, 40_000), 'one slow step: wait for the minute');
  assert(reviewDue(1, 60_000));
  assert(!reviewDue(0, 600_000), 'nothing new, nothing to review');
});

test('the model: gpt-6.3-astra when Pi has it, else gpt-6.2-astra, else gpt-5.6-terra', async () => {
  const terra = {id: 'openai-codex/gpt-5.6-terra', model: 'gpt-5.6-terra'};
  const astra62 = {id: 'openai-codex/gpt-6.2-astra', model: 'gpt-6.2-astra'};
  const astra63 = {id: 'openai-codex/gpt-6.3-astra', model: 'gpt-6.3-astra'};
  assert.equal(await coachModel([terra, astra62, astra63]), 'openai-codex/gpt-6.3-astra');
  assert.equal(await coachModel([terra, astra62]), 'openai-codex/gpt-6.2-astra');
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
  assert.equal(await coach.learn(thread, 'also we can give special ui treatment for coach suggestions so is not confusing', ''), undefined, 'a feature request is not a lesson');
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
  assert.match(prompt, /Read Servis tickets with the servis CLI, not the browser \| how: servis ticket show <n> \| scope: global(?: \| last said [\d: -]+)? \| coached 3: followed 1, ignored 1, overridden 1/);
  assert.match(prompt, /\[o1\] about L\d · overridden · .* · stopped browseros: Read the ticket with servis_read_ticket/);
  assert.match(prompt, /New owner messages, oldest first:\n\n\(none\)/);
  const ref = (id: string) => `L${store.lessons.filter((l: any) => l.status !== 'retired').findIndex((l: any) => l.id === id) + 1}`;
  const changed = applyLessons(store as any, {
    lessons: [
      {ref: ref('a'), kind: 'how-to-work', later: 'Any ticket', rule: 'Read Servis ticket pages with the servis CLI', why: '', how: 'servis ticket show <n>', scope: 'global', evidence: ['o1']},
      {ref: 'new', kind: 'how-to-work', later: 'x', rule: 'Lessons need the owner\'s words', why: '', how: '', scope: 'global', evidence: ['o2']},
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

test('a note is a short suggestion with a reason the agent can weigh, in names it can look up', async () => {
  const given = await coach.watch('t7', project, digest('Read ticket SAI-9 in servis'));
  assert.equal(given?.note, 'Use the servis-tickets skill for tickets.');
  assert.match(given!.why!, /^.*sai-skills\/skills\/servis-tickets\/SKILL\.md shows a ticket without the browser\.$/, 'S-refs become paths');
  const context = {lessons: [{id: 'a', rule: 'Read Servis tickets with the servis CLI', scope: 'global', status: 'kept'}], skills: catalog(), rules: [{path: '/w/AGENTS.md'}]};
  assert.equal(namedRefs('Per L1 and R1, see [N2].', context), 'Per the owner\'s lesson "Read Servis tickets with the servis CLI" and /w/AGENTS.md, see an earlier note.');
  assert.equal(namedRefs('Use L9 here', context), 'Use L9 here', 'an unknown ref is left alone');
  assert.equal(
    coachText('Use the servis CLI.', 'No sign-in needed.', "Your call: skip it if it doesn't help your goal."),
    "Coach: Use the servis CLI. Why: No sign-in needed. Your call: skip it if it doesn't help your goal.",
  );
});

test('a topic comes up once per session: other words, the same skill or the same label are repeats', async () => {
  await coach.watch('t8', project, digest('Read ticket SAI-10 in servis'));
  assert.equal(ledger.forThread('t8').length, 1);
  assert.equal(await coach.watch('t8', project, digest('REWORD the ticket lookup')), undefined, 'same skill and topic, new words');
  assert.equal(ledger.forThread('t8').length, 1);
  assert.equal((await coach.watch('t8b', project, digest('REWORD the ticket lookup')))?.note, 'Try bin/servis ticket show, which prints the ticket and its notes.', 'another session may hear it');
});

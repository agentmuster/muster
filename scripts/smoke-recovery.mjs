// Isolated Pi RPC against local streamed completions, including real manual and threshold compactions.
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..');
const release = process.env.MUSTER_TEST_RELEASE;
const runtime = release || path.join(root, '.data/release-runtime');
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'muster-pi-')));
const repo = path.join(home, 'example'),
  data = path.join(home, 'data'),
  agent = path.join(home, '.pi/agent');
for (const folder of [repo, data, agent]) fs.mkdirSync(folder, {recursive: true});
const save = (dir, file, obj) => fs.writeFileSync(path.join(dir, file), JSON.stringify(obj));
const listen = async (s) => {
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  return s.address().port;
};
const probe = createServer(),
  port = await listen(probe);
probe.close();
const base = 'http://127.0.0.1:' + port;
let trigger = false,
  asked = 0,
  exerciseRule = false,
  commands = 0;
const local = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const request = JSON.parse(raw);
  const big = trigger;
  trigger = false;
  const content = 'Reviewed the release notes. ' + 'The Mac build needs verification. '.repeat(10);
  asked++;
  res.writeHead(200, {'Content-Type': 'text/event-stream'});
  const send = (delta, finish_reason = null, usage) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'local' + asked,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: request.model,
          choices: [{index: 0, delta, finish_reason}],
          usage,
        }) +
        '\n\n',
    );
  const command = exerciseRule ? ['npm test', 'npm run lint'][commands++] : undefined;
  if (command)
    send({
      role: 'assistant',
      tool_calls: [{index: 0, id: 'trial_' + asked, type: 'function', function: {name: 'bash', arguments: JSON.stringify({command})}}],
    });
  else send({role: 'assistant', content});
  send({}, command ? 'tool_calls' : 'stop', {prompt_tokens: big ? 7400 : 450, completion_tokens: 100, total_tokens: big ? 7500 : 550});
  res.end('data: [DONE]\n\n');
});
const endpoint = await listen(local);
save(agent, 'models.json', {
  providers: {
    fixture: {
      apiKey: 'local',
      api: 'openai-completions',
      baseUrl: 'http://127.0.0.1:' + endpoint + '/v1',
      models: [{id: 'continuity', contextWindow: 8192, maxTokens: 1024}],
    },
  },
});
save(agent, 'settings.json', {
  defaultProvider: 'fixture',
  defaultModel: 'continuity',
  compaction: {enabled: true, reserveTokens: 1600, keepRecentTokens: 96},
});
save(data, 'setup.json', {version: 1, revision: 1, step: 'ready', history: {sources: ['pi'], projects: [repo]}, scope: 'legacy'});
const env = {
  NODE_DISABLE_COMPILE_CACHE: '1',
  HOME: home,
  CFFIXED_USER_HOME: home,
  TMPDIR: home,
  PATH: path.join(runtime, 'node/bin') + ':' + process.env.PATH,
  PORT: String(port),
  MUSTER_ALLOWED_HOSTS: '127.0.0.1:' + port,
  MUSTER_DATA_DIR: data,
  MUSTER_INBOX_DISABLED: '1',
  MUSTER_WORKSPACE_ROOTS: home,
  PI_SKIP_VERSION_CHECK: '1',
  PI_OFFLINE: '1',
  PI_BIN: path.join(runtime, 'tools/node_modules/.bin/pi'),
  PI_CODING_AGENT_DIR: agent,
  MUSTER_EXISTING_PI: '1',
  PYTHON: path.join(runtime, 'python/bin/python3'),
  MUSTER_MODULE_REGISTRIES: 'file:///nonexistent',
};
const server = spawn(
  path.join(runtime, 'node/bin/node'),
  [
    '--import',
    release ? path.join(release, 'service/node_modules/tsx/dist/loader.mjs') : import.meta.resolve('tsx'),
    path.join(release ? path.join(release, 'service') : root, 'server/index.ts'),
  ],
  {env, cwd: home, stdio: ['ignore', 'ignore', 'inherit']},
);
try {
  for (let i = 0; i < 160; i++) {
    if (
      await fetch(base + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await sleep(100);
  }
  const headers = {origin: base, 'content-type': 'application/json'};
  async function api(url, body) {
    const r = await fetch(base + '/api/' + url, {
      method: body ? 'POST' : 'GET',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) throw Error(r.status + ' ' + (await r.text()).slice(0, 500));
    if (r.headers.has('set-cookie')) headers.cookie = r.headers.get('set-cookie').split(';')[0];
    return r.json();
  }
  await api('login', {password: fs.readFileSync(path.join(data, 'initial-password.txt'), 'utf8').trim()});
  const thread = await api('threads', {cwd: repo, sources: [], automatic: false});
  const route = 'threads/' + thread.id;
  async function run(prompt) {
    const launch = await api(route + (prompt ? '/run' : '/context'), prompt ? {prompt} : {});
    for (let i = 0; i < 300; i++) {
      await sleep(120);
      const t = await api(route);
      if (t.run?.status === 'failed') throw Error(t.run.error);
      if (t.run?.status === 'completed') return t;
    }
    throw Error('Pi did not settle ' + JSON.stringify((await api(route)).run));
  }
  await run('Leave retries unchanged. Check the Mac release.');
  await run('Review release notes.');
  await run('Summarize the remaining work.');
  await run();
  const manual = await api(route + '/continuity', {op: 'recovery'});
  console.log(
    'First checkpoint',
    manual.reason,
    manual.items.map((x) => x.text),
  );
  assert.equal(manual.reason, 'Manual compaction');
  assert.match(manual.summary, /release notes/);
  assert(manual.items.some((i) => i.text === 'Leave retries unchanged.'));
  await run('Always preserve uncommitted work.');
  trigger = true;
  await run('Inspect the Mac build again.');
  const auto = await api(route + '/continuity', {op: 'recovery'});
  console.log(
    'Second checkpoint',
    auto.reason,
    auto.items.map((x) => x.text),
  );
  assert.equal(auto.reason, 'Automatic compaction');
  assert.notEqual(auto.run, manual.run);
  assert(auto.items.some((i) => i.text === 'Always preserve uncommitted work.'));
  console.log('Passed real Pi compactions, local responses', asked);
  // Here both commands are authored by the test. The first writes a marker if it is ever run.
  save(repo, 'package.json', {
    name: 'isolated-practice-test',
    private: true,
    scripts: {test: 'touch unexpected-run', lint: 'touch lint-ran'},
  });
  const sessions = path.join(agent, 'sessions');
  fs.mkdirSync(sessions, {recursive: true});
  for (let i = 0; i < 3; i++) {
    const rows = [{type: 'session', id: 'example-' + i, cwd: repo, version: 3}];
    for (const [n, command] of ['npm test', 'npm run lint'].entries()) {
      const timestamp = Date.now() - (i + 2) * 86400000 + 5000 * n;
      rows.push(
        {
          type: 'message',
          id: 'm' + n,
          message: {role: 'assistant', timestamp, content: [{type: 'toolCall', id: 'c' + n, name: 'bash', arguments: {command}}]},
        },
        {
          type: 'message',
          id: 'r' + n,
          message: {
            role: 'toolResult',
            timestamp: timestamp + 100,
            toolCallId: 'c' + n,
            isError: n === 0,
            content: [{type: 'text', text: n ? 'passed' : 'failed'}],
          },
        },
      );
    }
    fs.writeFileSync(path.join(sessions, 'example-' + i + '.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  }
  const task = await api('threads', {cwd: repo, sources: [], automatic: false});
  const review = 'threads/' + task.id + '/continuity';
  const report = await api(review, {op: 'practice'});
  const candidate = report.options.find((x) => x.passed && x.rule.to === 'npm run lint');
  assert(candidate);
  const version = candidate.rule.version;
  await api(review, {op: 'practice', mode: 'approve', version});
  exerciseRule = true;
  await api('threads/' + task.id + '/run', {prompt: 'Check the local fixture.'});
  for (let i = 0; i < 260; i++) {
    await sleep(140);
    const t = await api('threads/' + task.id);
    if (t.run?.status === 'failed') throw Error(t.run.error);
    if (t.run?.status === 'completed') {
      console.log(
        'Pi exercise',
        t.messages.filter((m) => m.role === 'tool').map((m) => m.content.slice(0, 160)),
      );
      break;
    }
  }
  const result = await api(review, {op: 'practice'});
  assert.equal(fs.existsSync(path.join(repo, 'unexpected-run')), false);
  assert(fs.existsSync(path.join(repo, 'lint-ran')));
  assert.deepEqual(
    result.events.map((e) => e.event),
    ['suggested', 'succeeded'],
  );
  await api(review, {op: 'practice', mode: 'undo', version});
  assert(!(await api(review, {op: 'practice'})).active);
  console.log('Passed approved rule in installed Pi and rollback.');
} finally {
  local.close();
  server.kill('SIGTERM');
  if (server.exitCode === null) await Promise.race([once(server, 'exit'), sleep(3000)]);
  fs.rmSync(home, {recursive: true, force: true, maxRetries: 8, retryDelay: 180});
}

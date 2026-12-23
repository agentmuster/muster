// Seed a disposable source installation with the preserved first iteration, not a hand-written store.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync, readFileSync, writeFileSync, symlinkSync, existsSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const baseline = '5aae1616120827ee0d88facf7cd85586279af18a';

export async function migrateSource({home, where, life, options, client}) {
  const repo = path.resolve(import.meta.dirname, '..');
  const dir = path.join(home, '.muster');
  const python = process.env.MUSTER_TEST_PYTHON || path.join(repo, '.data/test-venv/bin/python');
  assert.ok(existsSync(python), 'Install the indexer test environment first.');
  mkdirSync(dir);
  const archive = execFileSync(
    'git',
    ['archive', baseline, 'server', 'shared', 'engine', 'packages', 'pi-session-memory', 'package.json', 'tsconfig.json'],
    {cwd: repo, maxBuffer: 20_000_000},
  );
  execFileSync('/usr/bin/tar', ['-xf', '-', '-C', dir], {input: archive});
  symlinkSync(path.join(repo, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const previous = JSON.stringify({cwd: dir, dataDir: where.dataDir});
  const env = {
    HOME: home,
    CFFIXED_USER_HOME: home,
    TMPDIR: home,
    PATH: process.env.PATH,
    PORT: new URL(where.url).port,
    MUSTER_DATA_DIR: where.dataDir,
    MUSTER_WORKSPACE_ROOTS: home,
    MUSTER_INBOX_DISABLED: '1',
    PYTHON: python,
    PI_BIN: path.join(home, 'no-fixture-provider'),
  };
  const file = path.join(dir, '.env');
  writeFileSync(file, 'MUSTER_WORKSPACE_ROOTS=' + home + '\nMUSTER_INBOX_DISABLED=1\n# ' + previous + '\n');
  const original = readFileSync(file);
  const folder = path.join(home, '.pi/agent/sessions');
  mkdirSync(folder, {recursive: true});
  writeFileSync(
    path.join(folder, 'billing.jsonl'),
    [
      {type: 'session', version: 3, id: 'first', cwd: home, timestamp: new Date().toISOString()},
      {type: 'message', id: 'q', message: {role: 'user', content: [{type: 'text', text: 'preserved region mapping'}]}},
    ]
      .map((x) => JSON.stringify(x))
      .join('\n') + '\n',
  );
  const base = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {cwd: dir, env, stdio: ['ignore', 'ignore', 'inherit']});
  let cookie = '',
    thread,
    secrets;
  async function request(route, body) {
    const response = await fetch(where.url + '/api' + route, {
      signal: AbortSignal.timeout(10000),
      method: body ? 'POST' : 'GET',
      headers: {cookie, origin: where.url, 'content-type': 'application/json'},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (route === '/login' && response.ok) cookie = response.headers.get('set-cookie').split(';')[0];
    assert.ok(response.ok, route + ' returned ' + response.status);
    return response.json();
  }
  const identity = () => ['auth.json', 'desktop-key'].map((f) => readFileSync(path.join(where.dataDir, f), 'utf8'));
  try {
    for (let n = 0; n < 150; n++) {
      if (
        await request('/health').then(
          () => true,
          () => false,
        )
      )
        break;
      assert.equal(base.exitCode, null, 'Source service exited before the fixture was ready');
      await delay(100);
    }
    await request('/login', {password: readFileSync(path.join(where.dataDir, 'initial-password.txt'), 'utf8').trim()});
    thread = await request('/threads', {cwd: home, automatic: false});
    await request('/lessons', {rule: 'Keep the saved mapping.'});
    await request('/coach', {enabled: false});
    await request('/lessons/learning', {on: false, days: 30});
    await request('/automations', {
      name: 'Earlier report',
      prompt: 'Check the region mapping',
      trigger: {kind: 'daily', at: '09:00'},
      cwd: home,
      enabled: false,
      autonomy: 'prepare',
    });
    await request('/index', {});
    for (let n = 0; n < 300; n++) {
      const index = (await request('/status')).index;
      if (index.phase === 'ready' && index.sessions === 1) break;
      assert.notEqual(index.phase, 'failed', index.error);
      await delay(150);
    }
    assert.equal((await request('/search?q=mapping')).results.length, 1);
    secrets = identity();
    await assert.rejects(life.apply('install', {...options, migrate: true}), /Port in use/);
    console.log('Original source service populated. Refused to replace an unverified running service.');
  } finally {
    if (base.exitCode === null && base.signalCode === null) {
      const exit = once(base, 'exit');
      base.kill();
      await exit;
    }
  }
  // The stopped source installer leaves its definition and checkout in place.
  mkdirSync(path.dirname(where.plist), {recursive: true});
  let legacy =
    '<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>' +
    where.serviceLabel +
    '</string><key>ProgramArguments</key><array><string>' +
    process.execPath +
    '</string><string>--import</string><string>tsx</string><string>server/index.ts</string></array><key>WorkingDirectory</key><string>' +
    dir +
    '</string></dict></plist>';
  const live = process.argv.includes('--live-legacy');
  if (live) {
    assert.match(where.serviceLabel, /^io\.agentmuster\.fixture\./);
    const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const variables = Object.entries(env)
      .map(([k, v]) => '<key>' + xml(k) + '</key><string>' + xml(v) + '</string>')
      .join('');
    legacy = legacy.replace(
      '</dict></plist>',
      '<key>RunAtLoad</key><true/><key>EnvironmentVariables</key><dict>' + variables + '</dict></dict></plist>',
    );
  }
  writeFileSync(where.plist, legacy);
  if (live) {
    execFileSync('/bin/launchctl', ['bootstrap', 'gui/' + process.getuid(), where.plist]);
    for (let n = 0; n < 160; n++) {
      if ((await life.inspect()).liveLegacy) break;
      await delay(150);
    }
    assert.equal((await life.inspect()).liveLegacy, true);
    await assert.rejects(life.apply('install', {...options, migrate: true}), /Confirm stopping/);
    console.log('Verified ownership of the legacy listener and refused automatic interruption.');
  }
  assert.ok((await life.inspect()).legacy);
  await assert.rejects(life.apply('install', options), live ? /Port in use/ : /explicitly migrate/);
  await life.apply('install', {...options, migrate: true, force: live});
  const backup = life.current().backup;
  assert.equal(readFileSync(path.join(backup, 'original.plist'), 'utf8'), legacy);
  assert.ok(existsSync(path.join(backup, 'data', 'threads', thread.id + '.json')));
  assert.ok(await client.health());
  await client.signIn();
  const setup = (await client.get('/status')).setup;
  assert.ok(setup.migrated && setup.scope === 'legacy' && setup.step === 'ready');
  assert.equal((await client.get('/threads'))[0].id, thread.id);
  assert.equal((await client.get('/automations')).automations[0].enabled, false);
  assert.equal((await client.get('/coach')).enabled, false);
  const lessons = await client.get('/lessons');
  assert.equal(lessons.learning, 'off');
  assert.equal(lessons.lessons[0].rule, 'Keep the saved mapping.');
  const started = performance.now();
  assert.equal((await client.get('/search?q=mapping')).results.length, 1);
  console.log('First search after migration returned the expected session in', Math.round(performance.now() - started), 'ms');
  assert.deepEqual(identity(), secrets);
  await life.apply('uninstall');
  assert.equal(readFileSync(where.plist, 'utf8'), legacy);
  assert.deepEqual(readFileSync(file), original);
  assert.deepEqual(identity(), secrets);
  console.log('Preserved baseline data, credentials, preferences, search, automation, checkout and previous agent definition.');
}

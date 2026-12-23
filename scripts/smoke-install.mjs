// macOS only. The default driver uses a temporary, uniquely labelled user agent and never edits the account's login items.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {execFileSync, spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, mkdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {lifecycle, verifyRelease, diagnostics} from '../desktop/lifecycle.mjs';
import {locate, MusterClient} from '../desktop/muster.mjs';

assert.equal(process.platform, 'darwin');
const home = mkdtempSync(path.join(tmpdir(), 'muster-lifecycle-'));
const name = 'io.agentmuster.fixture.' + randomUUID();
const probe = createServer((socket) => socket.destroy()).listen(0, '127.0.0.1');
await once(probe, 'listening');
const {port} = probe.address();
const config = path.join(home, '.config/muster');
mkdirSync(config, {recursive: true});
writeFileSync(path.join(config, 'desktop.json'), JSON.stringify({serviceLabel: name, port, dataDir: path.join(home, 'workspace data')}));
const where = locate(home);
const release = path.resolve(import.meta.dirname, '../desktop/managed');
const archive = path.join(release, 'service.tgz');
const manifest = JSON.parse(readFileSync(path.join(release, 'release.json'), 'utf8'));
const options = {manifest, archive, managedPi: true};
const life = lifecycle({home, where});
const client = new MusterClient(where);

try {
  await assert.rejects(life.apply('install', options), /Port in use/);
  await assert.rejects(verifyRelease({...manifest, protocol: 0}, archive), /Incompatible/);
  await assert.rejects(verifyRelease({...manifest, sha256: '0'.repeat(64)}, archive), /integrity/);
  probe.close();
  await once(probe, 'close');
  console.log('Busy port, protocol mismatch and corrupt archive rejected');
  if (process.argv.includes('--migrate')) {
    const {migrateSource} = await import('./smoke-migration.mjs');
    await migrateSource({home, where, life, options, client});
  } else await verifyInstall();
} catch (error) {
  console.error(error);
  throw error;
} finally {
  if (probe.listening) probe.close();
  const label = 'gui/' + process.getuid() + '/' + name;
  spawnSync('/bin/launchctl', ['bootout', label]);
  for (let i = 0; i < 150 && spawnSync('/bin/launchctl', ['print', label]).status === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 150));
  if (spawnSync('/bin/launchctl', ['print', label]).status !== 0) rmSync(home, {recursive: true, force: true, maxRetries: 4});
  else throw Error('Temporary test agent still stopping. Check ' + label);
}

async function verifyInstall() {
  const installed = await life.apply('install', options);
  assert.equal(installed.version, manifest.version);
  const first = life.current();
  const plan = life.plan(first);
  assert.equal((await life.apply('install', options)).reused, true);
  assert.equal(life.current().id, first.id);
  const status = await client.get('/status');
  assert.equal(status.setup.step, 'welcome');
  assert.equal(status.index.running, false);
  const models = await client.get('/models');
  assert.equal(models.models.length, 0);
  console.log('Custom port, private Pi with no provider, new setup and reuse passed');
  const env = {...plan.env, TMPDIR: home};
  const result = execFileSync(
    plan.args[0],
    [
      '-e',
      "const p=require('node-pty').spawn('/bin/echo',['muster-pty-ok'],{});p.onData(s=>process.stdout.write(s));p.onExit(({exitCode})=>process.exit(exitCode))",
    ],
    {env, cwd: plan.cwd, encoding: 'utf8', timeout: 10000},
  );
  assert.match(result, /muster-pty-ok/);
  const saved = path.join(home, '.pi/agent/sessions');
  mkdirSync(saved, {recursive: true});
  const post = async (route, body) => {
    const res = await fetch(where.url + '/api' + route, {
      method: 'POST',
      headers: {origin: where.url, cookie: 'meta_session=' + client.token, 'content-type': 'application/json'},
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error(route + ' returned ' + res.status + ': ' + (await res.text()).slice(0, 150));
    return res.json();
  };
  // Verify the actual archived service on the stripped-down launch agent PATH.
  // No network access, source-tree dependencies, account or npm installation is needed here.
  // The first poll must return before the bundled scientific libraries finish
  // loading, under the same five-second deadline as every other desktop call.
  const started = performance.now();
  const initial = (await client.get('/setup/progress')).runtime;
  assert.equal(initial.checking, true);
  console.log('First setup progress returned in', Math.round(performance.now() - started), 'ms with dependency checks in progress');
  await post('/setup/connection', {action: 'install', offline: true});
  let runtime;
  for (let i = 0; i < 360; i++) {
    runtime = (await client.get('/setup/progress')).runtime;
    if (!runtime.installing && !runtime.checking) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(runtime.failure, '');
  assert.equal(runtime.fallback, true);
  assert.equal(runtime.versions['@earendil-works/pi-coding-agent'], manifest.pi);
  assert.equal(Object.keys(runtime.versions).length, 4);
  assert.ok(runtime.terminal && runtime.python);
  const providers = await client.get('/setup/providers');
  assert.ok(providers.some(p => p.id === 'openai-codex' && p.oauth));
  assert.ok(providers.some(p => p.id === 'openrouter' && p.key));
  console.log('Bundled Pi and three extensions, local search, terminal and provider discovery passed');
  async function waitForIndex(expected) {
    for (let i = 0; i < 360; i++) {
      const index = (await client.get('/status')).index;
      if (expected(index)) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw Error('Index did not reach the expected state.');
  }
  // Disable only this disposable installation's indexer to exercise a failed approved scan.
  const indexer = path.join(plan.cwd, 'engine/indexer.py');
  assert.ok(indexer.startsWith(home + path.sep));
  renameSync(indexer, indexer + '.disabled');
  let choice;
  try {
    choice = await post('/setup', {action: 'choose', revision: 0, sources: ['pi'], projects: [home]});
    await waitForIndex((index) => index.phase === 'failed' && !!index.error);
  } finally {
    renameSync(indexer + '.disabled', indexer);
  }
  await post('/index', {});
  await waitForIndex((index) => index.phase === 'ready' && index.sessions === 0);
  console.log('Failed index, retry and empty history passed');
  writeFileSync(
    path.join(saved, 'export.jsonl'),
    [
      {type: 'session', version: 3, id: 'fixture', cwd: home, timestamp: new Date().toISOString()},
      {type: 'message', id: 'q', message: {role: 'user', content: [{type: 'text', text: 'region mapping for sample export'}]}},
    ]
      .map((item) => JSON.stringify(item))
      .join('\n') + '\n',
  );
  await post('/setup', {action: 'finish', revision: choice.revision});
  // The Python worker writes its final count just before exiting. Wait for the service to reap it.
  for (let retry = 0; ; retry++) {
    try {
      await post('/index', {});
      break;
    } catch (error) {
      if (!String(error).includes('409: {"error":"Index already running"}') || retry >= 60) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  await waitForIndex((index) => index.phase === 'ready' && index.sessions === 1);
  assert.equal((await client.get('/search?q=region')).results.length, 1);
  const thread = await post('/threads', {cwd: home, automatic: false, sources: []});
  await post('/coach', {enabled: false});
  await post('/lessons', {rule: 'Require explicit review for the sample export.'});
  await post('/automations', {
    name: 'Fixture review',
    prompt: 'Draft summary',
    cwd: home,
    trigger: {kind: 'daily', at: '09:00'},
    autonomy: 'prepare',
    enabled: false,
  });
  const check = async () => {
    assert.ok((await client.get('/threads')).some((t) => t.id === thread.id));
    assert.equal((await client.get('/coach')).enabled, false);
    assert.equal((await client.get('/lessons')).lessons.length, 1);
    assert.equal((await client.get('/automations')).automations[0].enabled, false);
    assert.equal((await client.get('/search?q=region')).results.length, 1);
    assert.equal((await client.get('/status')).setup.step, 'ready');
    assert.ok((await client.get('/setup/providers')).some(p => p.id === 'openai-codex'));
  };
  await check();
  const seeded = readFileSync(path.join(where.dataDir, 'setup.json'), 'utf8');
  const dataFiles = ['auth.json', 'desktop-key', 'coach.json', 'setup.json'];
  const before = dataFiles.map((file) => readFileSync(path.join(where.dataDir, file), 'utf8'));
  await life.apply('update', options);
  assert.notEqual(life.current().id, first.id);
  await check();
  await life.apply('rollback');
  assert.equal(life.current().id, first.id);
  await check();
  console.log('Native terminal, scoped Python index, upgrade and rollback preserved workspace data');
  assert.ok(!JSON.stringify(diagnostics(await life.inspect())).includes(home));
  await life.apply('uninstall');
  assert.equal(existsSync(where.plist), false);
  assert.equal(life.current(), null);
  assert.deepEqual(
    dataFiles.map((file) => readFileSync(path.join(where.dataDir, file), 'utf8')),
    before,
  );
  assert.equal(readFileSync(path.join(where.dataDir, 'setup.json'), 'utf8'), seeded);
  console.log('Managed service removed. Data retained.');
}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

test('a delayed timer after sleep cannot block a new login or expose the old prompt', async t => {
  const data = mkdtempSync(path.join(tmpdir(), 'muster-login-expiry-'));
  t.after(() => rmSync(data, {recursive: true, force: true}));
  process.env.MUSTER_DATA_DIR = data;
  process.env.PI_CODING_AGENT_DIR = path.join(data, 'empty-agent');
  const folder = path.join(data, 'pi-runtime');
  const entry = path.join(folder, 'node_modules/@earendil-works/pi-coding-agent/dist/index.js');
  mkdirSync(path.dirname(entry), {recursive: true});
  // A provider that leaves a manual prompt open and never finishes cleanup.
  writeFileSync(
    entry,
    `
    exports.ModelRuntime = {create: async () => ({
      getProvider: () => ({auth: {oauth: {login: true}}}),
      login: async (_, __, interaction) => {
        interaction.notify({type: 'auth_url', url: 'https://example.invalid/sign-in'});
        try { await interaction.prompt({type: 'manual_code', message: 'Local test'}); }
        finally { await new Promise(() => {}); }
      },
    })};
  `,
  );
  writeFileSync(path.join(folder, 'installed.json'), JSON.stringify({folder, bin: process.execPath, versions: {}}));
  const {connectionAction, runtimeStatus, revokeConnection} = await import('../server/connections.ts');
  await runtimeStatus('first');
  const start = {action: 'connect', provider: 'fixture', method: 'oauth'};
  const first = (await connectionAction('first', start)).login!;
  for (let count = 0; count < 100 && !(await runtimeStatus('first')).login?.prompt; count++)
    await new Promise(resolve => setTimeout(resolve, 10));
  const active = (await runtimeStatus('first')).login!;
  assert.ok(active.url && active.prompt);
  const future = Date.now() + 301_000;
  t.mock.method(Date, 'now', () => future);
  const expired = (await runtimeStatus('first')).login!;
  assert.equal(expired.state, 'expired');
  assert.equal(expired.url, undefined);
  assert.equal(expired.prompt, undefined);
  assert.equal((await runtimeStatus('second')).otherLoginSeconds, undefined);
  const next = (await connectionAction('second', start)).login!;
  assert.notEqual(first.id, next.id);
  await assert.rejects(connectionAction('first', {action: 'cancel', id: first.id}), /expired/);
  revokeConnection('first');
  assert.equal((await runtimeStatus('second')).login?.id, next.id);
  revokeConnection('second');
  assert.equal((await runtimeStatus('second')).login, undefined);
});

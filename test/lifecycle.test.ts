import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
// @ts-ignore shared Node/Electron module
import {lifecycle, diagnostics} from '../desktop/lifecycle.mjs';
// @ts-ignore shared Node/Electron module
import {locate} from '../desktop/muster.mjs';

test('managed lifecycle refuses foreign services, protects jobs and restores a working version after failed activation', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'muster-release-'));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  const where = locate(home);
  const fixture = path.join(home, 'fixture');
  const archive = path.join(home, 'service.tgz');
  for (const name of ['node/bin/node', 'python/bin/python3', 'service/server/index.ts', 'service/node_modules/tsx/dist/loader.mjs']) {
    mkdirSync(path.dirname(path.join(fixture, name)), {recursive: true});
    writeFileSync(path.join(fixture, name), 'fixture');
  }
  const make = (version: string) => {
    writeFileSync(path.join(fixture, 'service/package.json'), JSON.stringify({name: 'agentmuster', version}));
    execFileSync('/usr/bin/tar', ['-czf', archive, '-C', fixture, '.']);
    const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
    return {archive, manifest: {format: 1, protocol: 1, arch: process.arch, platform: process.platform, sha256, version}};
  };
  let loaded = false,
    occupied = true,
    active = false;
  const client = {
    version: '',
    token: undefined,
    health: async () => loaded,
    signIn: async () => {},
    get: async (route: string) => (route === '/threads' && active ? [{title: 'secret', run: {status: 'running'}}] : []),
  };
  const driver = {
    loaded: () => loaded,
    stop: async () => {
      loaded = false;
    },
    start: async (plan: any) => {
      const version = JSON.parse(readFileSync(path.join(plan.cwd, 'package.json'), 'utf8')).version;
      if (version === '2.0.0') throw Error('failed activation');
      client.version = version;
      loaded = true;
    },
  };
  const service = lifecycle({where, home, client, agent: driver, probe: async () => occupied, attempts: 1});
  const first = make('1.0.0');
  await assert.rejects(service.apply('install', first), /Port in use/);
  occupied = false;
  await service.apply('install', first);
  const original = readFileSync(where.plist, 'utf8');
  const state = service.current();
  assert.equal((await service.apply('install', first)).reused, true);
  assert.doesNotMatch(JSON.stringify(diagnostics(await service.inspect())), /\.local|secret|HOME/);
  active = true;
  await assert.rejects(service.apply('update', first), /Active jobs/);
  await assert.rejects(service.apply('uninstall'), /Active jobs/);
  active = false;
  await assert.rejects(service.apply('update', make('2.0.0')), /failed activation/);
  assert.equal(client.version, '1.0.0');
  assert.equal(loaded, true);
  assert.deepEqual(service.current(), state);
  assert.equal(readFileSync(where.plist, 'utf8'), original);
  const release = make('3.0.0');
  await service.apply('update', release);
  assert.equal(client.version, '3.0.0');
  await service.apply('rollback');
  assert.equal(client.version, '1.0.0');
  writeFileSync(where.plist, 'foreign service');
  await assert.rejects(service.apply('uninstall'), /Existing login service/);
  assert.equal(readFileSync(where.plist, 'utf8'), 'foreign service');
  writeFileSync(where.plist, original);
  await service.apply('uninstall');
  assert.equal(existsSync(where.plist), false);
  assert.equal(existsSync(where.dataDir), true);
});

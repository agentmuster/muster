import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setupStore} from '../server/setup.ts';

test('source changes are validated, resumable, isolated and safe against a stale setup window', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'setup-choice-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const store = () =>
    setupStore(dir, folder => {
      if (folder !== '/project') throw Error('Outside');
      return folder;
    });
  assert.equal(store().read().history, null);
  const change = {action: 'choose', sources: ['pi', 'codex', 'pi'], projects: ['/project'], revision: 0};
  assert.throws(() => store().update({...change, projects: ['/other']}, false), /Outside/);
  assert.throws(() => store().update(change, true), /running/);
  const selected = store().update(change, false);
  assert.deepEqual(store().read().history, {sources: ['pi', 'codex'], projects: ['/project']});
  assert.throws(() => store().update(change, false), /another window/);
  const same = store().update({...change, revision: 1}, false);
  assert.equal(store().folder(same), store().folder(selected));
  const removed = store().update({...change, revision: 2, sources: []}, false);
  assert.notEqual(store().folder(removed), store().folder(selected));
  writeFileSync(path.join(dir, 'setup.json'), '{');
  assert.equal(store().read().history, null);
  assert.throws(() => store().update(change, false), /Cannot read/);
});

test('an established index is retained and reported as migrated', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'setup-old-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const file of ['index-status.json', 'index.sqlite']) writeFileSync(path.join(dir, file), '');
  const s = setupStore(dir, folder => folder);
  assert.equal(s.read().migrated, true);
  assert.equal(s.folder(s.read()), dir);
});

test('a date choice isolates the old index and only approved direct repository mappings survive a reload', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'setup-scope-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const setup = setupStore(dir, p => p);
  const choose = {
    action: 'choose',
    revision: 0,
    sources: ['codex'],
    projects: ['/work/repo'],
    aliases: {'/work': '/work/repo'},
    since: 1700000000,
  };
  assert.throws(() => setup.update({...choose, since: -1}, false), /valid start/);
  assert.throws(() => setup.update({...choose, aliases: {'/other': '/work/repo'}}, false), /inside/);
  const first = setup.update(choose, false);
  assert.equal(first.analysis?.state, 'skipped');
  assert.deepEqual(setup.read().history?.aliases, choose.aliases);
  const changed = setup.update({...choose, revision: 1, since: 0, learn: true, model: 'fixture/local'}, false);
  assert.notEqual(first.scope, changed.scope);
  assert.equal(changed.analysis?.state, 'pending');
  setup.analysis(first.scope, {state: 'complete'});
  assert.equal(setup.read().analysis?.state, 'pending');
  setup.analysis(changed.scope, {state: 'running'});
  assert.equal(setupStore(dir, p => p).read().analysis?.state, 'running');
  const step = setup.update({revision: 2, action: 'tasks'}, false);
  assert.equal(step.step, 'tasks');
  assert.throws(() => setup.update({action: 'step', revision: 3, step: 'ready'}, false), /Invalid/);
});

test('starting fresh survives restarts without permission to import and supports adding work later', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'setup-fresh-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const store = () => setupStore(dir, p => p);
  store().update({action: 'begin', startFresh: true, revision: 0}, false);
  store().update({action: 'step', step: 'provider', revision: 1}, false);
  assert.equal(store().read().startFresh, true);
  assert.equal(store().read().history, null);
  const blank = store().update({action: 'choose', sources: [], projects: [], revision: 2}, false);
  assert.equal(blank.step, 'tasks');
  assert.equal(blank.startFresh, undefined);
  assert.equal(blank.analysis?.state, 'skipped');
  store().update({action: 'finish', revision: 3}, false);
  const later = store().update({action: 'choose', sources: ['codex'], projects: [], revision: 4}, false);
  assert.equal(later.step, 'processing');
  assert.notEqual(blank.scope, later.scope);
});

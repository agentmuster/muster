import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setupStore} from '../server/setup.ts';

test('source changes are validated, resumable, isolated and safe against a stale setup window', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'setup-choice-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const store = () =>
    setupStore(dir, (folder) => {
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

test('an established index is retained and reported as migrated', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'setup-old-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const file of ['index-status.json', 'index.sqlite']) writeFileSync(path.join(dir, file), '');
  const s = setupStore(dir, (folder) => folder);
  assert.equal(s.read().migrated, true);
  assert.equal(s.folder(s.read()), dir);
});

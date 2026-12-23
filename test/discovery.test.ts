import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {discoverHistory} from '../server/discovery.ts';

test('discovery counts metadata only, distinguishes personal and Muster files and sees archived and new work', async t => {
  const home = mkdtempSync(path.join(tmpdir(), 'check-history-'));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  const data = path.join(home, 'data');
  const scan = () => discoverHistory(home, data);
  const initial = await scan();
  assert(Object.values(initial).every(x => x.state === 'missing' && !x.files));
  for (const dir of ['.codex/sessions/2025/01', '.codex/archived_sessions', '.claude/projects', '.pi/agent/sessions', 'data/threads'])
    mkdirSync(path.join(home, dir), {recursive: true});
  const source = path.join(home, '.codex/sessions/2025/01/private.jsonl');
  writeFileSync(source, 'private non-JSON bytes', {mode: 0});
  writeFileSync(path.join(home, '.codex/archived_sessions/old.jsonl'), '');
  writeFileSync(path.join(home, '.pi/agent/sessions/settings.json'), '{}');
  writeFileSync(path.join(data, 'threads/chat.jsonl'), '');
  symlinkSync(source, path.join(home, '.pi/agent/sessions/link.jsonl'));
  symlinkSync(path.dirname(source), path.join(home, '.pi/agent/sessions/link'));
  const found = await scan();
  assert.deepEqual(found.codex, {files: 2, state: 'checked'});
  assert.deepEqual(found.claude, {files: 0, state: 'checked'});
  assert.deepEqual(found.pi, {files: 0, state: 'checked'});
  assert.deepEqual(found.muster, {files: 1, state: 'checked'});
  assert(!JSON.stringify(found).includes('private'));
  assert.equal((await discoverHistory(home, data, 1)).codex.state, 'partial');
  writeFileSync(path.join(home, '.claude/projects/work.jsonl'), '{}');
  assert.equal((await scan()).claude.files, 1);
});

test('a linked history root is reported as incomplete', async t => {
  const home = mkdtempSync(path.join(tmpdir(), 'check-links-'));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  mkdirSync(path.join(home, '.claude'));
  symlinkSync(home, path.join(home, '.claude/projects'));
  writeFileSync(path.join(home, 'outside.jsonl'), '{}');
  assert.deepEqual((await discoverHistory(home, home)).claude, {files: 0, state: 'partial'});
});

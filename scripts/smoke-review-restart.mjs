import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
// Verify that the packaged service can read and undo a correction from a prior process.
const rel = process.env.MUSTER_TEST_RELEASE;
if (!rel || !path.isAbsolute(rel)) throw Error('Set MUSTER_TEST_RELEASE to the absolute path of an extracted service archive.');
if (!process.argv[2]) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'review-restart-'));
  try {
    for (const phase of ['edit', 'restart']) {
      execFileSync(
        path.join(rel, 'node/bin/node'),
        ['--import', path.join(rel, 'service/node_modules/tsx/dist/loader.mjs'), import.meta.filename, phase],
        {
          env: {
            MUSTER_TEST_RELEASE: rel,
            HOME: home,
            TMPDIR: home,
            MUSTER_DATA_DIR: home + '/data',
            MUSTER_WORKSPACE_ROOTS: home,
            PATH: process.env.PATH,
          },
          timeout: 12000,
          stdio: 'inherit',
        },
      );
    }
  } finally {
    fs.rmSync(home, {force: true, recursive: true, maxRetries: 4});
  }
} else {
  const home = os.homedir();
  const repo = home + '/repo';
  fs.mkdirSync(repo, {recursive: true});
  const {jobs} = await import(rel + '/service/server/jobs.ts');
  const {lessons} = await import(rel + '/service/server/lessons.ts');
  const {memory, currentItems} = await import(rel + '/service/server/memory.ts');
  const {decisions} = await import(rel + '/service/server/decisions.ts');
  const {readRecord, storeRecord} = await import(rel + '/service/server/continuity.ts');
  const key = 'handoff:task',
    active = 'Use npm test.',
    next = 'Use pnpm test.';
  const t = {
    id: 'task',
    title: 'Release',
    messages: [{role: 'user', id: 'k', content: 'Leave retries unchanged.'}],
    appliedLessons: [{id: 'a', rule: active}],
    cwd: repo,
  };
  jobs.threads.set(t.id, t);
  if (process.argv[2] === 'edit') {
    fs.mkdirSync(home + '/data/lessons', {recursive: true});
    fs.writeFileSync(
      home + '/data/lessons/lessons.json',
      JSON.stringify({lessons: [{id: 'a', scope: repo, status: 'kept', rule: active, evidence: [], updated: 1}]}),
    );
    storeRecord(key, {version: 'init', text: active});
    const state = await memory(t, {});
    await memory(t, {version: state.version, mode: 'change', rule: next, selected: ['task']});
    const before = await decisions(t, {});
    await decisions(t, {version: before.version, mode: 'save', accept: true, source: 'k'});
    console.log('First service process saved decision, lesson and dependent edit');
  } else {
    const state = await memory(t, {});
    assert(state.undo);
    assert.equal(state.item.rule, next);
    assert.equal(readRecord(key, {}).text, next);
    const reversed = await memory(t, {version: state.version, mode: 'undo'});
    assert.equal(reversed.item.rule, active);
    assert.equal(readRecord(key, {}).text, active);
    lessons.update('a', {action: 'retire'});
    assert.equal(currentItems(t, [{role: 'user', id: 'r', text: active}]).length, 0);
    const d = await decisions(t, {});
    assert.equal(d.approved, 'Leave retries unchanged.');
    t.messages.length = 0;
    const after = await decisions(t, {});
    assert.equal(after.approved, '');
    assert.equal(after.history[0].text, 'Source no longer available');
    await assert.rejects(() => decisions(t, {version: d.version, mode: 'save', accept: true, source: 'k'}), /available source/);
    console.log(
      'New process restored the correction. Undo restored both items. Retired guidance omitted from recovery. Revoked decision source hidden and stale approval rejected.',
    );
  }
  process.exit(0);
}

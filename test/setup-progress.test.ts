import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

test('setup progress returns during a cold search check and polls reuse the running probe', async t => {
  const data = mkdtempSync(path.join(tmpdir(), 'muster-checks-'));
  t.after(() => rmSync(data, {recursive: true, force: true}));
  process.env.MUSTER_DATA_DIR = data;
  process.env.PI_CODING_AGENT_DIR = path.join(data, 'empty-agent');
  process.env.PYTHON = path.join(data, 'slow-check');
  // Only finish when the test lets us, so the assertion does not depend on machine speed.
  writeFileSync(
    process.env.PYTHON,
    `#!/bin/sh
echo started >> "$MUSTER_DATA_DIR/probes"
until test -f "$MUSTER_DATA_DIR/release"; do sleep 0.05; done
echo 3.12.test
`,
    {mode: 0o700},
  );
  const {runtimeStatus} = await import('../server/connections.ts');
  const release = () => writeFileSync(path.join(data, 'release'), '');
  const watchdog = setTimeout(release, 5000);
  try {
    const first = await runtimeStatus('desktop');
    assert.equal(first.checking, true);
    assert.equal(first.python, '');
    assert.equal((await runtimeStatus('web')).checking, true);
    assert.equal(existsSync(path.join(data, 'release')), false);
  } finally {
    clearTimeout(watchdog);
    release();
  }
  let ready = await runtimeStatus('desktop');
  for (let n = 0; n < 250 && ready.checking; n++) {
    await delay(20);
    ready = await runtimeStatus('desktop');
  }
  assert.equal(ready.checking, false);
  assert.equal(ready.python, '3.12.test');
  assert.equal(readFileSync(path.join(data, 'probes'), 'utf8'), 'started\n');
});

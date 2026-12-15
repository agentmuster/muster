import test from 'node:test';
import assert from 'node:assert/strict';
import {portableTemplate, readTemplate} from '../shared/automation-template.ts';

test('templates transfer only a preset and schedule, and never inherit permissions', () => {
  const trigger = {kind: 'daily' as const, at: '09:30', weekdays: true, token: 'secret', cwd: '/private', thread: '123'};
  const portable = portableTemplate(trigger, 'summary');
  const body = JSON.stringify(portable);
  assert.doesNotMatch(body, /secret|private|123|token|cwd|thread/);
  const draft = readTemplate(body);
  assert.equal(draft.enabled, false);
  assert.equal(draft.autonomy, 'prepare');
  assert.match(draft.prompt, /unfinished/);
  for (const input of [
    {...portable, version: 2},
    {...portable, enabled: true},
    {...portable, recipe: '__proto__'},
    {...portable, trigger},
    {...portable, trigger: {kind: 'daily', at: '33:09'}},
  ])
    assert.throws(() => readTemplate(JSON.stringify(input)));
});

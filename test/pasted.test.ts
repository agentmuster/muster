import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fencePasted, pastedTagsToFences, pastedTitle, splitTitle} from '../shared/pasted.js';

test('<pasted_content> blocks become pasted fences, closed or not', () => {
  assert.equal(pastedTagsToFences('no paste here'), 'no paste here');
  assert.equal(
    pastedTagsToFences('look at this <pasted_content id="b1a1">line one\nline two</pasted_content> thanks'),
    'look at this \n````pasted\nline one\nline two\n````\n thanks',
  );
  assert.equal(pastedTagsToFences('trace: <pasted_content id="x">\nError at 1\n'), 'trace: \n````pasted\nError at 1\n````\n');
  assert.equal(pastedTagsToFences('<pasted_content id="y"></pasted_content>'), '', 'an empty paste disappears');
  assert.match(pastedTagsToFences('<pasted_content id="z">has ```` inside</pasted_content>'), /^\n`{5}pasted\n/, 'the fence outlasts backticks inside');
  assert.equal(fencePasted('a\n\n'), '````pasted\na\n````');
});

test('titles name pastes instead of showing tags or quoting them', () => {
  assert.equal(pastedTitle('on support agent <pasted_content id="0c63"> we are getting huge customer clashba'), 'on support agent [pasted text]');
  assert.equal(pastedTitle('a <pasted_content id="1">x</pasted_content> <pasted_content id="2">y</pasted_content> b'), 'a [pasted text] b');
  assert.equal(pastedTitle('why?\n\n````pasted\nstack\n````'), 'why? [pasted text]');
});

test('split threads are marked at the end of the title', () => {
  assert.equal(splitTitle('Fix the export'), 'Fix the export (Split)');
  assert.equal(splitTitle('Split · Fix the export'), 'Fix the export (Split)');
  assert.equal(splitTitle('Fix the export (Split)'), 'Fix the export (Split)', 'splitting a split does not stack');
});

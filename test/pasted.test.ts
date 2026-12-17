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
  assert.equal(splitTitle('Fix the export'), 'Fix the export (Continued)');
  assert.equal(splitTitle('Fix the export (Split)'), 'Fix the export (Continued)');
  assert.equal(splitTitle('Split · Fix the export'), 'Fix the export (Continued)');
  assert.equal(splitTitle('Fix the export (Continued)'), 'Fix the export (Continued)', 'splitting a split does not stack');
});

test('ticket numbers are read from text, without standards, hashes or repeats', async () => {
  const {ticketRefs} = await import('../shared/ticket-refs.ts');
  assert.deepEqual(ticketRefs(['Fix TIC400123 and PROJ-1482', 'UTF-8, SHA-256, ISO-8601, GPT-4 and RFC-7231', 'again TIC400123']), ['TIC400123', 'PROJ-1482']);
  assert.deepEqual(ticketRefs(['ACME-1 ACME-2 ACME-3 ACME-4']), ['ACME-1', 'ACME-2', 'ACME-3'], 'at most three');
  assert.deepEqual(ticketRefs(['plain words, version 1.2, see #241', undefined]), []);
});

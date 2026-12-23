import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Markdown} from '@copilotkit/react-ui';
import {chatLinkRenderer, matchFile} from '../web/file-links.js';

const report = {id: 'report', name: 'review.csv', path: '/private/tmp/review.csv', mtime: 42};
const notes = {id: 'notes', name: 'my notes.md', path: '/work/my notes.md', mtime: 7};
const thread = {id: 'current', files: [report, notes]};
const render = (content: string, files = thread.files) => renderToStaticMarkup(
  createElement(Markdown, {content, components: {a: chatLinkRenderer(content, {id: thread.id, files})}}),
);

test('a sandbox download survives CopilotKit sanitization and uses the shared file endpoint', () => {
  const text = 'The review is ready.\n\n[Download the revised review](sandbox:/tmp/review.csv)';
  const html = render(text);
  assert.match(html, /href="\/api\/threads\/current\/files\/report\?v=42&amp;download=1" download="review.csv">Download the revised review<\/a>/);
  assert.doesNotMatch(html, /sandbox:|\/tmp\/|data-file=/);
  assert.doesNotMatch(render(text, []), /href=|download=|data-file=/);
});

test('preview links use the matching file, not the label or a nearby link', () => {
  const html = render('[Review](sandbox:/tmp/review.csv) and [Review](file:///work/my%20notes.md) and [Review](https://example.org/review.csv)');
  assert.match(html, /href="\/api\/threads\/current\/files\/report\?v=42" data-file="report"/);
  assert.match(html, /href="\/api\/threads\/current\/files\/notes\?v=7" data-file="notes"/);
  assert.match(html, /href="https:\/\/example.org\/review.csv" target="_blank" rel="noopener noreferrer"/);
  assert.match(render('[Read](./my%20notes.md)'), /data-file="notes"/);
  assert.match(render('[Read](/tmp/review.csv)'), /data-file="report"/);
});

test('unshared or unsafe destinations never regain a stripped href', () => {
  for (const target of ['sandbox:/elsewhere/review.csv', 'file:///tmp/missing.csv', 'sandbox:/tmp/%ZZ', 'javascript:alert(1)', 'data:text/html,hello']) {
    const html = render(`[Download review.csv](${target})`);
    assert.match(html, /Download review.csv/);
    assert.doesNotMatch(html, /href=|download=|data-file=/);
  }
  assert.doesNotMatch(render('`[Download](sandbox:/tmp/review.csv)`'), /href=|download=|data-file=/);
  assert.equal(matchFile(thread, 'review.csv'), report);
  assert.equal(matchFile({id: 'current', files: [report, {...report, id: 'other', path: '/work/review.csv'}]}, 'review.csv'), undefined);
});

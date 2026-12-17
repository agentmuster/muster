// Pasted text in messages and titles. Muster marks a paste as a fenced block labelled "pasted"; other apps wrap one in
// <pasted_content id="…"> tags, sometimes without the closing tag. Both show as a paste, never as raw markup.

export const MAX_MESSAGE_CHARS = 200_000;
export const MESSAGE_TOO_LONG = 'Message exceeds 200,000 characters. Split the text into smaller messages.';

/** A <pasted_content> block; an unclosed one runs to the end of the text. */
const PASTED_TAG = /<pasted_content\b[^>]*>([\s\S]*?)(?:<\/pasted_content>|$)/g;

/** Wraps text in a fence labelled "pasted", longer than any run of backticks inside so the text cannot end it. */
export function fencePasted(text: string) {
  let longest = 0;
  for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  const fence = '`'.repeat(Math.max(4, longest + 1));
  return `${fence}pasted\n${text.replace(/\n+$/, '')}\n${fence}`;
}

/** Turns <pasted_content> blocks into Muster's pasted fences, each on its own lines. */
export function pastedTagsToFences(text: string) {
  if (!text.includes('<pasted_content')) return text;
  return text.replace(PASTED_TAG, (_match, inner: string) => {
    const body = inner.replace(/^\n+|\s+$/g, '');
    return body ? `\n${fencePasted(body)}\n` : '';
  });
}

/** Names pastes in a title instead of quoting them, and drops the tags. */
export function pastedTitle(text: string) {
  return text
    .replace(PASTED_TAG, ' [pasted text] ')
    .replace(/^(`{4,})pasted[^\n]*\n[\s\S]*?\n\1[ \t]*$/gm, ' [pasted text] ')
    .replace(/(\[pasted text\]\s*)+/g, '[pasted text] ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Keep the source title and normalize both older markers when continuing a task. */
export function splitTitle(title: string) {
  const base = title.replace(/^Split · /, '').replace(/ \((?:Split|Continued)\)$/, '');
  return `${base} (Continued)`;
}

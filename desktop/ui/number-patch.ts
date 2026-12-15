/** A single gutter shows the original line for removals and the new line for everything else. */
export function numberPatch(patch: string) {
  let before = 0,
    after = 0,
    inHunk = false;
  return patch.split('\n').map((text) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (match) {
      before = Number(match[1]);
      after = Number(match[2]);
      inHunk = true;
    }
    if (text.startsWith('diff --git ')) inHunk = false;
    let number: number | undefined;
    let kind = '';
    if (text.startsWith('@@')) kind = 'hunk';
    else if (text.startsWith('+') && (inHunk || !text.startsWith('+++ '))) {
      kind = 'plus';
      if (inHunk) number = after++;
    } else if (text.startsWith('-') && (inHunk || !text.startsWith('--- '))) {
      kind = 'minus';
      if (inHunk) number = before++;
    } else if (inHunk && text.startsWith(' ')) {
      before++;
      number = after++;
    }
    return {text, number, kind};
  });
}

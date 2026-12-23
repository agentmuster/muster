import type {ComponentProps} from 'react';

type FileEntry = {id: string; name: string; path: string; mtime: number};
type FileThread = {id: string; files?: FileEntry[]};

export const fileUrl = (thread: FileThread, file: FileEntry) =>
  `/api/threads/${thread.id}/files/${file.id}?v=${Math.round(file.mtime)}`;

/** Only resolve files already shared in this thread. Never send a path to the server. */
export function matchFile(thread: FileThread, text: string) {
  if (!text || text.length > 1000 || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(text)) return;
  const files = thread.files ?? [];
  const exact = files.find(file => file.path === text);
  if (exact) return exact;
  // macOS resolves /tmp to /private/tmp when a file is shared.
  if (text.startsWith('/tmp/') || text.startsWith('/var/')) return files.find(file => file.path === '/private' + text);
  if (text.startsWith('/')) return;
  const tail = '/' + text.replace(/^[~.]\//, '');
  const matches = files.filter(file => file.path.endsWith(tail));
  return matches.length === 1 ? matches[0] : undefined;
}

// CopilotKit strips sandbox: and file: before rendering. Inspect only the Markdown span of
// the stripped link. Its original destination must never become an href, even as a fallback.
type Anchor = ComponentProps<'a'> & {node?: {position?: {start: {offset?: number}; end: {offset?: number}}}};
function localPath({href, node}: Anchor, source: string) {
  let path = href;
  if (!path) {
    const position = node?.position;
    if (position?.start.offset == null || position.end.offset == null) return;
    const link = source.slice(position.start.offset, position.end.offset);
    path = /\]\(\s*<?(?:sandbox:|file:\/\/)(\/[^<>\n]+?)>?\s*\)$/i.exec(link)?.[1];
  }
  if (!path || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(path)) return;
  try {
    return decodeURIComponent(path.split(/[?#]/, 1)[0]);
  } catch {
    return;
  }
}

export function chatLinkRenderer(source: string, thread: FileThread) {
  return function ChatLink(props: Anchor) {
    const {href, children, title} = props;
    const path = localPath(props, source);
    const file = path && matchFile(thread, path);
    if (file) {
      const url = fileUrl(thread, file);
      if (typeof children === 'string' && /^\s*download\b/i.test(children)) {
        return <a className="file-link" href={url + '&download=1'} download={file.name}>{children}</a>;
      }
      return <a className="file-link" href={url} data-file={file.id}>{children}</a>;
    }
    if (!href) return <>{children}</>;
    return <a className="copilotKitMarkdownElement" href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>;
  };
}

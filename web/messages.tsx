import {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {AssistantMessage, ImageRenderer, Markdown, UserMessage} from '@copilotkit/react-ui';
import {pastedTagsToFences} from '../shared/pasted';
import {SnippetModal, snippetSize, QueueContext} from './composer';
import {chatLinkRenderer} from './file-links';
import type {Thread} from './contracts';
export const MessageContext = createContext<{thinking: boolean; tools: boolean; thread: Thread | null}>({thinking: false, tools: false, thread: null});

function parseArgs(raw: string) {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** One line that says what a tool call did, e.g. the shell command or file path. */
function toolBrief(name: string, args: any) {
  if (!args || typeof args !== 'object') return String(args ?? '');
  const pick = args.command ?? args.path ?? args.file_path ?? args.url ?? args.pattern ?? args.query;
  const text = name === 'browseros' ? [args.action, args.url ?? args.selector].filter(Boolean).join(' ') : pick;
  const brief = typeof text === 'string' ? text : Object.values(args).find((value) => typeof value === 'string');
  return String(brief ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 140);
}

/**
 * Until November 24, 2026 the server could not read the data folder under ~/.local and answered image
 * requests with a 404 that browsers kept for a day. The suffix gives every upload link a new address, so
 * those stored errors are skipped. The server ignores it.
 */
const freshImageLink = (src: string) => (/^\/api\/uploads\/[^?]+$/.test(src) ? src + '?v=2' : src);
function withFreshImageLinks(message: any) {
  if (!Array.isArray(message.content)) return message;
  return {
    ...message,
    content: message.content.map((part: any) =>
      part?.type === 'image' && typeof part.source?.value === 'string' && part.source.type === 'url'
        ? {...part, source: {...part.source, value: freshImageLink(part.source.value)}}
        : part,
    ),
  };
}

/** Image links the server puts at the start of a tool result, one per line. */
const TOOL_IMAGE = /^\[image: (\/api\/uploads\/[a-f0-9-]{36}\.(?:png|jpg|gif|webp))\]$/;

function splitToolImages(result: string | undefined) {
  if (result === undefined) return {text: undefined, images: [] as string[]};
  const error = result.startsWith('Error: ');
  const lines = (error ? result.slice(7) : result).split('\n');
  const images: string[] = [];
  while (lines.length && TOOL_IMAGE.test(lines[0])) images.push(lines.shift()!.match(TOOL_IMAGE)![1]);
  return {text: (error ? 'Error: ' : '') + lines.join('\n'), images};
}

/** A coach note as the agent got it: "Coach: <suggestion> Why: <reason> <whose call>". Older notes had a longer prefix. */
export function parseCoachNote(text: string) {
  const body = text.replace(/^(?:Error:\s*)?Coach(?: \(from Muster[^)]*\))?:\s*/, '');
  const decide = /\s*(Your call:[\s\S]*|Paused once\.[\s\S]*|If this really does not apply[\s\S]*)$/.exec(body);
  const rest = (decide ? body.slice(0, decide.index) : body).trim();
  const at = rest.search(/\s+Why:\s+/);
  return {suggestion: at < 0 ? rest : rest.slice(0, at), why: at < 0 ? '' : rest.slice(at).replace(/^\s+Why:\s+/, '')};
}

const isCoachResult = (result?: string) => !!result && /^(?:Error:\s*)?Coach(?: \(from Muster[^)]*\))?:/.test(result);

/** Which kind of Muster note a chat message is, if any: the coach's suggestion, or a lesson learned from the owner. */
function noteKind(message: any): 'coach' | 'learned' | undefined {
  const id = String(message.id ?? '');
  const text = typeof message.content === 'string' ? message.content : '';
  if (id.startsWith('coach-') || text.startsWith('Coach (from Muster')) return 'coach';
  if (id.startsWith('learned-') || text.startsWith('Learned from your message:')) return 'learned';
  return undefined;
}

/** The coach's words, set apart from the agent's: what it suggested, why, and that the agent decides. */
function CoachCard({kind, text, paused}: {kind: 'coach' | 'learned'; text: string; paused?: boolean}) {
  if (kind === 'learned') {
    const rule = /“([\s\S]*?)”/.exec(text)?.[1] ?? text.replace(/^Learned from your message:\s*/, '');
    return (
      <div className="coach-card learned" role="note" aria-label="Lesson learned">
        <div className="coach-head">
          <span className="coach-badge">Learned</span>
          <small>From your message · applies from now on · edit in ⋮ → Learnings</small>
        </div>
        <p>{rule}</p>
      </div>
    );
  }
  const note = parseCoachNote(text);
  return (
    <div className={'coach-card' + (paused ? ' paused' : '')} role="note" aria-label="Coach suggestion">
      <div className="coach-head">
        <span className="coach-badge">Coach</span>
        <small>{paused ? 'Paused this call once · the agent decides' : 'Suggestion to the agent · the agent decides'}</small>
      </div>
      <p>{note.suggestion}</p>
      {note.why && <p className="coach-card-why">Why: {note.why}</p>}
    </div>
  );
}

function ToolCall({call, result, running}: {call: any; result?: string; running: boolean}) {
  const name = String(call.function?.name ?? 'tool');
  const args = parseArgs(String(call.function?.arguments ?? '{}'));
  const {text, images} = splitToolImages(result);
  const coached = isCoachResult(result);
  const failed = result?.startsWith('Error: ');
  const state = result === undefined ? (running ? 'running' : 'no result') : coached ? 'paused by coach' : failed ? 'failed' : 'done';
  return (
    <div className="tool-call-wrap">
      <details className={'tool-call ' + state.replace(/ /g, '-')}>
        <summary>
          <span className="tool-name">{name}</span>
          <span className="tool-brief">{toolBrief(name, args)}</span>
          <span className="tool-state">{state}</span>
        </summary>
        <pre className="tool-args">{typeof args === 'string' ? args : JSON.stringify(args, null, 2)}</pre>
        {text !== undefined && !coached && <pre className="tool-output">{text}</pre>}
      </details>
      {coached && <CoachCard kind="coach" text={result!} paused />}
      {/* What the agent saw, visible without opening the call. Tap for full screen. */}
      {images.length > 0 && (
        <div className="tool-images">
          {images.map((src) => (
            <img key={src} src={freshImageLink(src)} alt={`Image returned by ${name}`} loading="lazy" />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Renders chat messages, including Pi's thinking and tool calls when the owner has turned them on.
 * Tool results are shown inside the matching call, so 'tool' messages render nothing themselves.
 */
// Pasted text

/** A sent message this long shows as a card even without the pasted marker. */
const isLongMessage = (text: string) => text.length > 4000 || text.split('\n').length > 40;

type Segment = {kind: 'text'; text: string} | {kind: 'snippet'; text: string; label: string};

/** Splits a message into its own words and the pasted blocks inside it. */
function splitPasted(raw: string): Segment[] {
  // Other apps mark pastes with <pasted_content> tags; show those as pastes too.
  const content = pastedTagsToFences(raw);
  const segments: Segment[] = [];
  const pattern = /^(`{4,})pasted[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm;
  let last = 0;
  for (const match of content.matchAll(pattern)) {
    const before = content.slice(last, match.index).trim();
    if (before) segments.push({kind: 'text', text: before});
    segments.push({kind: 'snippet', text: match[2], label: 'Pasted text'});
    last = match.index! + match[0].length;
  }
  const rest = content.slice(last).trim();
  if (rest) segments.push({kind: 'text', text: rest});
  if (!segments.some((segment) => segment.kind === 'snippet') && isLongMessage(content)) {
    return [{kind: 'snippet', text: content, label: 'Long message'}];
  }
  return segments;
}

const textOf = (content: unknown) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .filter((part: any) => part?.type === 'text')
          .map((part: any) => part.text)
          .join('\n')
      : '';

function SnippetCard({label, text}: {label: string; text: string}) {
  const [open, setOpen] = useState(false);
  const preview = text.split('\n').slice(0, 6).join('\n');
  return (
    <>
      <button className="snippet-card" onClick={() => setOpen(true)} title="Show the whole text">
        <span className="snippet-head">
          <b>{label}</b>
          <small>{snippetSize(text)}</small>
        </span>
        <pre>{preview}</pre>
        <span className="snippet-more">Show all</span>
      </button>
      {open && <SnippetModal label={label} text={text} close={() => setOpen(false)} />}
    </>
  );
}

export function ChatMessage(props: any) {
  const prefs = useContext(MessageContext);
  const queueing = useContext(QueueContext);
  let {message} = props;
  const source = message.role === 'assistant' && typeof message.content === 'string' ? message.content : '';
  const threadId = prefs.thread?.id;
  const files = prefs.thread?.files;
  const renderers = useMemo(() => {
    if (!threadId || !source) return props.markdownTagRenderers;
    return {...props.markdownTagRenderers, a: chatLinkRenderer(source, {id: threadId, files})};
  }, [source, threadId, files, props.markdownTagRenderers]);
  const {messages, inProgress, index, isCurrentMessage} = props;
  const Assistant = props.AssistantMessage ?? AssistantMessage;
  const User = props.UserMessage ?? UserMessage;
  const Images = props.ImageRenderer ?? ImageRenderer;

  if (message.role === 'user') {
    const saved = queueing.savedImages?.get(message.id);
    if (saved && !(Array.isArray(message.content) && message.content.some((part: any) => part?.type === 'image'))) {
      message = {...message, content: saved};
    }
    message = withFreshImageLinks(message);
    const segments = splitPasted(textOf(message.content));
    if (!segments.some((segment) => segment.kind === 'snippet')) {
      return <User key={index} rawData={message} data-message-role="user" message={message} ImageRenderer={Images} />;
    }
    const media = Array.isArray(message.content) ? message.content.filter((part: any) => part?.type !== 'text') : [];
    return (
      <>
        <div key={index} className="copilotKitMessage copilotKitUserMessage with-snippets" data-message-role="user">
          {segments.map((segment, at) =>
            segment.kind === 'text' ? (
              <div key={at} className="user-text">
                {segment.text}
              </div>
            ) : (
              <SnippetCard key={at} label={segment.label} text={segment.text} />
            ),
          )}
        </div>
        {media.length > 0 && <User rawData={message} message={{...message, content: media}} ImageRenderer={Images} />}
      </>
    );
  }
  if (message.role === 'reasoning') {
    if (!prefs.thinking || !String(message.content ?? '').trim()) return null;
    const live = inProgress && isCurrentMessage;
    return (
      // Open by default; collapsing it stays collapsed because the open prop never changes.
      <details className="thinking" open>
        <summary>{live ? 'Thinking…' : 'Thinking'}</summary>
        <div className="thinking-body">
          <Markdown content={String(message.content)} />
        </div>
      </details>
    );
  }
  if (message.role !== 'assistant') return null;
  const note = noteKind(message);
  if (note) return <CoachCard key={index} kind={note} text={String(message.content ?? '')} />;

  const calls: any[] = message.toolCalls ?? [];
  const results = new Map<string, string>();
  for (const other of messages) if (other.role === 'tool') results.set(other.toolCallId, String(other.content ?? ''));
  const hasText = typeof message.content === 'string' && message.content.trim() !== '';
  const pending = calls.filter((call) => !results.has(call.id));
  const working = inProgress && pending.length > 0;

  return (
    <>
      {(hasText || (!calls.length && inProgress && isCurrentMessage)) && (
        <Assistant
          key={index}
          data-message-role="assistant"
          subComponent={message.generativeUI?.()}
          rawData={message}
          message={message}
          messages={messages}
          isLoading={inProgress && isCurrentMessage && !message.content}
          isGenerating={inProgress && isCurrentMessage && !!message.content}
          isCurrentMessage={isCurrentMessage}
          // CopilotKit's regenerate only trims the chat; Pi would still see the old reply. This button retries
          // on a Pi branch instead. Thumbs up and down are left out: they recorded nothing.
          onRegenerate={() => queueing.retry?.()}
          onCopy={props.onCopy}
          feedback={props.messageFeedback?.[message.id] || null}
          markdownTagRenderers={renderers}
          ImageRenderer={Images}
        />
      )}
      {prefs.tools && calls.length > 0 && (
        <div className="tool-calls">
          {calls.map((call) => (
            <ToolCall key={call.id} call={call} result={results.get(call.id)} running={inProgress} />
          ))}
        </div>
      )}
      {/* With tool calls hidden, a call the coach paused still shows, so the owner sees what steered the agent. */}
      {!prefs.tools &&
        calls
          .filter((call) => isCoachResult(results.get(call.id)))
          .map((call) => <CoachCard key={call.id} kind="coach" text={results.get(call.id)!} paused />)}
      {!prefs.tools && working && <p className="tool-working">Running {pending.map((call) => call.function?.name).join(', ')}…</p>}
    </>
  );
}

/** Model and thinking level for this device's next runs. Empty values use the Pi defaults. */

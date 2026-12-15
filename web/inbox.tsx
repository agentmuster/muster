import {useState} from 'react';

// The Inbox tab: messages from module feeds, such as Teams, grouped by the model into requests (what someone
// needs the owner to do or answer). Messages that ask for nothing are kept in a collapsed list.

export type InboxItem = {
  key: string;
  module: string;
  source: string;
  id: string;
  title: string;
  text: string;
  author?: string;
  time: string;
  url?: string;
  place?: string;
  context?: string;
  read: boolean;
  thread?: string;
  /** Pictures in the message, such as pasted screenshots, as links to saved uploads. */
  images?: string[];
};
export type InboxRequest = {
  id: string;
  title: string;
  summary: string;
  people: string[];
  items: string[];
  priority: 'high' | 'normal' | 'low';
  kind: string;
  status: 'open' | 'done';
  thread?: string;
  /** Still being debated: no agent starts on it until someone decides or the owner starts it. */
  stage?: 'forming';
  /** Why the latest messages joined it. */
  reason?: string;
  states?: Record<string, 'decided' | 'detail' | 'discussion'>;
  /** What the request's thread is doing: running, waiting on the owner, or idle. */
  threadState?: {state: 'running' | 'waiting' | 'idle'; label?: string; empty?: boolean};
  latest: number;
  unread: boolean;
};
export type InboxFeed = {key: string; title: string; every: number; lastAt?: number; ok?: boolean; error?: string; running?: boolean};
export type InboxData = {
  items: InboxItem[];
  unread: number;
  feeds: InboxFeed[];
  requests: InboxRequest[];
  pending: number;
  ignored: string[];
  triage: {running: boolean; lastAt?: number; ok?: boolean; error?: string};
  /** The server does not group messages yet (it has not restarted since the update). */
  legacy?: boolean;
  /** Lessons learned from the owner's messages that they haven't looked at yet. */
  lessonsFresh?: number;
  /** The Inbox automation's name, when one is on. */
  automation?: string;
};

/** Fills in fields an older server leaves out, so the page works across a server update. */
export const fillInbox = (data: any): InboxData => ({
  items: [],
  unread: 0,
  feeds: [],
  requests: [],
  pending: 0,
  ignored: [],
  ...data,
  triage: {running: false, ...(data?.triage ?? {})},
  legacy: !data?.triage,
});

/** Open requests with something unread: the number on the Inbox tab. */
export const newRequests = (data: InboxData | null) => data?.requests.filter((r) => r.status === 'open' && r.unread).length ?? 0;

const when = (time: string | number) => {
  const at = typeof time === 'number' ? time : Date.parse(time);
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(at).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
};
const quote = (text: string) =>
  text
    .split('\n')
    .map((line) => '> ' + line)
    .join('\n');
const where = (item: InboxItem) => (item.place && item.place !== 'Direct message' ? item.place : 'direct message');

/** What goes in the message box when a session starts from a request: the ask, then the messages behind it. */
/** The pictures of a request's messages, to attach when a session starts from it. */
export const requestImages = (messages: InboxItem[]) => [...new Set(messages.flatMap((item) => item.images ?? []))];

export function requestPrefill(request: InboxRequest, messages: InboxItem[]) {
  const source = messages[0]?.source ?? 'Inbox';
  const lines = [`Request from ${request.people.join(', ') || 'a colleague'} via ${source}: ${request.title}`];
  if (request.summary) lines.push('', request.summary);
  lines.push('', 'Messages:');
  for (const item of messages) {
    lines.push('', `${item.author ?? 'Someone'} (${where(item)}, ${new Date(item.time).toLocaleString()}):`, quote(item.text));
  }
  const links = [...new Set(messages.map((item) => item.url).filter((url): url is string => !!url))];
  if (links.length) lines.push('', 'Links:', ...links);
  lines.push('', '');
  return lines.join('\n');
}

const STATE_LABEL = {decided: 'Decided', detail: 'Detail', discussion: 'Discussion'};

function Message({item, promote, state}: {item: InboxItem; promote?: () => void; state?: keyof typeof STATE_LABEL}) {
  return (
    <li className="inbox-message">
      <span className="inbox-meta">
        <strong>{item.author ?? 'Someone'}</strong>
        <span>{where(item)}</span>
        {state && (
          <span
            className={'message-state ' + state}
            title={state === 'discussion' ? 'Held back from the agent until it is decided' : undefined}
          >
            {STATE_LABEL[state]}
          </span>
        )}
        <span className="inbox-time">{when(item.time)}</span>
        {item.url && (
          <a href={item.url} target="_blank" rel="noopener" title={`Open in ${item.source}`}>
            ↗
          </a>
        )}
      </span>
      <span className="inbox-text">{item.text}</span>
      {!!item.images?.length && (
        <span className="inbox-images">
          {item.images.map((src) => (
            <a key={src} href={src} target="_blank" rel="noopener" title="Open the image">
              <img src={src} alt="Image in the message" loading="lazy" />
            </a>
          ))}
        </span>
      )}
      {promote && (
        <button className="quiet inbox-promote" onClick={promote} title="Group this message into a request">
          Make request
        </button>
      )}
    </li>
  );
}

export function InboxList(props: {
  data: InboxData | null;
  /** The desktop list can display a single request in the inspector. */
  sample?: boolean;
  detail?: string;
  inspect?: (id: string) => void;
  refresh: () => void;
  regroup: () => void;
  markRequest: (id: string, change: {status?: 'open' | 'done'}) => void;
  /** Moves a set-aside message into a request. */
  promote?: (key: string) => void;
  start: (request: InboxRequest, messages: InboxItem[], mode?: 'prepare' | 'act') => Promise<void>;
  /** Hands a request with no thread to the Inbox automation. */
  automate?: (request: InboxRequest) => Promise<void>;
  /** prefill: the request, for a linked thread that has no messages yet. */
  openThread: (id: string, prefill?: string, images?: string[]) => void;
  openLearnings?: () => void;
}) {
  const {data} = props;
  const [open, setOpen] = useState('');
  const [starting, setStarting] = useState('');
  const [showDone, setShowDone] = useState(false);
  if (!data) return <p className="muted">Loading…</p>;
  const items = new Map(data.items.map((item) => [item.key, item]));
  const checking = data.feeds.some((feed) => feed.running);
  const failed = data.feeds.filter((feed) => feed.ok === false && feed.error);
  const last = Math.max(0, ...data.feeds.map((feed) => feed.lastAt ?? 0));
  const requests = data.requests.filter((request) =>
    props.detail ? request.id === props.detail : showDone ? request.status === 'done' : request.status === 'open',
  );
  const doneCount = data.requests.filter((request) => request.status === 'done').length;
  const ignored = data.ignored.map((key) => items.get(key)).filter((item): item is InboxItem => !!item);
  const status = data.triage.running
    ? 'Grouping new messages…'
    : checking
      ? 'Checking…'
      : last
        ? `Checked ${when(last)}`
        : 'Not checked yet';
  return (
    <div className="inbox">
      {!props.detail && (
        <>
          <div className="inbox-bar">
            <small className="muted">{status}</small>
            <button className="quiet" disabled={checking || data.triage.running} onClick={props.refresh}>
              Refresh
            </button>
            {(doneCount > 0 || showDone) && (
              <button className={'quiet' + (showDone ? ' on' : '')} aria-pressed={showDone} onClick={() => setShowDone((value) => !value)}>
                Done {doneCount}
              </button>
            )}
          </div>
          {failed.map((feed) => (
            <p key={feed.key} className="inbox-error">
              {feed.title}: {feed.error}
            </p>
          ))}
          {!!data.lessonsFresh && props.openLearnings && (
            <button className="lessons-digest" onClick={props.openLearnings}>
              <strong>
                {data.lessonsFresh} new {data.lessonsFresh === 1 ? 'lesson' : 'lessons'} learned from your messages
              </strong>
              <span>Review</span>
            </button>
          )}
          {data.triage.ok === false && data.pending > 0 && !data.triage.running && (
            <p className="inbox-error">
              Grouping failed: {data.triage.error}{' '}
              <button className="quiet" onClick={props.regroup}>
                Try again
              </button>
            </p>
          )}
          {data.pending > 0 && (
            <p className="muted inbox-pending">
              {data.pending} new {data.pending === 1 ? 'message' : 'messages'} {data.triage.running ? 'being grouped…' : 'not grouped yet.'}
            </p>
          )}
          {data.legacy && (
            <>
              <p className="muted inbox-pending">Grouping into requests starts after Muster restarts. Until then, the messages:</p>
              <ul className="inbox-messages">
                {data.items.slice(0, 60).map((item) => (
                  <Message key={item.key} item={item} />
                ))}
              </ul>
            </>
          )}
          {!data.legacy && !requests.length && (
            <p className="muted">
              {showDone
                ? 'No finished requests.'
                : checking || !last
                  ? 'Looking for messages…'
                  : 'Nothing anyone needs from you right now.'}
            </p>
          )}
        </>
      )}
      {props.detail && !requests.length && <p role="status">This request is no longer in the Inbox.</p>}
      {requests.map((request) => {
        const messages = request.items
          .map((key) => items.get(key))
          .filter((item): item is InboxItem => !!item)
          .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
        const expanded = !!props.detail || open === request.id;
        const latest = messages.at(-1);
        return (
          <article
            key={request.id}
            className={
              'inbox-item request ' +
              request.priority +
              (request.unread && request.status === 'open' ? ' unread' : '') +
              (request.status === 'done' ? ' done' : '')
            }
          >
            <span className="inbox-meta">
              {request.priority === 'high' && <span className="priority">Urgent</span>}
              {request.stage === 'forming' && request.status === 'open' ? (
                <span className="forming" title="People are still discussing this. No agent starts until someone decides, or you start it.">
                  Being discussed
                </span>
              ) : (
                <span className="kind">{request.kind}</span>
              )}
              <span className="people">{request.people.join(', ')}</span>
              <span className="inbox-time">{when(request.latest)}</span>
            </span>
            <strong className="request-title">
              {request.unread && request.status === 'open' && <i className="inbox-dot" aria-label="New" />}
              {request.title}
            </strong>
            {request.summary && <p className="request-summary">{request.summary}</p>}
            {request.reason && <p className="request-reason">{request.reason}</p>}
            {!props.detail && (
              <button
                className="quiet request-toggle"
                aria-expanded={props.inspect ? undefined : expanded}
                onClick={() => (props.inspect ? props.inspect(request.id) : setOpen(expanded ? '' : request.id))}
              >
                {messages.length} {messages.length === 1 ? 'message' : 'messages'} {props.inspect ? '→' : expanded ? '▴' : '▾'}
              </button>
            )}
            {expanded && (
              <ul className="inbox-messages">
                {messages.map((item) => (
                  <Message key={item.key} item={item} state={request.states?.[item.key]} />
                ))}
              </ul>
            )}
            {!props.inspect && (
              <div className="inbox-actions">
                {request.thread ? (
                  <>
                    <button
                      className="quiet"
                      onClick={() =>
                        request.threadState?.empty
                          ? props.openThread(request.thread!, requestPrefill(request, messages), requestImages(messages))
                          : props.openThread(request.thread!)
                      }
                    >
                      Open session
                    </button>
                    {request.threadState && request.threadState.state !== 'idle' && (
                      <span className={'request-thread-state ' + request.threadState.state} title={request.threadState.label}>
                        {request.threadState.state === 'running' ? 'Agent working' : request.threadState.label}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    {data.automation && props.automate && request.status === 'open' && (
                      <button
                        className="primary"
                        disabled={!!starting}
                        title={`Start the automation “${data.automation}” on this request`}
                        onClick={async () => {
                          setStarting(request.id + ':auto');
                          try {
                            await props.automate!(request);
                          } finally {
                            setStarting('');
                          }
                        }}
                      >
                        {starting === request.id + ':auto' ? 'Handing over…' : 'Hand to automation'}
                      </button>
                    )}
                    <button
                      className={data.automation && props.automate && request.status === 'open' ? 'quiet' : 'primary'}
                      disabled={!!starting}
                      onClick={async () => {
                        setStarting(request.id);
                        try {
                          await props.start(request, messages);
                        } finally {
                          setStarting('');
                        }
                      }}
                    >
                      {starting === request.id ? 'Starting…' : 'Prepare'}
                    </button>
                    <button
                      disabled={!!starting}
                      onClick={async () => {
                        setStarting(request.id);
                        try {
                          await props.start(request, messages, 'act');
                        } finally {
                          setStarting('');
                        }
                      }}
                    >
                      Act
                    </button>
                    <small>Both open an editable draft. Instructions guide the agent and do not restrict system access.</small>
                  </>
                )}
                {latest?.url && (
                  <a className="button-link" href={latest.url} target="_blank" rel="noopener" title={`Open in ${latest.source}`}>
                    {latest.source} ↗
                  </a>
                )}
                <button
                  className="icon-button inbox-read"
                  title={request.status === 'done' ? 'Reopen' : 'Done'}
                  aria-label={request.status === 'done' ? 'Reopen' : 'Mark done'}
                  onClick={() => props.markRequest(request.id, {status: request.status === 'done' ? 'open' : 'done'})}
                >
                  {request.status === 'done' ? '↺' : '✓'}
                </button>
              </div>
            )}
          </article>
        );
      })}
      {!props.detail && ignored.length > 0 && !showDone && (
        <details className="inbox-other">
          <summary>
            Other messages {ignored.length} <small>thanks, updates, FYIs</small>
          </summary>
          <ul className="inbox-messages">
            {ignored.slice(0, 60).map((item) => (
              <Message key={item.key} item={item} promote={props.promote ? () => props.promote!(item.key) : undefined} />
            ))}
          </ul>
        </details>
      )}
      {!props.detail && (
        <small className="muted inbox-note">
          {props.sample
            ? 'Fictional messages grouped locally for this demo.'
            : 'Messages are sent to your default Pi model to group them into requests.'}
        </small>
      )}
    </div>
  );
}

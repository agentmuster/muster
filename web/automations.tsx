import {useEffect, useState} from 'react';
import {Modal} from './modules';

// Automations: work that starts on a schedule or when something arrives (an Inbox request, an FA ticket), each run
// in a thread like any other.

type Api = (url: string, body?: unknown) => Promise<any>;
type Trigger =
  | {kind: 'every'; minutes: number}
  | {kind: 'daily'; at: string; weekdays?: boolean}
  | {kind: 'request'; contains?: string; highOnly?: boolean}
  | {kind: 'item'; module: string; feed?: string; contains?: string};
type Automation = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  prompt: string;
  cwd: string;
  threads: 'new' | 'same' | 'item';
  autonomy: 'prepare' | 'act';
  until?: string;
  maxRuns: number;
  lastRun?: number;
  lastThread?: string;
  lastError?: string;
};
type Feed = {module: string; feed: string; title: string};

const ago = (ms: number) => {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
};

function describe(trigger: Trigger, feeds: Feed[]) {
  switch (trigger.kind) {
    case 'every':
      return trigger.minutes % 60 === 0 ? `Every ${trigger.minutes / 60} h` : `Every ${trigger.minutes} min`;
    case 'daily':
      return `${trigger.weekdays ? 'Weekdays' : 'Daily'} at ${trigger.at}`;
    case 'request':
      return `New ${trigger.highOnly ? 'urgent ' : ''}Inbox request${trigger.contains ? ` mentioning “${trigger.contains}”` : ''}`;
    case 'item': {
      const feed = feeds.find(entry => entry.module === trigger.module && (!trigger.feed || entry.feed === trigger.feed));
      return `New item from ${feed?.title ?? trigger.module}${trigger.contains ? ` mentioning “${trigger.contains}”` : ''}`;
    }
  }
}

const blank = (cwd: string) => ({
  id: '',
  name: '',
  prompt: '',
  cwd,
  kind: 'daily' as Trigger['kind'],
  minutes: 60,
  at: '09:00',
  weekdays: true,
  contains: '',
  highOnly: false,
  feed: '',
  threads: 'new' as Automation['threads'],
  autonomy: 'act' as Automation['autonomy'],
  until: '',
  maxRuns: 10,
});
type Form = ReturnType<typeof blank>;

export function AutomationsPanel(props: {api: Api; close: () => void; openThread: (id: string) => void}) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [defaultCwd, setDefaultCwd] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const load = () =>
    props
      .api('/automations')
      .then(data => {
        setList(data.automations);
        setFeeds(data.feeds ?? []);
        setDefaultCwd(data.defaultCwd ?? '');
      })
      .catch(e => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  const edit = (a: Automation) => {
    const t = a.trigger;
    setForm({
      ...blank(a.cwd),
      id: a.id,
      name: a.name,
      prompt: a.prompt,
      kind: t.kind,
      minutes: t.kind === 'every' ? t.minutes : 60,
      at: t.kind === 'daily' ? t.at : '09:00',
      weekdays: t.kind === 'daily' ? !!t.weekdays : true,
      contains: t.kind === 'request' || t.kind === 'item' ? t.contains ?? '' : '',
      highOnly: t.kind === 'request' ? !!t.highOnly : false,
      feed: t.kind === 'item' ? `${t.module}:${t.feed ?? ''}` : '',
      threads: a.threads,
      autonomy: a.autonomy,
      until: a.until ?? '',
      maxRuns: a.maxRuns,
    });
  };
  const save = async () => {
    if (!form) return;
    const [module, feed] = form.feed.split(':');
    const trigger =
      form.kind === 'every'
        ? {kind: 'every', minutes: form.minutes}
        : form.kind === 'daily'
          ? {kind: 'daily', at: form.at, weekdays: form.weekdays}
          : form.kind === 'request'
            ? {kind: 'request', contains: form.contains, highOnly: form.highOnly}
            : {kind: 'item', module, feed, contains: form.contains};
    try {
      const data = await props.api('/automations', {
        id: form.id || undefined,
        name: form.name,
        prompt: form.prompt,
        cwd: form.cwd,
        trigger,
        threads: form.threads,
        autonomy: form.autonomy,
        until: form.until,
        maxRuns: form.maxRuns,
        enabled: list?.find(a => a.id === form.id)?.enabled ?? true,
      });
      setList(data.automations);
      setForm(null);
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  };
  const toggle = async (a: Automation) => {
    try {
      const data = await props.api('/automations', {...a, enabled: !a.enabled});
      setList(data.automations);
    } catch (e: any) {
      setError(e.message);
    }
  };
  const run = async (a: Automation) => {
    try {
      const data = await props.api(`/automations/${a.id}/run`, {});
      setList(data.automations);
      if (data.thread) props.openThread(data.thread);
    } catch (e: any) {
      setError(e.message);
    }
  };
  const remove = async (a: Automation) => {
    if (!confirm(`Delete the automation “${a.name}”? Its threads stay.`)) return;
    setList((await props.api(`/automations/${a.id}/delete`, {})).automations);
  };

  const set = (change: Partial<Form>) => setForm(current => (current ? {...current, ...change} : current));
  const scheduled = form && (form.kind === 'every' || form.kind === 'daily');

  return (
    <Modal title="Automations" close={props.close} wide>
      {error && <p className="run-error">{error}</p>}
      {form ? (
        <div className="automation-form">
          <label className="lesson-field">
            <span>Name</span>
            <input value={form.name} onChange={e => set({name: e.target.value})} placeholder="e.g. FA tickets assigned to me" />
          </label>
          <label className="lesson-field">
            <span>What the agent should do</span>
            <textarea
              rows={4}
              value={form.prompt}
              onChange={e => set({prompt: e.target.value})}
              placeholder="e.g. Read the ticket with the servis CLI, find the cause, fix it on a branch and open a PR to staging_ai."
            />
          </label>
          <label className="lesson-field">
            <span>Folder</span>
            <input value={form.cwd} onChange={e => set({cwd: e.target.value})} />
          </label>
          <label className="lesson-field">
            <span>When</span>
            <select value={form.kind} onChange={e => set({kind: e.target.value as Trigger['kind'], threads: e.target.value === 'request' || e.target.value === 'item' ? 'item' : 'new'})}>
              <option value="daily">Every day at a time</option>
              <option value="every">Every few minutes or hours</option>
              <option value="request">When a new Inbox request arrives</option>
              <option value="item" disabled={!feeds.length}>
                When a new item arrives from a feed{feeds.length ? '' : ' (no feeds yet)'}
              </option>
            </select>
          </label>
          {form.kind === 'daily' && (
            <div className="automation-row">
              <input type="time" value={form.at} onChange={e => set({at: e.target.value})} aria-label="Time" />
              <label className="check">
                <input type="checkbox" checked={form.weekdays} onChange={e => set({weekdays: e.target.checked})} /> Weekdays only
              </label>
            </div>
          )}
          {form.kind === 'every' && (
            <div className="automation-row">
              Every
              <input type="number" min={5} value={form.minutes} onChange={e => set({minutes: Number(e.target.value)})} aria-label="Minutes" />
              minutes
            </div>
          )}
          {form.kind === 'item' && (
            <label className="lesson-field">
              <span>Feed</span>
              <select value={form.feed} onChange={e => set({feed: e.target.value})}>
                <option value="">Choose…</option>
                {feeds.map(feed => (
                  <option key={feed.module + feed.feed} value={`${feed.module}:${feed.feed}`}>
                    {feed.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(form.kind === 'request' || form.kind === 'item') && (
            <div className="automation-row">
              <input value={form.contains} onChange={e => set({contains: e.target.value})} placeholder="Only when it mentions… (optional)" />
              {form.kind === 'request' && (
                <label className="check">
                  <input type="checkbox" checked={form.highOnly} onChange={e => set({highOnly: e.target.checked})} /> Urgent only
                </label>
              )}
            </div>
          )}
          <label className="lesson-field">
            <span>Threads</span>
            <select value={form.threads} onChange={e => set({threads: e.target.value as Automation['threads']})}>
              <option value="new">A new thread for each run</option>
              <option value="same">One thread for every run</option>
              {!scheduled && <option value="item">One thread per request or item, with its follow-ups</option>}
            </select>
          </label>
          <fieldset className="automation-autonomy">
            <legend>The agent may</legend>
            <label className="check">
              <input type="radio" checked={form.autonomy === 'act'} onChange={() => set({autonomy: 'act'})} /> Act: change code on a branch, commit, open a PR. Never merge, deploy or message people.
            </label>
            <label className="check">
              <input type="radio" checked={form.autonomy === 'prepare'} onChange={() => set({autonomy: 'prepare'})} /> Prepare only: investigate and draft, no changes.
            </label>
          </fieldset>
          <label className="lesson-field">
            <span>Keep going until (optional)</span>
            <input value={form.until} onChange={e => set({until: e.target.value})} placeholder="e.g. a PR is open and its tests pass" />
          </label>
          {form.until && (
            <div className="automation-row">
              At most
              <input type="number" min={1} max={50} value={form.maxRuns} onChange={e => set({maxRuns: Number(e.target.value)})} aria-label="Most runs" />
              runs per thread
            </div>
          )}
          <div className="lesson-actions">
            <button onClick={() => setForm(null)}>Cancel</button>
            <button className="primary" onClick={() => void save()} disabled={!form.prompt.trim() || (form.kind === 'item' && !form.feed)}>
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="muted">
            Work that starts on a schedule or when something arrives. Each run is a thread like any other, and it shows as waiting
            when it needs you.
          </p>
          <button className="primary" onClick={() => setForm(blank(defaultCwd))}>
            New automation
          </button>
          {!list ? (
            <p className="muted">Loading…</p>
          ) : !list.length ? (
            <p className="muted">No automations yet.</p>
          ) : (
            <ul className="lesson-list">
              {list.map(a => (
                <li key={a.id} className={'lesson-card' + (a.enabled ? '' : ' retired')}>
                  <div className="lesson-tags">
                    <span className="lesson-tag">{describe(a.trigger, feeds)}</span>
                    <span className="lesson-tag">{a.autonomy === 'act' ? 'Acts' : 'Prepares'}</span>
                    {a.until && <span className="lesson-tag">Until: {a.until.slice(0, 40)}</span>}
                    {!a.enabled && <span className="lesson-tag">Off</span>}
                  </div>
                  <strong className="lesson-rule">{a.name}</strong>
                  <p className="lesson-why">{a.prompt.slice(0, 160)}</p>
                  {a.lastRun && (
                    <p className="lesson-why">
                      Last ran {ago(a.lastRun)}
                      {a.lastThread && (
                        <>
                          {' · '}
                          <button className="quiet inline-link" onClick={() => props.openThread(a.lastThread!)}>
                            open thread
                          </button>
                        </>
                      )}
                      {a.lastError && <span className="run-error"> · {a.lastError}</span>}
                    </p>
                  )}
                  <div className="lesson-actions">
                    <button className="primary" onClick={() => void run(a)}>
                      Run now
                    </button>
                    <button onClick={() => edit(a)}>Edit</button>
                    <button onClick={() => void toggle(a)}>{a.enabled ? 'Turn off' : 'Turn on'}</button>
                    <button className="quiet" onClick={() => void remove(a)}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}

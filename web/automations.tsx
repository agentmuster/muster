import {useEffect, useState} from 'react';
import {Modal} from './modules';

// Automations: work that starts on a schedule, or when the Inbox finds new work in the owner's messages. Each run is
// a thread like any other.

type Api = (url: string, body?: unknown) => Promise<any>;
import {portableTemplate, recipes, readTemplate, type Trigger, type Recipe} from '../shared/automation-template';
type Automation = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  prompt: string;
  cwd: string;
  autonomy: 'prepare' | 'act';
  until?: string;
  maxRuns: number;
  lastRun?: number;
  lastThread?: string;
  lastError?: string;
};

const ago = (ms: number) => {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
};

function describe(trigger: Trigger) {
  switch (trigger.kind) {
    case 'every':
      return trigger.minutes % 60 === 0 ? `Every ${trigger.minutes / 60} h` : `Every ${trigger.minutes} min`;
    case 'daily':
      return `${trigger.weekdays ? 'Weekdays' : 'Daily'} at ${trigger.at}`;
    case 'request':
      return 'New work in the Inbox';
  }
}

const blank = (cwd: string) => ({
  id: '',
  name: '',
  prompt: '',
  cwd,
  kind: 'request' as Trigger['kind'],
  minutes: 60,
  at: '09:00',
  weekdays: true,
  autonomy: 'prepare' as Automation['autonomy'],
  until: '',
  maxRuns: 10,
});
type Form = ReturnType<typeof blank>;

export function AutomationsPanel(props: {api: Api; close: () => void; openThread: (id: string) => void}) {
  const [sharing, share] = useState<Automation | null>(null);
  const [recipe, choose] = useState<Recipe>('summary');
  const [saving, setSaving] = useState(false);
  const [list, setList] = useState<Automation[] | null>(null);
  const [defaultCwd, setDefaultCwd] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const load = () =>
    props
      .api('/automations')
      .then((data) => {
        setList(data.automations);
        setDefaultCwd(data.defaultCwd ?? '');
      })
      .catch((e) => setError(e.message));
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
      autonomy: a.autonomy,
      until: a.until ?? '',
      maxRuns: a.maxRuns,
    });
  };
  const save = async () => {
    if (!form || saving) return;
    setSaving(true);
    const trigger =
      form.kind === 'every'
        ? {kind: 'every', minutes: form.minutes}
        : form.kind === 'daily'
          ? {kind: 'daily', at: form.at, weekdays: form.weekdays}
          : {kind: 'request'};
    try {
      const data = await props.api('/automations', {
        id: form.id || undefined,
        name: form.name,
        prompt: form.prompt,
        cwd: form.cwd,
        trigger,
        autonomy: form.autonomy,
        until: form.until,
        maxRuns: form.maxRuns,
        enabled: list?.find((a) => a.id === form.id)?.enabled ?? false,
      });
      setList(data.automations);
      setForm(null);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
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
    try {
      setList((await props.api(`/automations/${a.id}/delete`, {})).automations);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const set = (change: Partial<Form>) => setForm((current) => (current ? {...current, ...change} : current));
  const inboxTaken = !!list?.some((a) => a.trigger.kind === 'request' && a.id !== form?.id);

  return (
    <Modal title="Automations" close={props.close} wide>
      {error && <p className="run-error">{error}</p>}
      {form ? (
        <div className="automation-form">
          {!form.id && (
            <p className="muted">
              Check the prompt, schedule and local folder. New drafts stay off until you turn them on. Inbox triggers use the feeds
              configured in Modules.
            </p>
          )}
          <label className="lesson-field">
            <span>Name</span>
            <input value={form.name} onChange={(e) => set({name: e.target.value})} placeholder="e.g. FA tickets assigned to me" />
          </label>
          <label className="lesson-field">
            <span>What the agent should do</span>
            <textarea
              rows={4}
              value={form.prompt}
              onChange={(e) => set({prompt: e.target.value})}
              placeholder="e.g. Read the ticket with the servis CLI, find the cause, fix it on a branch and open a PR to staging_ai."
            />
          </label>
          <label className="lesson-field">
            <span>Folder</span>
            <input value={form.cwd} onChange={(e) => set({cwd: e.target.value})} />
          </label>
          <label className="lesson-field">
            <span>When</span>
            <select value={form.kind} onChange={(e) => set({kind: e.target.value as Trigger['kind']})}>
              <option value="request" disabled={inboxTaken}>
                When new work arrives in the Inbox{inboxTaken ? ' (you have one already)' : ''}
              </option>
              <option value="daily">Every day at a time</option>
              <option value="every">Every few minutes or hours</option>
            </select>
          </label>
          <p className="muted automation-hint">
            {form.kind === 'request'
              ? 'Muster reads every message sent to you in whole conversations. New work gets its own thread. A reply about work an agent is already doing goes into that thread. Thanks and FYIs start nothing.'
              : 'Each run starts a new thread.'}
          </p>
          {form.kind === 'daily' && (
            <div className="automation-row">
              <input type="time" value={form.at} onChange={(e) => set({at: e.target.value})} aria-label="Time" />
              <label className="check">
                <input type="checkbox" checked={form.weekdays} onChange={(e) => set({weekdays: e.target.checked})} /> Weekdays only
              </label>
            </div>
          )}
          {form.kind === 'every' && (
            <div className="automation-row">
              Every
              <input
                type="number"
                min={5}
                value={form.minutes}
                onChange={(e) => set({minutes: Number(e.target.value)})}
                aria-label="Minutes"
              />
              minutes
            </div>
          )}
          <fieldset className="automation-autonomy">
            <legend>The agent may</legend>
            <label className="check">
              <input type="radio" checked={form.autonomy === 'act'} onChange={() => set({autonomy: 'act'})} /> Act: change code on a branch,
              commit, open a PR. Never merge, deploy or message people.
            </label>
            <label className="check">
              <input type="radio" checked={form.autonomy === 'prepare'} onChange={() => set({autonomy: 'prepare'})} /> Prepare only:
              investigate and draft, no changes.
            </label>
          </fieldset>
          <label className="lesson-field">
            <span>Keep going until (optional)</span>
            <input value={form.until} onChange={(e) => set({until: e.target.value})} placeholder="e.g. a PR is open and its tests pass" />
          </label>
          {form.until && (
            <div className="automation-row">
              At most
              <input
                type="number"
                min={1}
                max={50}
                value={form.maxRuns}
                onChange={(e) => set({maxRuns: Number(e.target.value)})}
                aria-label="Most runs"
              />
              runs per thread
            </div>
          )}
          <div className="lesson-actions">
            <button onClick={() => setForm(null)}>Cancel</button>
            <button
              className="primary"
              onClick={() => void save()}
              disabled={saving || !form.prompt.trim() || (form.kind === 'request' && inboxTaken)}
            >
              {form.id ? 'Save' : 'Save disabled draft'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="muted">
            Work that starts on a schedule, or when new work arrives in the Inbox. Each run is a thread like any other, and it shows as
            waiting when it needs you.
          </p>
          <button className="primary" onClick={() => setForm(blank(defaultCwd))}>
            New automation
          </button>
          <button
            onClick={() =>
              edit({
                ...readTemplate(JSON.stringify(portableTemplate({kind: 'daily', at: '09:00', weekdays: true}, 'summary'))),
                cwd: defaultCwd,
                id: '',
              })
            }
          >
            Weekday summary
          </button>
          <label className="lesson-field">
            Import template
            <input
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  if (file.size > 4096) throw Error('Template too large.');
                  const imported = readTemplate(await file.text());
                  edit({...imported, id: '', cwd: defaultCwd});
                  setError('');
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            />
          </label>
          {sharing && (
            <section className="lesson-card">
              <strong>Share a portable version · {describe(sharing.trigger)}</strong>
              <p>
                Only the schedule and a standard prompt are exported. Local prompt text, names, identifiers, folders and credentials stay
                here.
              </p>
              <select aria-label="Portable prompt" value={recipe} onChange={(e) => choose(e.target.value as Recipe)}>
                {Object.entries(recipes).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value.name}
                  </option>
                ))}
              </select>
              <p>{recipes[recipe].prompt}</p>
              <button
                onClick={() => {
                  try {
                    const blob = new Blob([JSON.stringify(portableTemplate(sharing.trigger, recipe), null, 2)], {type: 'application/json'});
                    const a = document.createElement('a');
                    a.download = 'muster-template.json';
                    a.href = URL.createObjectURL(blob);
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                    share(null);
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                Download template
              </button>
              <button onClick={() => share(null)}>Cancel</button>
            </section>
          )}
          {!list ? (
            <p className="muted">Loading…</p>
          ) : !list.length ? (
            <p className="muted">No automations yet.</p>
          ) : (
            <ul className="lesson-list">
              {list.map((a) => (
                <li key={a.id} className={'lesson-card' + (a.enabled ? '' : ' retired')}>
                  <div className="lesson-tags">
                    <span className="lesson-tag">{describe(a.trigger)}</span>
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
                    {a.trigger.kind !== 'request' && (
                      <button className="primary" onClick={() => void run(a)}>
                        Run now
                      </button>
                    )}
                    <button onClick={() => edit(a)}>Edit</button>
                    <button
                      onClick={() => {
                        choose(a.trigger.kind === 'request' ? 'request' : 'summary');
                        share(a);
                      }}
                    >
                      Export template
                    </button>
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

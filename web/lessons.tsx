import {useEffect, useState} from 'react';
import {Modal} from './modules';

// Learnings: lessons Muster learned from how the owner steers agents. They apply as soon as they're learned; here the
// owner reviews them, edits the wording or the trigger, retires what's wrong, and adds their own.

type Api = (url: string, body?: unknown) => Promise<any>;
type Evidence = {session: string; engine: string; title: string; quote: string; at: number};
export type Lesson = {
  id: string;
  rule: string;
  why: string;
  how: string;
  scope: string;
  evidence: Evidence[];
  status: 'new' | 'kept' | 'retired';
  owner?: boolean;
  updated: number;
  fired?: number;
  /** How the coach's notes based on this lesson landed in the last 30 days. */
  coached?: {coached: number; followed: number; ignored: number; overridden: number};
  attention?: {reason: string; at: number};
  /** The project or folder the lesson applies in, by name. */
  scopeName?: string;
};
export type LessonsData = {
  lessons: Lesson[];
  fresh: number;
  running: boolean;
  progress?: {done: number; total: number; messages: number; left: number};
  lastRun?: number;
  ok?: boolean;
  error?: string;
  learned?: number;
  /** Whether the owner agreed to learning from their sessions; 'ask' until they answer. */
  learning?: 'on' | 'off' | 'ask';
  /** The model learning runs on. */
  model?: string;
};

/**
 * The first-run question on the home screen, once the first index is done: learning sends the owner's messages to
 * their model's provider, so it waits for a yes.
 */
export function LearnOffer(props: {api: Api; sessions: number; openLearnings: () => void}) {
  const [data, setData] = useState<LessonsData | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const load = () => props.api('/lessons').then(setData).catch(e => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!data?.running) return;
    const timer = window.setTimeout(() => void load(), 4000);
    return () => window.clearTimeout(timer);
  }, [data]);
  const [asked, setAsked] = useState(false);
  if (hidden || !data || (data.learning !== 'ask' && !asked)) return null;
  const answer = (on: boolean) => {
    setAsked(on);
    if (!on) setHidden(true);
    void props.api('/lessons/learning', {on, days: 30}).then(setData).catch(e => setError(e.message));
  };
  const active = data.lessons.filter(lesson => lesson.status !== 'retired').length;
  return (
    <section className="learn-offer" aria-live="polite">
      {!asked ? (
        <>
          <strong>Learn from your sessions?</strong>
          <p>
            Muster indexed {props.sessions} sessions. It can read the messages you sent agents in the last 30 days, turn your corrections
            into lessons that every Muster agent follows, then check new messages once a day. The messages are sent to{' '}
            {data.model ? <code>{data.model}</code> : 'your default Pi model'}. Edit or retire lessons, or turn this off, in Learnings. Coach is separate. When enabled it sends live activity to its selected model to flag mistakes.
          </p>
          <div className="learn-offer-buttons">
            <button className="primary" onClick={() => answer(true)}>
              Learn from the last 30 days
            </button>
            <button className="quiet" onClick={() => answer(false)}>
              Not now
            </button>
          </div>
        </>
      ) : data.running ? (
        <p>
          <i className="dot busy" />{' '}
          {data.progress?.total
            ? `Reading ${data.progress.messages} of your messages: part ${Math.min(data.progress.done + 1, data.progress.total)} of ${data.progress.total}…`
            : 'Reading your messages…'}
        </p>
      ) : data.ok === false ? (
        <p className="run-error">Learning failed: {data.error || 'no reason given'}. Check that Pi has a working default model, then press Learn now in Learnings.</p>
      ) : (
        <>
          <p>
            {active ? `Learned ${active} ${active === 1 ? 'lesson' : 'lessons'} from your sessions.` : 'Nothing to learn from the last 30 days yet.'} New
            messages are read once a day.
          </p>
          <div className="learn-offer-buttons">
            {active > 0 && (
              <button className="primary" onClick={() => props.openLearnings()}>
                Review lessons
              </button>
            )}
            <button className="quiet" onClick={() => setHidden(true)}>
              Close
            </button>
          </div>
        </>
      )}
      {error && <p className="run-error">{error}</p>}
    </section>
  );
}

const ago = (ms: number) => {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
};
const ENGINE: Record<string, string> = {pi: 'Pi', claude: 'Claude Code', codex: 'Codex', muster: 'Muster'};
const folderName = (scope: string) => (scope === 'global' ? 'Everywhere' : scope.split('/').filter(Boolean).slice(-2).join('/'));

export function LearningsPanel(props: {api: Api; close: () => void; changed?: (data: LessonsData) => void; openThread?: (id: string) => void}) {
  const [data, setData] = useState<LessonsData | null>(null);
  const [tab, setTab] = useState<'review' | 'all' | 'retired'>('review');
  const [draft, setDraft] = useState('');
  const [days, setDays] = useState(14);
  const [error, setError] = useState('');
  const show = (next: LessonsData) => {
    setData(next);
    props.changed?.(next);
  };
  const load = () => props.api('/lessons').then(show).catch(e => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  // While a learning run is going, look again every few seconds.
  useEffect(() => {
    if (!data?.running) return;
    const timer = window.setTimeout(() => void load(), 4000);
    return () => window.clearTimeout(timer);
  }, [data]);
  useEffect(() => {
    if (data && tab === 'review' && !data.fresh) setTab('all');
  }, [data?.fresh]);

  const act = (id: string, change: Record<string, unknown>) =>
    props.api('/lessons/' + id, change).then(show).catch(e => setError(e.message));
  const add = async () => {
    if (!draft.trim()) return;
    try {
      show(await props.api('/lessons', {rule: draft}));
      setDraft('');
    } catch (e: any) {
      setError(e.message);
    }
  };
  const lessons = (data?.lessons ?? []).filter(lesson =>
    tab === 'review' ? lesson.status === 'new' : tab === 'retired' ? lesson.status === 'retired' : lesson.status !== 'retired',
  );

  return (
    <Modal title="Learnings" close={props.close} wide>
      <p className="muted">
        Lessons learned from how you steer agents, in every Pi, Claude Code and Codex session. They apply as soon as they're
        learned. Edit anything that's off; your edits are never changed by the learning.
      </p>
      <CoachSettings api={props.api} />
      <Toolsmith api={props.api} openThread={props.openThread} />
      <div className="lesson-add">
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && void add()}
          placeholder="Add a lesson, e.g. Read Servis tickets with the servis CLI"
          aria-label="Add a lesson"
        />
        <button className="primary" onClick={() => void add()} disabled={!draft.trim()}>
          Add
        </button>
      </div>
      <div className="lesson-status">
        <span className="muted">
          {data?.running
            ? data.progress?.total
              ? `Learning from ${data.progress.messages} of your messages, oldest first: part ${Math.min(data.progress.done + 1, data.progress.total)} of ${data.progress.total}…`
              : 'Learning from your recent sessions…'
            : data?.lastRun
              ? `Last learned ${ago(data.lastRun)}${data.ok === false ? ' · failed' : data.learned ? ` · ${data.learned} new or changed` : ''}`
              : data?.learning === 'on'
                ? 'Not learned yet. It runs once a day while agents are idle.'
                : 'Not learned yet. Learn now reads your messages from the days you pick and turns on daily learning.'}
        </span>
        {data && data.learning !== 'ask' && (
          <label className="learn-daily" title="Read new messages once a day while agents are idle">
            <input
              type="checkbox"
              checked={data.learning === 'on'}
              disabled={data.running}
              onChange={e => void props.api('/lessons/learning', {on: e.target.checked, days}).then(show).catch(err => setError(err.message))}
            />{' '}
            Daily
          </label>
        )}
        <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="How far back to learn" disabled={!!data?.running}>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
        <button className="quiet" disabled={!!data?.running} onClick={() => void props.api('/lessons/run', {days}).then(show).catch(e => setError(e.message))}>
          Learn now
        </button>
      </div>
      {(error || data?.error) && <p className="run-error">{error || data?.error}</p>}
      <div className="files-tabs" role="tablist">
        {(
          [
            ['review', `To review ${data?.fresh ?? 0}`],
            ['all', 'Active'],
            ['retired', 'Retired'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {!data ? (
        <p className="muted">Loading…</p>
      ) : !lessons.length ? (
        <p className="muted">{tab === 'review' ? 'Nothing new to review.' : tab === 'retired' ? 'No retired lessons.' : 'No lessons yet.'}</p>
      ) : (
        <ul className="lesson-list">
          {lessons.map(lesson => (
            <LessonCard key={lesson.id} lesson={lesson} act={change => act(lesson.id, change)} />
          ))}
        </ul>
      )}
    </Modal>
  );
}

type CoachNote = {id: string; at: number; kind: string; tool?: string; note: string; why?: string; outcome: 'pending' | 'followed' | 'ignored' | 'overridden'; thread: string; title: string};
type CoachStats = {reviews: number; looks: number; timeouts: number; lookMs?: number; notes: number; stopped: number; followed: number; ignored: number; overridden: number; pending: number};
type Coach = {enabled: boolean; model: string; active: string; models: string[]; stats?: CoachStats; recent?: CoachNote[]};

const OUTCOME: Record<CoachNote['outcome'], string> = {pending: 'Not judged yet', followed: 'Followed', ignored: 'Ignored', overridden: 'Overridden'};

/** "12 notes, 3 calls stopped · 9 followed · 2 ignored", leaving out what hasn't happened. */
function record(stats: CoachStats) {
  const parts = [
    [stats.notes, 'note', 'notes'],
    [stats.stopped, 'call stopped', 'calls stopped'],
  ]
    .filter(([n]) => n)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  if (!parts.length) return 'No notes in the last 30 days.';
  const landed = [
    [stats.followed, 'followed'],
    [stats.ignored, 'ignored'],
    [stats.overridden, 'overridden'],
  ]
    .filter(([n]) => n)
    .map(([n, label]) => `${n} ${label}`);
  const speed = stats.lookMs ? `Looks before a call take ${(stats.lookMs / 1000).toFixed(1)} s${stats.timeouts ? `; ${stats.timeouts} ran out of time` : ''}.` : '';
  return `Last 30 days: ${parts.join(', ')}${landed.length ? ' · ' + landed.join(' · ') : ''}. ${speed}`.trim();
}

/** The coach: a second model that watches sessions and reminds agents of lessons, skills and rules when it matters. */
function CoachSettings(props: {api: Api}) {
  const [coach, setCoach] = useState<Coach | null>(null);
  useEffect(() => {
    void props.api('/coach').then(setCoach).catch(() => {});
  }, []);
  const [open, setOpen] = useState(false);
  if (!coach) return null;
  const change = (body: Partial<Coach>) => void props.api('/coach', body).then(setCoach).catch(() => {});
  const recent = coach.recent ?? [];
  return (
    <div className="coach-settings">
      <div>
        <strong>Coach</strong>
        <small>
          A second model watches each session as it works and after compaction, and looks before opening pages, pushing or deploying.
          It knows which projects the agent is working in, and judges which of these lessons, the skills on this computer and the
          projects' rules fit the work. It also learns new lessons from your corrections as you send them.
          {coach.enabled && coach.active ? ` Using ${coach.active}.` : ''}
        </small>
      </div>
      <select value={coach.model} onChange={e => change({model: e.target.value})} aria-label="Coach model" disabled={!coach.enabled}>
        <option value="">Automatic</option>
        {coach.models.map(model => (
          <option key={model} value={model}>
            {model}
          </option>
        ))}
      </select>
      <button className={coach.enabled ? 'primary' : ''} onClick={() => change({enabled: !coach.enabled})} aria-pressed={coach.enabled}>
        {coach.enabled ? 'On' : 'Off'}
      </button>
      {coach.stats && (
        <div className="coach-record">
          <span>{record(coach.stats)}</span>
          {recent.length > 0 && (
            <button className="quiet" aria-expanded={open} onClick={() => setOpen(v => !v)}>
              Recent notes {open ? '▴' : '▾'}
            </button>
          )}
          {open && (
            <ul className="coach-notes">
              {recent.map(note => (
                <li key={note.id}>
                  <span className={'coach-outcome ' + note.outcome}>{OUTCOME[note.outcome]}</span>
                  <p>
                    {note.kind === 'before-call' ? <b>Stopped {note.tool ?? 'a call'}: </b> : null}
                    {note.note}
                    {note.why && <span className="coach-why"> Why: {note.why}</span>}
                  </p>
                  <small>
                    {note.title || 'A thread'} · {ago(note.at)}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function LessonCard(props: {lesson: Lesson; act: (change: Record<string, unknown>) => Promise<void>}) {
  const {lesson} = props;
  const [editing, setEditing] = useState(false);
  const [quotes, setQuotes] = useState(false);
  const [form, setForm] = useState({rule: '', how: '', why: '', scope: ''});
  // Project scopes are edited by name; an unchanged field keeps the scope as it was.
  const shownScope = lesson.scope === 'global' ? '' : lesson.scope.startsWith('projects:') ? (lesson.scopeName ?? '') : lesson.scope;
  const startEdit = () => {
    setForm({
      rule: lesson.rule,
      how: lesson.how,
      why: lesson.why,
      scope: shownScope,
    });
    setEditing(true);
  };
  const save = async () => {
    await props.act({
      action: 'edit',
      rule: form.rule,
      how: form.how,
      why: form.why,
      scope: form.scope.trim() === shownScope ? lesson.scope : form.scope.trim() || 'global',
    });
    setEditing(false);
  };
  const field = (key: keyof typeof form, label: string, multiline = false, placeholder = '') => (
    <label className="lesson-field">
      <span>{label}</span>
      {multiline ? (
        <textarea value={form[key]} rows={key === 'rule' ? 2 : 3} placeholder={placeholder} onChange={e => setForm({...form, [key]: e.target.value})} />
      ) : (
        <input value={form[key]} placeholder={placeholder} onChange={e => setForm({...form, [key]: e.target.value})} />
      )}
    </label>
  );

  return (
    <li className={'lesson-card ' + lesson.status}>
      {editing ? (
        <div className="lesson-edit">
          {field('rule', 'Lesson', true)}
          {field('how', 'How', false, 'A command or step, e.g. servis ticket show <n>')}
          {field('why', 'Why')}
          {field('scope', 'Applies in', false, 'Project names separated by commas, or a folder. Empty for everywhere')}
          <div className="lesson-actions">
            <button onClick={() => setEditing(false)}>Cancel</button>
            <button className="primary" onClick={() => void save()} disabled={!form.rule.trim()}>
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="lesson-tags">
            {lesson.status === 'new' && <span className="lesson-tag new">New</span>}
            {lesson.owner && <span className="lesson-tag">Yours</span>}
            <span className="lesson-tag" title={lesson.scope === 'global' ? undefined : lesson.scope}>{lesson.scopeName ?? folderName(lesson.scope)}</span>
            {lesson.coached ? (
              <span className="lesson-tag" title="How the coach's notes based on this lesson landed, last 30 days">
                Coached {lesson.coached.coached}×
                {[
                  [lesson.coached.followed, 'followed'],
                  [lesson.coached.ignored, 'ignored'],
                  [lesson.coached.overridden, 'overridden'],
                ]
                  .filter(([n]) => n)
                  .map(([n, label]) => ` · ${n} ${label}`)
                  .join('')}
              </span>
            ) : (
              !!lesson.fired && <span className="lesson-tag">Used {lesson.fired}×</span>
            )}
          </div>
          {lesson.attention && lesson.status !== 'retired' && (
            <p className="lesson-attention">Notes from this lesson keep missing. {lesson.attention.reason}</p>
          )}
          <strong className="lesson-rule">{lesson.rule}</strong>
          {lesson.how && <code className="lesson-how">{lesson.how}</code>}
          {lesson.why && <p className="lesson-why">{lesson.why}</p>}
          {lesson.evidence.length > 0 && (
            <button className="quiet lesson-quotes-toggle" aria-expanded={quotes} onClick={() => setQuotes(v => !v)}>
              From {lesson.evidence.length} of your {lesson.evidence.length === 1 ? 'messages' : 'messages'} {quotes ? '▴' : '▾'}
            </button>
          )}
          {quotes && (
            <ul className="lesson-quotes">
              {lesson.evidence.map((e, index) => (
                <li key={index}>
                  <q>{e.quote}</q>
                  <small>
                    {ENGINE[e.engine] ?? e.engine} · {e.title} · {new Date(e.at * 1000).toLocaleDateString()}
                  </small>
                </li>
              ))}
            </ul>
          )}
          <div className="lesson-actions">
            {(lesson.status === 'new' || (lesson.attention && lesson.status !== 'retired')) && (
              <button className="primary" onClick={() => void props.act({action: 'keep'})}>
                {lesson.status === 'new' ? 'Keep' : 'Keep as is'}
              </button>
            )}
            {lesson.status !== 'retired' && <button onClick={startEdit}>Edit</button>}
            {lesson.status === 'retired' ? (
              <>
                <button onClick={() => void props.act({action: 'restore'})}>Restore</button>
                <button className="quiet" onClick={() => void props.act({action: 'delete'})}>
                  Delete
                </button>
              </>
            ) : (
              <button className="quiet" onClick={() => void props.act({action: 'retire'})}>
                Retire
              </button>
            )}
          </div>
        </>
      )}
    </li>
  );
}

type Finding = {id: string; thread: string; threadTitle: string; at: number; gap: string; fix: 'script' | 'skill' | 'both'; change: string};
type Proposal = {key: string; skill: string; path?: string; findings: Finding[]; fix: Finding['fix']; improving?: string};
type ToolsmithData = {proposals: Proposal[]; improving: {key: string; skill: string; thread: string}[]; watching: boolean; checking: boolean};
const FIX: Record<Finding['fix'], string> = {script: 'CLI script', skill: 'Skill text', both: 'Script and skill'};

/**
 * Toolsmith: after runs where the agent struggled, a second model notes where a skill fell short. Notes on one skill
 * collect into a proposal; approving it starts an agent thread that improves the skill, usually with a CLI command.
 */
function Toolsmith(props: {api: Api; openThread?: (id: string) => void}) {
  const [data, setData] = useState<ToolsmithData | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string>('');
  useEffect(() => {
    void props.api('/skills/proposals').then(setData).catch(() => {});
  }, []);
  if (!data) return null;
  const act = async (what: 'improve' | 'dismiss', key: string) => {
    try {
      const next = await props.api('/skills/proposals/' + what, {key});
      setData(next);
      if (what === 'improve' && next.thread) props.openThread?.(next.thread);
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <div className="toolsmith">
      <div>
        <strong>Toolsmith</strong>
        <small>
          Finds where a skill fell short in recent runs. Approve a proposal and an agent improves the skill on a new branch, with
          a short SKILL.md and the steps in a CLI.
          {data.watching ? '' : ' It reads sessions only while daily learning is on.'}
        </small>
      </div>
      {error && <p className="run-error">{error}</p>}
      {data.improving.length > 0 && (
        <p className="toolsmith-improving">
          {data.improving.map(entry => (
            <button key={entry.key} className="quiet" onClick={() => props.openThread?.(entry.thread)}>
              Improving {entry.skill} →
            </button>
          ))}
        </p>
      )}
      {!data.proposals.length ? (
        <p className="muted">{data.checking ? 'Looking at a recent run…' : 'No skill changes proposed.'}</p>
      ) : (
        <ul className="lesson-list">
          {data.proposals.map(proposal => (
            <li key={proposal.key} className="lesson-card new">
              <div className="lesson-tags">
                <span className="lesson-tag new">{proposal.path ? FIX[proposal.fix] : 'New skill'}</span>
                <span className="lesson-tag">
                  {proposal.findings.length} {proposal.findings.length === 1 ? 'run' : 'runs'}
                </span>
              </div>
              <strong className="lesson-rule">{proposal.skill}</strong>
              <p className="lesson-why">{proposal.findings[0].gap}</p>
              <p className="toolsmith-change">{proposal.findings[0].change}</p>
              <button className="quiet lesson-quotes-toggle" aria-expanded={open === proposal.key} onClick={() => setOpen(open === proposal.key ? '' : proposal.key)}>
                {proposal.findings.length > 1 ? `All ${proposal.findings.length} findings` : 'Where it came from'} {open === proposal.key ? '▴' : '▾'}
              </button>
              {open === proposal.key && (
                <ul className="lesson-quotes toolsmith-findings">
                  {proposal.findings.map(finding => (
                    <li key={finding.id}>
                      <span>{finding.gap}</span>
                      <small>
                        <button className="link" onClick={() => props.openThread?.(finding.thread)}>
                          {finding.threadTitle || 'A thread'}
                        </button>{' '}
                        · {ago(finding.at)}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
              <div className="lesson-actions">
                <button className="primary" onClick={() => void act('improve', proposal.key)}>
                  {proposal.improving ? 'Open thread' : 'Improve skill'}
                </button>
                <button className="quiet" onClick={() => void act('dismiss', proposal.key)}>
                  Dismiss
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

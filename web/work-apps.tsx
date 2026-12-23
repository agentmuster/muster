import {useEffect, useRef, useState} from 'react';
import {appIds, workApps, type AppId, type AppStatus, type WorkItem} from '../shared/work-apps';

export function WorkApps({
  api,
  next,
  editing,
  busy,
  reviewModule,
}: {
  api: (url: string, body?: unknown) => Promise<any>;
  next: (choice?: {app: AppId; item: WorkItem}) => void;
  reviewModule: (module: string) => void;
  editing: boolean;
  busy: boolean;
}) {
  const [state, setState] = useState<AppStatus>();
  const [selected, select] = useState<AppId>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [opened, setOpened] = useState('');
  const sequence = useRef(0);
  const pending = state?.pending;
  const current = pending?.app || selected;
  const locked = !!progress || busy;
  async function act(action: string, app = current, option?: string) {
    const seq = ++sequence.current;
    setError('');
    setProgress(
      action === 'connect' && !state?.installed
        ? 'Downloading and verifying Composio…'
        : action === 'preview'
          ? 'Checking access and loading a preview…'
          : 'Checking connection…',
    );
    try {
      const result: AppStatus = await api('/setup/work-apps', {
        action,
        app,
        option,
        id: pending?.id,
        binding: app && state?.connections[app]?.binding,
        install: action === 'connect' && state?.installed === false,
      });
      if (seq !== sequence.current) return;
      setState(result);
      if (action === 'status' && pending && !result.pending && !result.connections[pending.app]) {
        setError('The sign-in ended. Select Connect again when ready.');
      }
      const linked = app && result.connections[app] && action !== 'cancel' && action !== 'status';
      select(result.pending?.app || (linked ? app : undefined));
    } catch (e) {
      if (seq !== sequence.current) return;
      if (pending && pending.expires <= Date.now()) {
        setState(s => s && {...s, pending: undefined});
        select(undefined);
      }
      setError(e instanceof Error ? e.message : 'Could not check work apps.');
    } finally {
      if (seq === sequence.current) setProgress('');
    }
  }
  useEffect(() => {
    void act('status');
    return () => {
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    if (!pending || progress) return;
    const expires = pending.expires - Date.now();
    const polling = !error && pending.url && opened === pending.id;
    const timer = window.setTimeout(
      () => void act(polling && Date.now() < pending.expires ? 'poll' : 'status'),
      Math.max(0, polling ? Math.min(2800, expires) : expires),
    );
    return () => clearTimeout(timer);
  }, [pending, progress, error, opened]);

  const connection = current && state?.connections[current];
  const name = current && workApps[current].name;
  const any = !!state && !!Object.keys(state.connections).length;
  return (
    <>
      <p>
        {editing ? (
          'Choose a message or page to start a task.'
        ) : (
          <>
            Start from a message or page, or connect later in <b>App menu → Work apps</b>.
          </>
        )}
      </p>
      {!pending && !current && state && (
        <div className="setup-box work-apps">
          {appIds.map(app => {
            const saved = state.connections[app];
            const info = workApps[app];
            return (
              <div className="setup-row" key={app}>
                <div>
                  <strong>{info.name}</strong>
                  <div className="setup-help">{saved ? 'Linked · ' + saved.label : info.purpose}</div>
                </div>
                <button
                  disabled={locked || state.otherWindow}
                  aria-label={(saved ? 'Manage ' : 'Connect ') + info.name}
                  onClick={() => select(app)}
                >
                  {saved ? 'Manage' : 'Connect'}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {current && (
        <div className="setup-box setup-auth">
          <strong>{name}</strong>
          {pending ? (
            <>
              {pending.url ? (
                <>
                  <p>
                    {pending.step === 'login'
                      ? 'Sign in to Composio to link your work apps. Check that the browser shows this code.'
                      : 'Review the account and permissions in your browser, then return here.'}
                  </p>
                  {pending.code && <code>{pending.code}</code>}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    className="setup-open"
                    href={pending.url}
                    onClick={() => setOpened(pending.id)}
                  >
                    {opened === pending.id
                      ? 'Reopen browser'
                      : pending.step === 'login'
                        ? 'Sign in to Composio'
                        : 'Authorize ' + name}{' '}
                    ↗
                  </a>
                  <p className="setup-help" role="status">
                    {opened === pending.id && !error ? 'Waiting for browser approval… ' : ''}
                    Link expires at {new Date(pending.expires).toLocaleTimeString()}.
                  </p>
                  <button disabled={locked} onClick={() => void act('poll')}>
                    Check approval
                  </button>
                </>
              ) : (
                <>
                  <p>{pending.step === 'site' ? 'Choose a Confluence site.' : 'Which account should Muster use?'}</p>
                  {pending.options?.map(o => (
                    <button key={o.id} disabled={locked} onClick={() => void act('select', current, o.id)}>
                      {o.label}
                    </button>
                  ))}
                  {pending.step === 'choose' && (
                    <button disabled={locked} onClick={() => void act('link')}>
                      Link another account
                    </button>
                  )}
                </>
              )}
              <button disabled={busy} onClick={() => void act('cancel')}>
                Cancel connection
              </button>
            </>
          ) : (
            <>
              {connection ? (
                <>
                  <p>
                    {connection.label} · Verified {new Date(connection.checked).toLocaleString()}
                  </p>
                  <p className="setup-help">Preview up to five items through Composio. Choose one to put in an editable draft.</p>
                  <button className="primary" disabled={locked} onClick={() => void act('preview')}>
                    Preview {name}
                  </button>
                  <button
                    disabled={locked}
                    onClick={() => {
                      if (
                        confirm(
                          'Remove this connection from Muster and pause modules using it? Existing tasks stay here. Revoke access separately in Composio.',
                        )
                      )
                        void act('forget');
                    }}
                  >
                    Disconnect
                  </button>
                  {state?.results && !error && (
                    <div className="recent-tasks">
                      {!state.results.length && <p>Access confirmed. No recent items to show.</p>}
                      {state.results.map((item, index) => (
                        <button className="setup-task" key={index} disabled={locked} onClick={() => next({app: current, item})}>
                          <strong>{item.title}</strong>
                          <span>{item.text}</span>
                          <b>Prepare draft →</b>
                        </button>
                      ))}
                    </div>
                  )}
                  {workApps[current].module && (
                    <details className="setup-other">
                      <summary>Bring new requests into Inbox</summary>
                      <p className="setup-help">
                        Review the module, choose this account and turn it on separately. Synced messages can reach your model and
                        trigger automations.
                      </p>
                      <button disabled={locked} onClick={() => reviewModule(workApps[current].module)}>
                        {editing ? 'Review Inbox module' : 'Finish setup and review Inbox module'}
                      </button>
                    </details>
                  )}
                  <p className="setup-help">
                    Manage provider permissions in{' '}
                    <a href="https://dashboard.composio.dev/" target="_blank" rel="noreferrer">
                      Composio ↗
                    </a>
                    .
                  </p>
                </>
              ) : (
                <>
                  <p>{workApps[current].purpose} First, verify your account through Composio.</p>
                  <p className="setup-help">
                    {!state?.installed && 'Muster will download the Composio CLI from GitHub for this profile. '}
                    Composio handles authorization and sees requests and results. Review all permissions in the browser.
                    {current === 'microsoft_teams' &&
                      ' Use a work or school account. Your administrator may need to approve access.'}
                  </p>
                  <button className="primary" disabled={locked} onClick={() => void act('connect')}>
                    {state?.installed ? 'Continue with Composio' : 'Install and connect'}
                  </button>
                </>
              )}
              <button
                disabled={locked}
                onClick={() => {
                  select(undefined);
                  setError('');
                  setState(s => s && {...s, results: undefined});
                }}
              >
                Back to apps
              </button>
            </>
          )}
        </div>
      )}
      {progress && <p role="status">{progress}</p>}
      {(error || state?.otherWindow) && (
        <p role="alert">
          {error || 'Finish connecting in the other window.'}{' '}
          <button disabled={locked} onClick={() => void act('status')}>
            Refresh connections
          </button>
        </p>
      )}
      {!pending && (
        <>
          <p className="setup-help">Optional. Previews run only when you ask. No automatic sync, model requests or replies.</p>
          <button disabled={locked} className="primary" onClick={() => next()}>
            {editing ? 'Return to workspace' : any ? 'Choose first task' : 'Skip for now'}
          </button>
        </>
      )}
    </>
  );
}

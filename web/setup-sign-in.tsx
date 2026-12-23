import {useEffect, useRef, useState} from 'react';

type Prompt = {id: string; type: string; message: string; options?: {id: string; label: string}[]};
export type Login = {id: string; provider: string; state: string; url?: string; message?: string; code?: string; prompt?: Prompt};
export type Account = {id: string; name: string; oauth: boolean; key: boolean; configured: boolean};
type Props = {
  provider: string;
  account?: Account;
  claude: boolean;
  auth?: Login;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  connection: (action: string, extra: Record<string, unknown>) => Promise<{login?: Login}>;
};
const codex = 'openai-codex';
type Method = 'browser' | 'device_code';

export function SetupSignIn({provider, account, claude, auth, busy, run, connection}: Props) {
  // Associate the user's click with one Pi login. Never open a tab just because
  // a poll, reload or restored window found a pending sign-in.
  const attempt = useRef<{id: string; method: Method; answered?: boolean; opened?: boolean} | undefined>(undefined);
  const [opened, setOpened] = useState('');
  const waiting = auth?.state === 'waiting';
  const active = waiting ? auth.provider : provider;
  const isCodex = active === codex;
  const isClaude = active === 'claude-bridge';
  const name = isCodex ? 'ChatGPT' : isClaude ? 'Claude Code' : account?.name || active;
  async function start(method: Method) {
    if (waiting) await connection('cancel', {id: auth.id});
    const result = await connection('connect', {provider: codex, method: 'oauth'});
    if (result.login) attempt.current = {id: result.login.id, method};
  }
  useEffect(() => {
    const pending = attempt.current;
    if (busy || !pending || !waiting || !isCodex || auth.id !== pending.id) return;
    const prompt = auth.prompt;
    if (!pending.answered && prompt?.type === 'select' && prompt.options?.some(o => o.id === pending.method)) {
      pending.answered = true;
      void run(() => connection('answer', {id: auth.id, prompt: prompt.id, value: pending.method}));
    } else if (
      window.musterMac &&
      !pending.opened &&
      pending.method === 'browser' &&
      auth.url &&
      /^https:\/\/auth\.openai\.com\/oauth\/authorize\?/.test(auth.url)
    ) {
      pending.opened = true;
      setOpened(auth.id);
      window.open(auth.url, '_blank', 'noopener,noreferrer');
    }
  }, [auth, waiting, isCodex, busy, run, connection]);

  if (!waiting) {
    const failed = (auth?.state === 'failed' || auth?.state === 'expired') && auth.provider === provider;
    const saved = auth?.state === 'done' && auth.provider === provider;
    const actions = (
      <>
        {isClaude && (
          <>
            <p className="setup-help">Use your Claude subscription through the official Claude Code app.</p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void run(() => connection('connect', {provider, installClaude: !claude}))}
            >
              {claude ? 'Sign in to Claude Code' : 'Install Claude Code and sign in'}
            </button>
          </>
        )}
        {isCodex && account?.oauth && (
          <>
            <button className="primary" disabled={busy} onClick={() => void run(() => start('browser'))}>
              {failed ? 'Restart ChatGPT sign-in' : 'Sign in with ChatGPT'}
            </button>
            <button disabled={busy} onClick={() => void run(() => start('device_code'))}>
              Use a device code
            </button>
          </>
        )}
        {!isCodex && account?.oauth && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => void run(() => connection('connect', {provider, method: 'oauth'}))}
          >
            Sign in with {account.name}
          </button>
        )}
        {account?.key && (
          <button
            className={account.oauth ? '' : 'primary'}
            disabled={busy}
            onClick={() => void run(() => connection('connect', {provider, method: 'api_key'}))}
          >
            Use an API key
          </button>
        )}
      </>
    );
    return (
      <div className="setup-box setup-auth">
        {failed && (
          <p role="alert">
            {isCodex && auth.state !== 'expired'
              ? 'ChatGPT sign-in didn’t finish. Close the old tab and start again, or use a device code.'
              : auth.message}
          </p>
        )}
        {saved && <p role="status">Sign-in saved. Choose a model below or connect another account.</p>}
        {saved || (account?.configured && !failed) ? (
          <details>
            <summary>Change account</summary>
            {actions}
          </details>
        ) : (
          actions
        )}
        {!isClaude && !account && <p role="status">Checking provider availability…</p>}
      </div>
    );
  }
  // Hide old links and device codes as soon as the user cancels or restarts.
  if (busy && isCodex)
    return (
      <div className="setup-box setup-auth" role="status">
        Updating sign-in…
      </div>
    );
  const prompt = auth.prompt;
  const manual = isCodex && prompt?.type === 'manual_code';
  const selecting =
    isCodex &&
    prompt?.type === 'select' &&
    attempt.current?.id === auth.id &&
    !attempt.current.answered &&
    prompt.options?.some(o => o.id === attempt.current?.method);
  const form = prompt && !selecting && (
    <form
      key={prompt.id}
      onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const value = new FormData(form).get('answer');
        form.reset();
        void run(() => connection('answer', {id: auth.id, prompt: prompt.id, value}));
      }}
    >
      <label className="setup-field">
        {manual ? 'Authorization code or redirect URL' : prompt.message}
        {prompt.options ? (
          <select name="answer">
            {prompt.options.map(o => (
              <option value={o.id} key={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input autoComplete="off" name="answer" type="password" required />
        )}
      </label>
      <button className="primary" disabled={busy}>
        {manual ? 'Finish sign-in' : account?.key && prompt.type === 'secret' ? 'Save API key' : 'Continue'}
      </button>
    </form>
  );
  const alreadyOpened = opened === auth.id;
  return (
    <div className="setup-box setup-auth" key={auth.id}>
      <strong role="status">
        {auth.code
          ? 'Sign in with a device code'
          : auth.url
            ? 'Waiting for ' + name
            : auth.message || (prompt && !selecting ? name : 'Starting sign-in…')}
      </strong>
      {auth.code ? (
        <>
          <p>Enter this code on the {name} device sign-in page. Keep the code private.</p>
          <code>{auth.code}</code>
          {isCodex && (
            <p className="setup-help">Device login must be enabled in ChatGPT security settings or allowed by your workspace.</p>
          )}
        </>
      ) : (
        auth.url && (
          <p>
            {alreadyOpened ? 'Finish signing in through your browser.' : 'Open the sign-in page and approve access in your browser.'}{' '}
            Return here when you’re done. Muster will update automatically.
          </p>
        )
      )}
      {auth.url && (!alreadyOpened || !isCodex || !!auth.code) && (
        <a
          className="setup-open"
          href={auth.url}
          rel="noreferrer"
          target="_blank"
          onClick={() => {
            if (isCodex) setOpened(auth.id);
          }}
        >
          {auth.code ? 'Open device sign-in' : 'Open ' + name + ' sign-in'} ↗
        </a>
      )}
      {isCodex && auth.url && (
        <>
          <p className="setup-help">If the page didn’t open or OpenAI shows an error, close the old tab and restart sign-in.</p>
          <button disabled={busy} onClick={() => void run(() => start('browser'))}>
            Restart ChatGPT sign-in
          </button>
          {!auth.code && (
            <button disabled={busy} onClick={() => void run(() => start('device_code'))}>
              Use a device code
            </button>
          )}
        </>
      )}
      {manual ? (
        <details>
          <summary>Browser finished but Muster is still waiting?</summary>
          <p className="setup-help">
            Only use this if OpenAI approved access and the browser couldn’t return to Muster. Paste the final redirect URL here. Never
            share it in chat.
          </p>
          {form}
        </details>
      ) : (
        form
      )}
      <button disabled={busy} onClick={() => void run(() => connection('cancel', {id: auth.id}))}>
        Cancel sign-in
      </button>
    </div>
  );
}

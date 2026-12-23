import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {writePrivate} from './account.js';
import {AppProblem, composioCli, type AppCli} from './composio-cli.js';
import {identities, noRead, preview, type Identity} from './work-reads.js';
import {appIds, workApps, type AppId, type AppStatus} from '../shared/work-apps.js';

type Saved = Identity & {account: string; checked: number; binding: string};
type Store = Partial<Record<AppId, Saved>>;
type Flow = NonNullable<AppStatus['pending']> & {owner: string; account?: string};
const accountId = (id: unknown): id is string => typeof id === 'string' && /^ca_[a-z\d_-]{1,120}$/i.test(id);
const expired = () => new AppProblem('This sign-in ended. Select Connect again to start a new one.');
function hosted(input: string, login = false) {
  const url = new URL(input);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !(login
      ? url.hostname === 'dashboard.composio.dev' && url.searchParams.has('cliKey')
      : ['connect.composio.dev', 'backend.composio.dev', 'dashboard.composio.dev'].includes(url.hostname))
  )
    throw noRead();
  return url.href;
}

function store(data: string) {
  const file = path.join(data, 'work-apps.json');
  const read = (): Store => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
  const save = (app: AppId, value?: Saved) => writePrivate(file, JSON.stringify({...read(), [app]: value}));
  return {read, save};
}

// An installed feed may explicitly opt into a verified connection. Clearing the binding must
// pause it, even if the user's normal shell CLI also happens to be signed in.
export function moduleAccount(data: string, module: string) {
  const app = appIds.find(id => workApps[id].module === module);
  if (!app) return;
  try {
    const saved = store(data).read()[app];
    if (saved && accountId(saved.account)) return {app, ...saved};
  } catch {}
}

export function createWorkApps(data: string, cli: AppCli = composioCli(data)) {
  const {read, save} = store(data);
  let flow: Flow | undefined;
  let job: {owner: string; controller: AbortController} | undefined;
  function revoke(owner: string) {
    if (job?.owner === owner) job.controller.abort();
    if (flow?.owner === owner) flow = undefined;
  }
  function status(owner: string): AppStatus {
    if (flow && flow.expires <= Date.now()) revoke(flow.owner);
    const connections: AppStatus['connections'] = {};
    const saved = read();
    for (const app of appIds) {
      const s = saved[app];
      if (s) connections[app] = {label: s.label, checked: s.checked, binding: s.binding};
    }
    const view: AppStatus = {installed: cli.installed(), connections};
    if (flow?.owner === owner) {
      const {owner: _, account: __, ...pending} = flow;
      view.pending = pending;
    } else if (flow) view.otherWindow = true;
    return view;
  }

  async function act(owner: string, request: any): Promise<AppStatus> {
    const view = status(owner);
    const {action, app, id, option, binding} = request ?? {};
    if (action === 'status') return view;
    if (view.otherWindow) throw new AppProblem('Another window is connecting an app. Finish or cancel there first.');
    if (action === 'cancel') {
      if (!flow || flow.id !== id) throw expired();
      revoke(owner);
      return status(owner);
    }
    if (job) throw new AppProblem('A check is already running. Wait a moment and try again.');
    if (!appIds.includes(app)) throw noRead();
    const key: AppId = app;
    if (flow && (flow.app !== key || flow.id !== id)) throw expired();
    const controller = new AbortController();
    job = {owner, controller};
    const check = () => {
      if (controller.signal.aborted || (flow && flow.expires <= Date.now())) throw expired();
    };
    const run = async (...args: string[]) => {
      const output = await cli.run(args, controller.signal);
      check();
      return output.trim();
    };
    const json = async (...args: string[]) => {
      const r = JSON.parse(await run(...args));
      if (!r || r.error || r.successful === false || r.ok === false) throw noRead();
      return r;
    };
    const proxy = (account: string) => (url: string) =>
      json('proxy', url, '--toolkit', key, '--account', account, '--method', 'GET');
    const accounts = async () => {
      const grouped = await json('connections', 'list', '--toolkit', key);
      const list = grouped[key] ?? [];
      if (!Array.isArray(list)) throw noRead();
      return list.filter(r => accountId(r?.id) && r.status === 'ACTIVE');
    };
    function pending(step: Flow['step'], extra: Partial<Flow>) {
      flow = {owner, app: key, step, id: randomUUID(), expires: Date.now() + 600000, ...extra};
      return status(owner);
    }
    async function link(additional = false) {
      const r = await json('link', key, '--no-wait', ...(additional ? ['--alias', 'muster-' + randomUUID().slice(0, 8)] : []));
      if (r.status !== 'pending' || r.toolkit !== key || !accountId(r.connected_account_id)) throw noRead();
      return pending('link', {url: hosted(r.redirect_url), account: r.connected_account_id});
    }
    async function discover() {
      const active = await accounts();
      if (!active.length) return link();
      return pending('choose', {
        options: active.map(r => ({
          id: r.id,
          label: String(r.display_name || r.alias || r.word_id || workApps[key].name).slice(0, 120) + ' · ' + r.id.slice(-6),
        })),
      });
    }
    async function verify(account: string, site?: string) {
      const candidates = await identities(key, proxy(account));
      if (!site && candidates.length > 1)
        return pending('site', {account, options: candidates.map(s => ({id: s.key, label: s.label}))});
      const identity = site ? candidates.find(s => s.key === site) : candidates[0];
      if (!identity) throw noRead();
      check();
      save(key, {...identity, account, checked: Date.now(), binding: randomUUID()});
      flow = undefined;
      return status(owner);
    }

    try {
      const saved = read()[key];
      if (!flow && action === 'forget' && saved && binding === saved.binding) {
        save(key);
        return status(owner);
      }
      if (!flow && action === 'preview' && saved && binding === saved.binding) {
        if (!(await accounts()).some(r => r.id === saved.account)) throw noRead();
        const reader = proxy(saved.account);
        const identity = (await identities(key, reader)).find(s => s.key === saved.key);
        if (!identity) throw noRead();
        const results = await preview(key, identity, reader);
        check();
        save(key, {...saved, ...identity, checked: Date.now()});
        return {...status(owner), results};
      }
      if (!flow && !saved && action === 'connect') {
        if (!cli.installed() && request.install === true) await cli.install(controller.signal);
        check();
        const output = await run('login', '--no-wait', '--yes', '--no-skill-install');
        const url = output.match(/https:\/\/\S+/)?.[0];
        if (!url) return await discover();
        const code = output.match(/Confirmation code: ([a-z0-9-]{4,16})/i)?.[1];
        if (!code) throw noRead();
        return pending('login', {url: hosted(url, true), code});
      }
      if (!flow || id !== flow.id) throw expired();
      const current = flow;
      if (action === 'poll' && current.step === 'login') {
        const result = await run('login', '--poll', '--timeout', '2', '--no-skill-install');
        if (!result) return status(owner);
        flow = undefined;
        return await discover();
      }
      if (action === 'link' && current.step === 'choose') return await link(true);
      if (action === 'poll' && current.step === 'link') {
        const active = await accounts();
        if (!active.some(r => r.id === current.account)) return status(owner);
        return await verify(current.account!);
      }
      if (action === 'select' && current.options?.some(o => o.id === option)) {
        const account = current.step === 'site' ? current.account! : option;
        if (!(await accounts()).some(r => r.id === account)) throw noRead();
        return await verify(account, current.step === 'site' ? option : undefined);
      }
      throw expired();
    } catch (error) {
      if (controller.signal.aborted || (flow && flow.expires <= Date.now())) {
        flow = undefined;
        throw expired();
      }
      if (error instanceof AppProblem) throw error;
      throw noRead();
    } finally {
      job = undefined;
    }
  }
  return {act, revoke};
}

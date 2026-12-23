import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createWorkApps} from '../server/work-apps.js';
import {appIds, issueKey, workDraft, type AppId} from '../shared/work-apps.js';
import {setupStore} from '../server/setup.js';

function fixture(t: {after: (f: () => void) => void}) {
  const data = mkdtempSync(path.join(tmpdir(), 'work-apps-'));
  t.after(() => rmSync(data, {recursive: true, force: true}));
  const calls: string[][] = [];
  const state = {
    installed: false,
    login: false,
    active: [] as string[],
    identity: 'U1',
    url: 'https://connect.composio.dev/link/test',
    toolkit: '',
    denied: false,
  };
  const create = () =>
    createWorkApps(data, {
      installed: () => state.installed,
      async install() {
        state.installed = true;
      },
      async run(args) {
        calls.push(args);
        const [cmd, arg] = args;
        if (cmd === 'login') {
          if (arg === '--poll') return state.login ? '{"email":"hidden"}' : '';
          if (!state.installed) throw Error('token');
          return state.login ? '' : 'Open https://dashboard.composio.dev/?cliKey=secret\nConfirmation code: 234567\n';
        }
        if (cmd === 'connections')
          return JSON.stringify({[args.at(-1)!]: state.active.map(id => ({id, status: 'ACTIVE', apiKey: 'secret'}))});
        if (cmd === 'link')
          return JSON.stringify({
            status: 'pending',
            toolkit: state.toolkit || arg,
            connected_account_id: 'ca_target',
            redirect_url: state.url,
          });
        assert.equal(cmd, 'proxy');
        assert.deepEqual(args.slice(-4), ['--account', 'ca_target', '--method', 'GET']);
        const route = new URL(arg).pathname;
        if (route.endsWith('auth.test')) return JSON.stringify({ok: true, team_id: 'T', team: 'Team', user_id: state.identity});
        if (route.endsWith('/me')) return JSON.stringify({id: 'tenant', mail: 'user@example.test'});
        if (route.endsWith('accessible-resources'))
          return JSON.stringify(['east', 'west'].map(id => ({id, url: 'https://' + id + '.atlassian.net'})));
        if (state.denied) return '{"error":{"message":"private diagnostic"}}';
        if (route.endsWith('search.messages'))
          return JSON.stringify({
            ok: true,
            messages: {matches: Array(6).fill({text: 'PAY-12 details', permalink: 'https://evil.test/a'})},
          });
        if (route.endsWith('/chats'))
          return JSON.stringify({value: [{lastMessagePreview: {body: {content: '<b>PAY-12</b> details'}}}]});
        if (route.endsWith('/messages')) return JSON.stringify({value: [{bodyPreview: 'PAY-12 details'}]});
        if (route.includes('/west/wiki/')) return JSON.stringify({results: [{title: 'Spec', excerpt: 'PAY-12 details'}]});
        throw Error('unexpected URL');
      },
    });
  const api = create();
  const act = (action: string, rest = {}, owner = 'a') => api.act(owner, {app: 'slack', action, ...rest});
  return {data, state, calls, act, api, create};
}

test('one wizard resumes on the apps step with history off and no implicit network or CLI installation', async t => {
  const {data, act, calls} = fixture(t);
  const setup = setupStore(data, v => v);
  setup.update({action: 'choose', revision: 0, projects: [], sources: [], reviewApps: true}, false);
  assert.equal(setupStore(data, v => v).read().step, 'apps');
  assert.deepEqual(setup.read().history?.sources, []);
  assert.deepEqual((await act('status')).connections, {});
  assert.equal(calls.length, 0);
  assert.equal(setup.update({action: 'tasks', revision: 1}, false).step, 'tasks');
});

test('approval is private, revocable, expiring and pinned to the newly linked account', async t => {
  const {act, state, calls, data, api} = fixture(t);
  const login = (await act('connect', {install: true})).pending!;
  assert.equal(login.code, '234567');
  const other = await act('status', {}, 'b');
  assert(other.otherWindow && !other.pending);
  await assert.rejects(act('cancel', {id: login.id}, 'b'));
  assert.equal((await act('poll', {id: login.id})).pending?.step, 'login');
  api.revoke('a');
  await assert.rejects(act('poll', {id: login.id}));
  const next = (await act('connect')).pending!;
  state.login = true;
  const link = (await act('poll', {id: next.id})).pending!;
  assert.equal(link.step, 'link');
  await assert.rejects(act('poll', {id: next.id}));
  state.active = ['ca_unrelated'];
  assert.equal((await act('poll', {id: link.id})).pending?.step, 'link');
  assert(!calls.some(c => c[0] === 'proxy'));
  assert.equal(readdirSync(data).length, 0);
  state.active.push('ca_target');
  const saved = (await act('poll', {id: link.id})).connections.slack!;
  assert.equal(saved.label, 'Team · U1');
  await assert.rejects(act('poll', {id: link.id}));
  assert.equal(calls.filter(c => c[0] === 'proxy').length, 1);
  assert(!calls.some(c => c.join().includes('search.messages')));
  const file = path.join(data, 'work-apps.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /secret|234567|redirect|cliKey|https/);
  state.identity = 'other';
  await assert.rejects(act('preview', {binding: saved.binding}), /verify access/);
  assert(!calls.some(c => c.join().includes('search.messages')));
  await assert.rejects(act('forget', {binding: 'old'}));
  assert.deepEqual((await act('forget', {binding: saved.binding})).connections, {});
});

for (const app of appIds)
  test(app + ' previews only the chosen account and prepares bounded local context', async t => {
    const {act, state, create, data} = fixture(t);
    Object.assign(state, {login: true, installed: true, active: ['ca_target', 'ca_other']});
    const pending = (await act('connect', {app})).pending!;
    assert.doesNotMatch(JSON.stringify(pending), /secret/);
    await assert.rejects(act('select', {app, id: pending.id, option: 'ca_forged'}));
    let result = await act('select', {app, id: pending.id, option: 'ca_target'});
    if (app === 'confluence') {
      assert.equal(result.pending?.step, 'site');
      result = await act('select', {app, id: result.pending!.id, option: 'west'});
    }
    const binding = result.connections[app]!.binding;
    const items = (await create().act('new-session', {app, binding, action: 'preview'})).results!;
    assert.equal(items.length, app === 'slack' ? 5 : 1);
    assert.equal(issueKey(items[0]), 'PAY-12');
    assert.match(workDraft(app, items[0]), /PAY-12 details/);
    assert.equal(items[0].link, undefined);
    assert.doesNotMatch(readFileSync(path.join(data, 'work-apps.json'), 'utf8'), /PAY-12/);
    state.denied = true;
    await assert.rejects(act('preview', {app, binding}), /Could not verify/);
    state.active = ['ca_other'];
    await assert.rejects(act('preview', {app, binding}), /Could not verify/);
  });

test('foreign URLs, toolkits, stale approvals, cancellation and unsupported inputs fail closed', async t => {
  const {act, state, calls} = fixture(t);
  await assert.rejects(act('connect', {app: '../../foo' as AppId}));
  assert.equal(calls.length, 0);
  Object.assign(state, {login: true, installed: true, toolkit: 'outlook'});
  await assert.rejects(act('connect'));
  Object.assign(state, {toolkit: '', url: 'https://connect.composio.dev.evil.test/foo'});
  await assert.rejects(act('connect'));
  state.url = 'https://connect.composio.dev/link/test';
  const pending = (await act('connect')).pending!;
  const {id} = pending;
  await act('cancel', {id});
  await assert.rejects(act('poll', {id}));
  const again = (await act('connect')).pending!;
  t.mock.method(Date, 'now', () => again.expires + 10);
  await assert.rejects(act('poll', {id: again.id}));
  assert.equal((await act('status')).pending, undefined);
});

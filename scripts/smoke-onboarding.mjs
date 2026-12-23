// Real Pi, real provider SDK, local inference fixture. Never read the operator's login or sessions.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {spawn, execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium, _electron} from 'playwright-core';
import {MusterClient} from '../desktop/muster.mjs';

const root = path.resolve(import.meta.dirname, '..');
const bundle = path.resolve(process.argv[2] || '.data/release-runtime');
const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'muster-onboard-')));
const data = path.join(home, 'data');
const parent = path.join(home, 'work');
const repo = path.join(parent, 'payments');
const agent = path.join(home, '.pi/agent');
const codex = path.join(home, '.codex/sessions');
const screenshots = process.env.MUSTER_CAPTURE_DIR;
const env = {
  HOME: home,
  CFFIXED_USER_HOME: home,
  TMPDIR: home,
  MUSTER_DATA_DIR: data,
  PI_CODING_AGENT_DIR: agent,
  PATH: process.env.PATH,
  MUSTER_BUNDLED_TOOLS: path.join(bundle, 'tools'),
  MUSTER_WORKSPACE_ROOTS: home,
  PYTHON: path.join(bundle, 'python/bin/python3'),
  MUSTER_INBOX_DISABLED: '1',
  PI_SKIP_VERSION_CHECK: '1',
  PI_OFFLINE: '1',
  // Never claim the real login listener on 127.0.0.1:1455. No callback is needed for this failure fixture.
  PI_OAUTH_CALLBACK_HOST: '127.0.0.2',
};
let server, browser, app;
const calls = [];
const mock = createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const request = JSON.parse(raw);
  console.log('Local fixture inference', req.url);
  if (request.model === 'access-denied') {
    res.writeHead(401, {'content-type': 'application/json'});
    res.end(JSON.stringify({error: {message: 'Expired API token', type: 'authentication_error'}}));
    return;
  }
  const brief = request.tools?.some(t => t.function?.name === 'submit_brief');
  const learn = request.tools?.some(t => t.function?.name === 'submit_lessons');
  const followup = request.messages.some(m => m.role === 'tool');
  calls.push({learn, brief, raw, followup});
  const lesson = {
    ref: 'new',
    kind: 'how-to-work',
    later: 'Run any test suite',
    rule: 'Run the payment tests before shipping.',
    why: 'Release safety',
    how: 'npm test',
    scope: 'P1',
    evidence: ['c1'],
  };
  const args = {
    lessons: [lesson, {...lesson, scope: 'global', rule: 'Summarize all test failures first.', evidence: ['c2']}],
    retire: [],
    attention: [],
  };
  const delta =
    brief && !followup
      ? {tool_calls: [{index: 0, id: 'call_brief', type: 'function', function: {name: 'submit_brief', arguments: JSON.stringify({
          goal: 'Trace duplicate invoices in PAY-42.', check: 'Check retry handling.', verification: 'Replay a duplicate event.',
        })}}]}
      : learn && !followup
      ? {tool_calls: [{index: 0, id: 'call_1', type: 'function', function: {name: 'submit_lessons', arguments: JSON.stringify(args)}}]}
      : {content: 'READY'};
  res.writeHead(200, {'content-type': 'text/event-stream'});
  const send = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-smoke',
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: 'local-check',
          choices: [{index: 0, delta, finish_reason}],
        }) +
        '\n\n',
    );
  send({role: 'assistant'});
  send(delta);
  send({}, learn && !followup ? 'tool_calls' : 'stop');
  res.end('data: [DONE]\n\n');
});
const listen = async srv => {
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  return srv.address().port;
};
const button = (page, name) => page.getByRole('button', {name, exact: true});
let page;
async function shot(name) {
  if (!screenshots || !page) return;
  mkdirSync(screenshots, {recursive: true});
  const original = page.viewportSize();
  try {
    // The wizard scrolls inside the window. Include all fields in each capture.
    const section = page.locator('.onboarding section');
    if (await section.count()) {
      const height = await section.evaluate(element => Math.ceil(element.scrollHeight) + 180);
      await page.setViewportSize({...original, height: Math.max(original.height, height)});
    }
    await page.screenshot({path: path.join(screenshots, name + '.png')});
  } finally {
    await page.setViewportSize(original);
  }
}
try {
  env.MUSTER_COMPOSIO_BIN = path.join(home, 'composio-fixture');
  writeFileSync(env.MUSTER_COMPOSIO_BIN, '#!/bin/sh\nexec "' + process.execPath + '" "' +
    path.join(root, 'test/fixtures/work-apps.mjs') + '" "$@"\n', {mode: 0o700});
  const port = await listen(mock);
  const probe = createServer();
  const n = await listen(probe);
  probe.close();
  await once(probe, 'close');
  const base = 'http://127.0.0.1:' + n;
  Object.assign(env, {PORT: String(n), MUSTER_URL: base});
  for (const d of [agent, codex, repo, data]) mkdirSync(d, {recursive: true});
  execFileSync('git', ['init', '-q', repo]);
  writeFileSync(
    path.join(agent, 'models.json'),
    JSON.stringify({
      providers: {
        fixture: {
          baseUrl: 'http://127.0.0.1:' + port + '/v1',
          api: 'openai-completions',
          apiKey: 'fixture',
          models: [{id: 'local-check'}, {id: 'access-denied'}],
        },
      },
    }),
  );
  const t = new Date().toISOString();
  const pi = path.join(agent, 'sessions'),
    claude = path.join(home, '.claude/projects');
  for (const folder of [pi, claude]) mkdirSync(folder, {recursive: true});
  const piRows = [
    {type: 'session', version: 3, id: 'sample-pi', cwd: repo, timestamp: t},
    {type: 'message', id: 'm1', timestamp: t, message: {role: 'user', content: [{type: 'text', text: 'Recheck the nightly export'}]}},
  ];
  writeFileSync(path.join(pi, 'sample.jsonl'), piRows.map(x => JSON.stringify(x)).join('\n') + '\n');
  writeFileSync(
    path.join(claude, 'sample.jsonl'),
    JSON.stringify({
      type: 'user',
      sessionId: 'sample-claude',
      timestamp: t,
      cwd: repo,
      message: {role: 'user', content: 'Confirm invoice changes'},
    }) + '\n',
  );
  const event = (type, message, timestamp = t) => ({type: 'event_msg', timestamp, payload: {type, message}});
  writeFileSync(
    path.join(codex, 'fixture.jsonl'),
    [
      {type: 'session_meta', payload: {id: 'sample', cwd: parent}},
      event('user_message', 'EXCLUDED-PRIVATE', '2001-01-01T00:00:00Z'),
      event('user_message', 'Finish payment review'),
      event('agent_message', 'Checking payments.'),
      event('agent_message', 'Ticket PAY-42'),
      event('user_message', 'Run the payment tests before shipping.'),
      event('agent_message', 'The payment checks finished.'),
      event('user_message', 'Summarize all test failures first.'),
    ]
      .map(x => JSON.stringify(x))
      .join('\n') + '\n',
  );
  // Start with no Pi installation and an empty npm cache. The wizard must verify
  // the bundled release and retain the user's existing Pi configuration.
  Object.assign(env, {npm_config_offline: 'true', npm_config_cache: path.join(home, '.npm')});
  const settings = path.join(agent, 'settings.json');
  const original = JSON.stringify({theme: 'dark', packages: []});
  writeFileSync(settings, original);
  server = spawn(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      '--import',
      import.meta.resolve('../test/fixtures/onboarding-auth.mjs'),
      path.join(root, 'server/index.ts'),
    ],
    {
      env,
      cwd: home,
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  );
  for (let i = 0; i < 200; i++) {
    if (
      await fetch(base + '/api/health')
        .then(r => r.ok)
        .catch(() => false)
    )
      break;
    await delay(100);
  }
  browser = await chromium.launch({channel: 'chrome'});
  page = await browser.newPage({viewport: {width: 1180, height: 920}});
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => console.error(error.message));
  await page.goto(base);
  await page.locator('#password').fill(readFileSync(path.join(data, 'initial-password.txt'), 'utf8').trim());
  await page.locator('#password').press('Enter');
  await button(page, 'Set up workspace').waitFor();
  await page.locator('.discovery').getByText('1 file', {exact: true}).nth(2).waitFor();
  assert.equal(JSON.parse(readFileSync(path.join(data, 'setup.json'), 'utf8')).history, null);
  assert.equal(calls.length, 0);
  await shot('01-welcome');
  await button(page, 'Set up workspace').click();
  await button(page, 'Connect accounts').waitFor({timeout: 90000});
  const installed = JSON.parse(readFileSync(path.join(data, 'pi-runtime/installed.json'), 'utf8'));
  assert.equal(installed.fallback, true);
  assert.equal(Object.keys(installed.versions).length, 4);
  assert.equal(readFileSync(settings, 'utf8'), original);
  await shot('02-installation');
  await button(page, 'Connect accounts').click();
  await button(page, 'Sign in with ChatGPT').waitFor();
  assert.equal(await page.locator('.setup-other option[value="openai-codex"]').count(), 0);
  await shot('03-accounts');
  // A second desktop login revokes the first. Reproduce a relaunch in the
  // middle of an approval while keeping an independent browser window open.
  const desktop = new MusterClient({url: base, dataDir: data});
  await desktop.signIn();
  const act = async (body, token = desktop.token) =>
    fetch(base + '/api/setup/connection', {
      method: 'POST',
      headers: {origin: base, cookie: 'meta_session=' + token, 'content-type': 'application/json'},
      body: JSON.stringify(body),
    });
  const begin = {action: 'connect', provider: 'openai-codex', method: 'oauth'};
  const pending = (await (await act(begin)).json()).login;
  assert.equal(pending.state, 'waiting');
  await page.getByText('Sign-in is open in another Muster window').waitFor();
  const other = await page.request.post(base + '/api/setup/connection', {data: begin, headers: {origin: base}});
  const restricted = await other.json();
  assert.ok(restricted.otherLoginSeconds > 0 && restricted.otherLoginSeconds <= 300);
  assert(!restricted.login && !JSON.stringify(restricted).includes(pending.id));
  const deniedCancel = await page.request.post(base + '/api/setup/connection', {
    data: {action: 'cancel', id: pending.id},
    headers: {origin: base},
  });
  assert.equal(deniedCancel.status(), 400);
  const previous = desktop.token;
  await desktop.signIn();
  assert.equal((await act(begin, previous)).status, 401);
  const replacement = (await (await act(begin)).json()).login;
  assert.equal(replacement.state, 'waiting');
  assert.notEqual(replacement.id, pending.id);
  assert.equal((await act({action: 'cancel', id: pending.id})).status, 400);
  assert.equal((await act({action: 'cancel', id: replacement.id})).status, 200);
  await button(page, 'Sign in with ChatGPT').waitFor();
  console.log('Verified desktop session replacement, private prompts and automatic recovery in a second window.');
  await button(page, 'Sign in with ChatGPT').click();
  const open = page.getByRole('link', {name: /Open ChatGPT sign-in/});
  await open.waitFor();
  const first = new URL(await open.getAttribute('href'));
  assert.equal(first.origin, 'https://auth.openai.com');
  assert.ok(first.searchParams.get('state'));
  assert.equal(await page.locator('.setup-auth input:visible, .setup-auth select:visible').count(), 0);
  assert.equal(await page.getByLabel('Default model').count(), 0);
  await shot('03-browser');
  // Serve the error page locally. A provider error with no callback must leave
  // a recovery action in Muster, never a successful or tested account.
  await page
    .context()
    .route('https://auth.openai.com/**', route =>
      route.fulfill({contentType: 'text/html', body: '<p>Invalid authorization step.</p>'}),
    );
  const [denied] = await Promise.all([page.context().waitForEvent('page', {timeout: 5000}), open.click()]);
  await denied.getByText('Invalid authorization step.').waitFor();
  await denied.close();
  assert.equal(await open.count(), 0, 'The failed link should no longer be offered');
  assert.equal(await page.getByText(/Sign-in saved|Verified/).count(), 0);
  await page.getByText('Browser finished but Muster is still waiting?').click();
  await page.getByLabel('Authorization code or redirect URL').waitFor();
  const restarted = page.waitForResponse(
    response => response.url().endsWith('/api/setup/connection') && response.request().postDataJSON()?.action === 'connect',
  );
  await button(page, 'Restart ChatGPT sign-in').click();
  assert.ok((await restarted).ok());
  await open.waitFor();
  const second = new URL(await open.getAttribute('href'));
  assert(second.searchParams.get('state') !== first.searchParams.get('state'), 'Retry must replace the original sign-in');
  assert.equal(await page.locator('.setup-auth input:visible').count(), 0);
  await button(page, 'Use a device code').click();
  await page.getByText('TEST-ONLY').waitFor();
  assert.equal(await page.locator('.setup-auth input').count(), 0);
  await page.reload();
  await page.getByText('TEST-ONLY').waitFor();
  await button(page, 'Cancel sign-in').click();
  await button(page, 'Sign in with ChatGPT').waitFor();
  assert.equal(await page.getByText('TEST-ONLY').count(), 0);
  console.log('Verified fresh Codex links, manual fallback, offline device code, reload and cancellation.');
  await page.getByRole('button', {name: /OpenRouter API/}).click();
  await button(page, 'Use an API key').click();
  await button(page, 'Cancel sign-in').click();
  await button(page, 'Use an API key').click();
  const field = page.locator('input[name="answer"]');
  await field.fill('fake-offline-key');
  await button(page, 'Save API key').click();
  await page.getByText(/Sign-in saved\. Choose a model/).waitFor();
  assert(!JSON.stringify(JSON.parse(readFileSync(path.join(data, 'setup.json'), 'utf8'))).includes('fake-offline-key'));
  // A new service has no in-memory record of the login. Read only the disposable
  // fixture's Pi store in a separate process, with outbound fetches prohibited.
  execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), path.join(root, 'test/fixtures/saved-provider.mjs')], {
    cwd: home,
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  console.log('Verified saved account detection in a cold service without a provider request.');
  const models = page.getByLabel('Default model');
  await models.selectOption('fixture/access-denied');
  await button(page, 'Send test request').click();
  await page
    .getByText(/Check sign-in, access or quota/)
    .first()
    .waitFor({timeout: 80000});
  assert.equal(await page.getByText('✓ Verified', {exact: true}).count(), 0);
  await models.selectOption('fixture/local-check');
  await button(page, 'Send test request').click();
  await page.getByText('✓ Verified', {exact: true}).waitFor();
  await shot('03-provider');
  assert.equal(calls.length, 1);
  assert(!calls[0].raw.includes('payment review'));
  await button(page, 'Use this model').click();
  await page.locator('.discovery').getByText('1 file', {exact: true}).nth(2).waitFor();
  assert.equal(await page.locator('.discovery input:checked').count(), 3);
  await page.getByText('All projects · choose folders').click();
  await page.getByLabel('Project path').fill(parent);
  await button(page, 'Add folder').click();
  await button(page, repo).click();
  assert.equal(await page.getByLabel('Import messages from').inputValue(), '90');
  await shot('04-history');
  await page.setViewportSize({width: 390, height: 844});
  assert.ok(await page.locator('.onboarding').evaluate(el => el.scrollWidth <= el.clientWidth), 'mobile setup overflows');
  await shot('04-mobile');
  await page.setViewportSize({width: 1180, height: 920});
  await page.getByText('Learn from corrections · optional').click();
  await button(page, 'Build search and learn').click();
  await page.getByText('Preparing your workspace', {exact: true}).waitFor();
  await page.reload();
  await page.getByText(/Review 2 lessons/).waitFor({timeout: 65000});
  await shot('05-complete');
  await page.getByText(/Review 2 lessons/).click();
  await shot('05-lessons');
  await page.getByText(/Review 2 lessons/).click();
  assert.equal(calls.filter(c => c.learn && !c.followup).length, 1);
  assert(!calls.some(c => c.raw.includes('EXCLUDED-PRIVATE')));
  assert.equal(JSON.parse(readFileSync(path.join(data, 'lessons/lessons.json'), 'utf8')).learning, 'off');
  await button(page, 'Continue to work apps').click();
  await page.getByRole('heading', {name: 'Connect work apps'}).waitFor();
  await shot('05-apps');
  await button(page, 'Skip for now').click();
  const task = label => page.locator('.setup-task').filter({hasText: label});
  await page.getByLabel('Filter recent tasks').fill('shipping');
  await task('Finish payment review').waitFor();
  assert.equal(await task('Recheck the nightly export').count(), 0);
  await page.getByLabel('Filter recent tasks').fill('');
  await task('Recheck the nightly export').click();
  assert.equal(await page.getByLabel(/Continue in Muster/).isChecked(), true);
  await page.getByLabel(/Resume original/).check();
  assert.equal(await page.getByLabel(/Resume original/).isChecked(), true);
  await task('Confirm invoice changes').click();
  assert.equal(await page.getByLabel(/Resume original/).count(), 0);
  assert.equal(await page.getByLabel(/Continue in Muster/).isChecked(), true);
  await page.getByLabel(/Start related task/).check();
  await task('Finish payment review').click();
  assert.equal(await page.getByLabel('Working folder').inputValue(), repo);
  await shot('06-resume');
  await button(page, 'Open draft in Muster').click();
  await page.locator('.thread-bar').waitFor();
  await page.waitForURL(/thread=/);
  await page.waitForFunction(() => document.querySelector('.copilotKitInput textarea')?.value.includes('Summarize where we left off'));
  await page.getByText('Checking payments.', {exact: true}).filter({visible: true}).first().waitFor();
  await page.getByText('Loading messages…', {exact: true}).waitFor({state: 'hidden'});
  await page.getByRole('region', {name: 'Your workspace'}).waitFor();
  await shot('07-draft');
  await button(page, 'Browse history').click();
  await page.locator('.source-card').filter({hasText: 'Finish payment review'}).waitFor();
  assert.equal(await page.locator('.source-card').count(), 3, 'the sidebar should load the prepared history without a reload');
  await page.getByRole('button', {name: /^My work/}).first().click();
  await page.locator('.thread-card').filter({hasText: 'Finish payment review'}).waitFor();
  const thread = new URL(page.url()).searchParams.get('thread');
  const saved = JSON.parse(readFileSync(path.join(data, 'threads', thread + '.json'), 'utf8'));
  assert.equal(saved.cwd, repo);
  assert.equal(saved.origin.action, 'split');
  assert(!JSON.stringify(saved).includes('EXCLUDED-PRIVATE'));
  await page.goto(base);
  await page.waitForURL('**/*thread=' + thread);
  await page.locator('.thread-bar').waitFor();
  assert.equal(calls.filter(c => !c.followup).length, 2);
  const editor = page.locator('.copilotKitInput textarea');
  await editor.fill('Reply READY to verify project context.');
  await editor.press('Enter');
  await page.getByText('READY', {exact: true}).filter({visible: true}).first().waitFor();
  const after = JSON.parse(readFileSync(path.join(data, 'threads', thread + '.json'), 'utf8'));
  assert.equal(after.appliedLessons?.length, 2, 'the two relevant lessons should be injected into the real Pi prompt');
  const inference = calls.at(-1).raw;
  assert(inference.includes('Run the payment tests before shipping.') && inference.includes('Summarize all test failures first.'));
  assert(!inference.includes('EXCLUDED-PRIVATE'));
  console.log(
    'Verified installation, private API-key flow, model test, 90-day scope, nested repository, project/global learning, draft and return visit.',
  );
  // A newly installed renderer can be talking to a service from the previous build.
  await page.route('**/api/status', async route => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.workApps;
    await route.fulfill({response, json});
  });
  await page.reload();
  await button(page, 'App menu').click();
  await page.locator('.app-menu').getByRole('button', {name: /^Work apps/}).click();
  await page.getByText(/This service predates Work apps/).waitFor();
  await button(page, 'Return to workspace').click();
  await page.unroute('**/api/status');
  console.log('Verified that the previous service can return to work without writing an unsupported setup step.');
  if (process.platform === 'darwin' && process.argv.includes('--desktop')) {
    mkdirSync(path.join(home, '.config/muster'), {recursive: true});
    writeFileSync(path.join(home, '.config/muster/desktop.json'), JSON.stringify({url: base, dataDir: data}));
    app = await _electron.launch({
      args: [path.join(root, 'test/fixtures/queue-desktop.mjs')],
      env: {...env, MUSTER_FIXTURE_HOME: home},
      executablePath: path.join(root, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    });
    const win = await app.firstWindow();
    await win
      .locator('.thread-card')
      .filter({hasText: /Finish payment review|Reply READY|Summarize all test/})
      .first()
      .waitFor({timeout: 12000})
      .catch(async error => {
        console.error((await win.locator('body').innerText()).slice(0, 450));
        throw error;
      });
    await button(win, 'App menu').click();
    await win.getByText('Workspace setup', {exact: false}).first().click();
    await win.getByText('Connect your AI accounts').waitFor();
    // Count browser launches without opening or logging an authorization URL.
    await app.evaluate(({shell}) => {
      globalThis.signInTabs = 0;
      shell.openExternal = async value => {
        const url = new URL(value);
        if (url.origin === 'https://auth.openai.com' && url.pathname === '/oauth/authorize') globalThis.signInTabs++;
      };
    });
    await button(win, 'Sign in with ChatGPT').click();
    await win.getByText('Waiting for ChatGPT').waitFor();
    await win.getByText(/Finish signing in through your browser/).waitFor();
    if (screenshots) await win.screenshot({path: path.join(screenshots, '03-mac-browser.png')});
    await delay(1400);
    assert.equal(await app.evaluate(() => globalThis.signInTabs), 1, 'Polling must not reopen the browser');
    await button(win, 'Cancel sign-in').click();
    await win.getByRole('button', {name: /OpenRouter API/}).click();
    await win.getByText('Change account', {exact: true}).click();
    await button(win, 'Use an API key').click();
    await win.locator('input[name="answer"]').waitFor();
    await button(win, 'Cancel sign-in').click();
    await button(win, 'Return to workspace').click();
    await button(win, 'App menu').click();
    await win.locator('.app-menu').getByRole('button', {name: /^Work apps/}).click();
    const count = calls.length;
    const capture = async name => {
      if (screenshots) await win.screenshot({path: path.join(screenshots, name + '.png')});
    };
    await button(win, 'Connect Slack').waitFor();
    await capture('08-mac-apps');
    await button(win, 'Connect Slack').click();
    await button(win, 'Continue with Composio').click();
    await win.getByText('123456', {exact: true}).waitFor();
    await win.getByRole('link', {name: /Sign in to Composio/}).click();
    await win.getByRole('link', {name: /Authorize Slack/}).click();
    await win.getByText(/Example workspace · Rae/).waitFor();
    await button(win, 'Preview Slack').click();
    await win.getByText(/PAY-42 Can/).waitFor();
    await capture('09-mac-preview');
    await win.locator('.setup-task').filter({hasText: 'PAY-42'}).click();
    await win.locator('.setup-task').filter({hasText: 'Finish payment review'}).click();
    assert.equal(await win.getByLabel('Filter recent tasks').inputValue(), 'PAY-42');
    assert.equal(await win.getByLabel('Working folder').inputValue(), repo);
    assert.match(await win.getByLabel('First message').inputValue(), /PAY-42/);
    assert.equal(calls.length, count, 'preview must not send model requests');
    await win.getByText('Turn this into a task brief with AI').click();
    await button(win, 'Send text for a brief').click();
    await button(win, 'Add brief to draft').waitFor({timeout: 85000});
    assert.equal(calls.filter(c => c.brief && !c.followup).length, 1);
    const request = calls.find(c => c.brief).raw;
    assert(request.includes('PAY-42') && !request.includes('OTHER-PRIVATE') && !request.includes('Checking payments.'));
    await capture('10-mac-brief');
    await button(win, 'Add brief to draft').click();
    await button(win, 'Open draft in Muster').click();
    await win.waitForFunction(() => document.querySelector('.copilotKitInput textarea')?.value.includes('Trace duplicate invoices'));
    await capture('11-mac-draft');
    console.log('Verified Mac work app login, account selection, preview, local ticket matching, scoped AI brief and unsent draft.');
    await app.close();
    app = undefined;
    console.log('Verified Mac sign-in, shared workspace and setup re-entry.');
  }
} catch (error) {
  console.error(error.message);
  if (page)
    console.error(
      (
        await page
          .locator('main')
          .innerText()
          .catch(() => '')
      ).slice(-800),
    );
  throw error;
} finally {
  await shot('last').catch(() => {});
  await app?.close().catch(() => {});
  await browser?.close();
  server?.kill();
  mock.close();
  if (server && server.exitCode === null) await Promise.race([once(server, 'close'), delay(2000)]);
  rmSync(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
}

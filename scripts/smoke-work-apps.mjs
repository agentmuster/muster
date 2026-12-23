// Launch the real Mac renderer against an empty profile. No developer accounts, network sign-ins or feeds.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, realpathSync, existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {_electron} from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'muster-empty-')));
const data = path.join(home, 'data');
// Set MUSTER_TEST_APP to exercise a packaged renderer. --check-cli explicitly allows
// downloading the real connector and starting (but never approving) a disposable login.
const packaged = process.env.MUSTER_TEST_APP;
const liveCli = process.argv.includes('--check-cli');
const shots = process.env.MUSTER_CAPTURE_DIR;
const cli = path.join(home, 'composio');
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const {port} = probe.address();
probe.close();
await once(probe, 'close');
const url = 'http://127.0.0.1:' + port;
const env = {
  HOME: home,
  TMPDIR: home,
  CFFIXED_USER_HOME: home,
  PATH: process.env.PATH,
  MUSTER_FIXTURE_HOME: home,
  MUSTER_DATA_DIR: data,
  MUSTER_WORKSPACE_ROOTS: home,
  PORT: String(port),
  MUSTER_URL: url,
  ...(liveCli ? {} : {MUSTER_COMPOSIO_BIN: cli}),
  MUSTER_INBOX_DISABLED: '1',
  PI_BIN: path.join(root, 'test/fake-pi.mjs'),
  MUSTER_EXISTING_PI: '1',
  PI_CODING_AGENT_DIR: path.join(home, '.pi/agent'),
  MUSTER_MODULE_REGISTRIES: 'file:///nonexistent-muster-registry',
};
let server, app, page;
const button = name => page.getByRole('button', {name, exact: true});
const capture = async name => {
  if (shots) {
    mkdirSync(shots, {recursive: true});
    await page.screenshot({path: path.join(shots, name + '.png')});
  }
};
try {
  mkdirSync(path.join(home, '.config/muster'), {recursive: true});
  writeFileSync(path.join(home, '.config/muster/desktop.json'), JSON.stringify({url, dataDir: data}));
  writeFileSync(
    cli,
    '#!/bin/sh\nexec "' + process.execPath + '" "' + path.join(root, 'test/fixtures/work-apps.mjs') + '" "$@"\n',
    {mode: 0o700},
  );
  // Keep the fixture unavailable until the user has seen the install disclosure.
  if (!liveCli) renameSync(cli, cli + '.fixture');
  const service = process.env.MUSTER_TEST_SERVICE;
  const node = service ? path.join(service, 'node/bin/node') : process.execPath;
  const loader = service ? path.join(service, 'service/node_modules/tsx/dist/loader.mjs') : import.meta.resolve('tsx');
  const entry = path.join(service ? path.join(service, 'service') : root, 'server/index.ts');
  if (service) env.PYTHON = path.join(service, 'python/bin/python3');
  server = spawn(node, ['--import', loader, entry], {cwd: home, env, stdio: ['ignore', 'ignore', 'inherit']});
  for (let i = 0; i < 200; i++) {
    if (
      await fetch(url + '/api/health')
        .then(r => r.ok)
        .catch(() => false)
    )
      break;
    await delay(100);
  }
  app = await _electron.launch({
    env,
    args: [
      ...(packaged ? [] : [path.join(root, 'test/fixtures/queue-desktop.mjs')]),
      '--user-data-dir=' + path.join(home, 'profile'),
    ],
    executablePath: packaged || path.join(root, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await app.evaluate(({shell}) => {
    globalThis.approvals = [];
    shell.openExternal = async url => globalThis.approvals.push(new URL(url).hostname);
  });
  await page.getByText(/No prior tool sessions/).waitFor();
  await capture('12-mac-fresh');
  await button('Set up workspace').click();
  await button('Connect accounts').click();
  await button('Continue without a provider').click();
  await button('Connect Microsoft Teams').waitFor();
  await page.getByText(/your own Composio account/).waitFor();
  await page.getByRole('link', {name: /Free plan available/}).waitFor();
  assert(!existsSync(path.join(data, 'work-apps')));
  await page.reload();
  await button('Connect Microsoft Teams').click();
  await button('Install and connect').waitFor();
  assert(!existsSync(path.join(data, 'work-apps')));
  if (!liveCli) renameSync(cli + '.fixture', cli);
  await button('Install and connect').click();
  await page.getByRole('link', {name: /Sign in to Composio/}).waitFor({timeout: liveCli ? 150000 : 15000});
  await page.getByText(/Already approved in the browser/).click();
  await button('Check approval').waitFor();
  await button('Cancel connection').click();
  await button('Connect Microsoft Teams').waitFor();
  await capture('13-mac-optional');
  if (liveCli) {
    await button('Skip for now').click();
    await button('Open workspace').click();
    await button('App menu').waitFor();
    assert.deepEqual(await app.evaluate(() => globalThis.approvals), []);
    console.log('Verified managed Composio CLI installation and live, unapproved browser sign-in cancellation.');
  } else {
    for (const [name, text] of [
      ['Microsoft Teams', 'Review our launch checklist'],
      ['Outlook', 'Please review the fix'],
      ['Confluence', 'Deploy the API'],
    ]) {
      await button('Connect ' + name).click();
      if (name === 'Microsoft Teams') {
        await page.getByRole('link', {name: /Sign in to Composio/}).click();
        await page.getByText(/Muster checks automatically/).waitFor();
        await page.getByText(/work or school account/).waitFor();
      }
      await page.getByRole('link', {name: new RegExp('Authorize ' + name)}).click();
      await button('Preview ' + name).click();
      await page.getByText(text, {exact: true}).waitFor();
      if (name === 'Confluence') {
        await capture('14-mac-page');
        await page.getByText(text, {exact: true}).click();
      } else await button('Back to apps').click();
    }
    assert.deepEqual(await app.evaluate(() => globalThis.approvals), [
      'dashboard.composio.dev',
      'connect.composio.dev',
      'connect.composio.dev',
      'connect.composio.dev',
    ]);
    await button('Open draft in Muster').waitFor();
    assert.match(await page.getByLabel('First message').inputValue(), /Release notes/);
    await button('Open draft in Muster').click();
    await page.waitForFunction(() => document.querySelector('.copilotKitInput textarea')?.value.includes('Deploy the API'));
    const state = JSON.parse(readFileSync(path.join(data, 'setup.json'), 'utf8'));
    assert.equal(state.step, 'ready');
    assert.deepEqual(state.history.sources, []);
    assert(!existsSync(path.join(data, 'modules/inbox.json')));
    await button('App menu').click();
    await page
      .locator('.app-menu')
      .getByRole('button', {name: /^Work apps/})
      .click();
    await button('Manage Outlook').click();
    page.once('dialog', d => d.accept());
    await button('Disconnect').click();
    await button('Connect Outlook').waitFor();
    await button('Manage Microsoft Teams').click();
    await page.getByText('Bring new requests into Inbox').click();
    await button('Review Inbox module').click();
    const search = page.getByPlaceholder('Search modules');
    await search.waitFor();
    assert.equal(await search.inputValue(), 'microsoft-teams');
    console.log(
      'Verified empty Mac profile, reload, cancellation, Teams, Outlook, Confluence, no automatic sync, unsent draft and module handoff.',
    );
  }
} catch (e) {
  if (page && !liveCli)
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-660),
    );
  throw e;
} finally {
  await app?.close().catch(() => {});
  server?.kill();
  if (server && server.exitCode === null) await Promise.race([once(server, 'close'), delay(2000)]);
  rmSync(home, {recursive: true, force: true, maxRetries: 5});
}

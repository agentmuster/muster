// Run after building both renderers. Only loopback, a disposable account and the fixture Pi are used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium, _electron} from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const home = mkdtempSync(path.join(tmpdir(), 'muster-queue-'));
const env = {HOME: home, CFFIXED_USER_HOME: home, MUSTER_FIXTURE_HOME: home, PATH: process.env.PATH, TMPDIR: home};
const data = path.join(home, 'data');
const portProbe = createServer().listen(0, '127.0.0.1');
await once(portProbe, 'listening');
const {port} = portProbe.address();
portProbe.close();
await once(portProbe, 'close');
const origin = 'http://127.0.0.1:' + port;
const button = (page, name) => page.getByRole('button', {name, exact: true});
const mac = process.platform === 'darwin';
let server, browser, desktop;
const errors = [];

async function until(check, message) {
  for (let n = 0; n < 150; n++) {
    if (await check()) return;
    await delay(100);
  }
  throw Error(message);
}

async function launch(preview) {
  const started = performance.now();
  desktop = await _electron.launch({
    executablePath: path.join(root, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: [path.join(root, 'test/fixtures/queue-desktop.mjs'), ...(preview ? ['--preview'] : [])],
    env, timeout: 15000,
  });
  const page = await desktop.firstWindow();
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => errors.push(err.message));
  if (preview) {
    await page.getByText('Offline preview', {exact: true}).waitFor();
    assert.equal(new URL(page.url()).origin, 'http://muster.invalid');
    await page.locator('.mac-row').filter({hasText: 'Check webhook retries'}).click();
    await page.locator('.queue-summary').waitFor();
    console.log('Offline preview ready before starting service, ms', Math.round(performance.now() - started));
    await page.locator('.composer textarea').fill('Sample follow-up');
    await button(page, 'Queue message').click();
    await page.getByText('Sample follow-up', {exact: true}).waitFor();
    await page.getByTitle('Stop', {exact: true}).click();
    await button(page, 'Resume queue').click();
    await page.locator('.mac-user').filter({hasText: 'Sample follow-up'}).waitFor();
    await desktop.close();
    desktop = undefined;
  }
  return page;
}

async function exercise(page, label, isMac, mobile) {
  console.log('Checking', label);
  const editor = page.locator(isMac ? '.composer textarea' : '.copilotKitInput textarea');
  const select = async text => {
    if (mobile) await page.getByRole('button', {name: /^Toggle sessions/}).click();
    await page.locator(isMac ? '.mac-row' : '.thread-card').filter({hasText: text}).first().click();
  };
  const title = 'Stream export checks ' + label;
  const id = await post('/threads', {cwd: home, automatic: false}).then(t => t.id);
  const route = '/threads/' + id;
  const read = () => api(route);
  await post(route + '/run', {prompt: title});
  await until(async () => (await read()).run?.status === 'running', 'no running job');
  if (isMac) await select(title);
  else await page.goto(origin + '/?thread=' + id);
  await page.getByText(/Checking the sample export/).first().waitFor();
  const queued = page.locator('.queue-text');
  const queue = async text => {
    await editor.fill(text);
    await button(page, 'Queue message').waitFor();
    await editor.press('Enter');
    await queued.filter({hasText: text}).waitFor();
    await until(async () => (await editor.inputValue()) === '', 'draft not cleared after acknowledgement');
  };
  if (mobile) {
    // A failed submission must leave the same draft editable when the service comes back.
    await page.context().setOffline(true);
    await editor.fill('Temporary outage');
    await button(page, 'Queue message').tap();
    await button(page, 'Dismiss error').waitFor();
    assert.equal(await editor.inputValue(), 'Temporary outage');
    await page.context().setOffline(false);
    await button(page, 'Dismiss error').click();
  }
  await queue('First follow-up');
  // Simulate a second device queueing a message with an image while this renderer is open.
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  await post(route + '/queue', {text: 'Remove me', images: [
    {type: 'image', source: {type: 'data', value: pixel, mimeType: 'image/png'}},
  ]});
  await page.waitForFunction(() => document.querySelector('.queue-images img')?.naturalWidth === 1);
  await queue('Send immediately');
  await queue('Last follow-up');
  assert.deepEqual(await queued.allTextContents(), ['First follow-up', 'Remove me', 'Send immediately', 'Last follow-up']);
  await page.locator('.queue-summary').press('Enter');
  assert.equal(await queued.count(), 0);
  await page.locator('.queue-summary').press('Enter');
  await editor.fill('Draft for ' + label);
  if (isMac) {
    await page.getByTitle('Changes and activity').click();
    const divider = page.getByRole('separator', {name: 'Resize inspector'});
    const width = () => page.locator('.mac-inspector').evaluate(el => el.offsetWidth);
    const before = await width();
    await divider.press('ArrowLeft');
    assert.equal(await width(), before + 24);
    const rect = await divider.boundingBox();
    await page.mouse.move(rect.x + 5, rect.y + 40);
    await page.mouse.down();
    await page.mouse.move(rect.x + 25, rect.y + 40);
    await page.mouse.up();
    assert.ok(await width() < before + 24);
    await button(page, 'Expand inspector').click();
    await button(page, 'Restore inspector').click();
    const resized = await width();
    await button(page, 'Close inspector').click();
    await page.getByTitle('Changes and activity').click();
    await divider.waitFor();
    assert.equal(await width(), resized);
    await button(page, 'Close inspector').click();
  }
  await select('Other fixture');
  await page.waitForURL('**/*thread=' + other);
  await editor.waitFor();
  assert.equal(await editor.inputValue(), '');
  assert.equal(await queued.count(), 0);
  await editor.fill('Independent draft');
  await select(title);
  await queued.first().waitFor();
  assert.equal(await editor.inputValue(), 'Draft for ' + label);
  const row = text => page.locator('.queue-panel li').filter({hasText: text});
  await button(row('Remove me'), 'Remove from the queue').click();
  await row('Remove me').waitFor({state: 'detached'});
  await button(row('Send immediately'), 'Send now').click();
  await row('Send immediately').waitFor({state: 'detached'});
  assert.deepEqual(await queued.allTextContents(), ['First follow-up', 'Last follow-up']);
  assert.equal(await editor.inputValue(), 'Draft for ' + label);
  await (isMac ? page.getByTitle('Stop', {exact: true}) : button(page, 'Stop job')).click();
  await button(page, 'Resume queue').waitFor();
  assert.equal(await editor.inputValue(), 'Draft for ' + label);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.reload();
  await button(page, 'Resume queue').click();
  await until(async () => {
    const t = await read();
    return !t.queue.length && t.run.status === 'completed' && t.messages.at(-1)?.role === 'assistant';
  }, 'queue did not drain');
  await page.getByText('Last follow-up', {exact: true}).waitFor();
  const expected = [title, 'Send immediately', 'First follow-up', 'Last follow-up'];
  const saved = (await read()).messages.filter(m => m.role === 'user');
  assert.deepEqual(saved.map(m => m.content), expected);
  assert.equal(new Set(saved.map(m => m.id)).size, expected.length);
  await page.reload();
  for (const text of expected.slice(1)) {
    const message = page.getByText(text, {exact: true});
    await message.waitFor();
    assert.equal(await message.count(), 1);
  }
  assert.equal(await queued.count(), 0);
  console.log('Passed', label);
  return id;
}

let cookie, other;
async function api(route, body) {
  const res = await fetch(origin + '/api' + route, {
    signal: AbortSignal.timeout(10000),
    method: body ? 'POST' : 'GET', headers: {origin, cookie: cookie || '', 'content-type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(res.ok, route + ' ' + res.status);
  if (route === '/login') cookie = res.headers.get('set-cookie').split(';')[0];
  return res.json();
}
const post = (route, body) => api(route, body);
try {
  if (mac) await launch(true);
  server = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), path.join(root, 'server/index.ts')], {
    cwd: home,
    env: {
      ...env, PORT: String(port), MUSTER_ALLOWED_HOSTS: '127.0.0.1:' + port,
      MUSTER_DATA_DIR: data, MUSTER_WORKSPACE_ROOTS: home, MUSTER_INBOX_DISABLED: '1',
      MUSTER_MODULE_REGISTRIES: 'file:///nonexistent-muster-registry',
      PI_BIN: path.join(root, 'test/fake-pi.mjs'), FAKE_PI_SCENARIO: 'queue',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await until(() => fetch(origin + '/api/health').then(r => r.ok, () => false), 'service unavailable');
  const password = readFileSync(path.join(data, 'initial-password.txt'), 'utf8').trim();
  await post('/login', {password});
  other = (await post('/threads', {cwd: home, automatic: false})).id;
  await post('/threads/' + other + '/run', {prompt: 'Other fixture'});
  browser = await chromium.launch({channel: 'chrome'});
  const web = await browser.newPage({viewport: {width: 1440, height: 900}});
  web.setDefaultTimeout(10000);
  web.on('pageerror', err => errors.push(err.message));
  await web.goto(origin);
  const login = web.locator('input[type=password]');
  await login.fill(password);
  await login.press('Enter');
  await button(web, 'App menu').waitFor();
  await exercise(web, 'wide web', false, false);
  const phone = await browser.newPage({
    isMobile: true, hasTouch: true, viewport: {width: 390, height: 844},
    storageState: await web.context().storageState(),
  });
  phone.setDefaultTimeout(10000);
  phone.on('pageerror', err => errors.push(err.message));
  await exercise(phone, 'mobile web', false, true);
  await phone.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cached = await phone.evaluate(async () => {
    const cache = await caches.open('muster-shell-v1');
    return (await cache.keys()).map(req => new URL(req.url).pathname);
  });
  assert.deepEqual(cached.sort(), ['/icons/icon-192.png', '/offline.html']);
  await phone.context().setOffline(true);
  await phone.reload();
  await phone.getByText("Can't reach your desktop").waitFor();
  await phone.context().setOffline(false);
  await phone.getByRole('link', {name: 'Try again'}).tap();
  await button(phone, 'App menu').waitFor();
  console.log('Mobile offline shell and recovery passed');
  if (mac) {
    mkdirSync(path.join(home, '.config/muster'), {recursive: true});
    writeFileSync(path.join(home, '.config/muster/desktop.json'), JSON.stringify({url: origin, dataDir: data}));
    const page = await launch(false);
    const id = await exercise(page, 'Mac', true, false);
    await web.goto(origin + '/?thread=' + id);
    await web.getByText('Last follow-up', {exact: true}).waitFor();
    assert.equal(await web.getByText('Send immediately', {exact: true}).count(), 1);
    console.log('Web reopened the Mac thread');
  }
  assert.deepEqual(errors, []);
} finally {
  await desktop?.close();
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, 'exit');
  }
  rmSync(home, {recursive: true, force: true, maxRetries: 10, retryDelay: 200});
}

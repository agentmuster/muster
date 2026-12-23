// Run after building both renderers. Only loopback, a disposable account and the fixture Pi are used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {createServer as serveFixture} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {seedActions, checkActions} from './smoke-actions.mjs';
import {checkFirstImport} from './smoke-history.mjs';
import {checkModule} from './smoke-module.mjs';
import {mcpFixture} from '../test/fixtures/mcp.ts';
import {chromium, _electron} from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const home = mkdtempSync(path.join(process.platform === 'darwin' ? '/private/tmp' : tmpdir(), 'muster-sample-'));
const env = {HOME: home, CFFIXED_USER_HOME: home, MUSTER_FIXTURE_HOME: home, PATH: process.env.PATH, TMPDIR: home};
const data = path.join(home, 'data');
const adapter = mcpFixture(home);
const driver = path.join(home, 'pi-driver');
writeFileSync(
  driver,
  `#!/bin/sh
case " $* " in
  *" --no-extensions "*" --mcp-config "*) exec "$FIXTURE_ADAPTER" "$@" ;;
  *) exec "$FIXTURE_PI" "$@" ;;
esac
`,
  {mode: 0o700},
);
const portProbe = createServer().listen(0, '127.0.0.1');
await once(portProbe, 'listening');
const {port} = portProbe.address();
portProbe.close();
await once(portProbe, 'close');
const origin = 'http://127.0.0.1:' + port;
const button = (page, name) => page.getByRole('button', {name, exact: true});
const mac = process.platform === 'darwin';
let server, browser, desktop, viewer, fixture, target;
const errors = [];

async function until(check, message) {
  for (let n = 0; n < 150; n++) {
    if (await check()) return;
    await delay(100);
  }
  throw Error(message);
}

const capture = async (page, name) => {
  const output = process.env.MUSTER_CAPTURE_DIR;
  if (!output) return;
  mkdirSync(output, {recursive: true});
  await page.screenshot({path: path.join(output, name + '.png')});
};

async function panels(page, onMac) {
  const name = onMac ? 'mac' : 'web';
  const close = async () => button(page, onMac ? 'Close inspector' : 'Close').click();
  for (const [label, selector] of [
    ['Actions', 'Actions'],
    ['Modules', 'Modules'],
    ['MCP connections', 'MCP connections'],
    ['Learnings', 'Learnings'],
    ['Automations', 'Automations'],
  ]) {
    if (label === 'Modules' || label === 'MCP connections') {
      await button(page, 'App menu').click();
      await page
        .locator('.app-menu .menu-item')
        .filter({hasText: new RegExp('^' + label)})
        .first()
        .click();
    } else await button(page, label).click();
    await page.getByRole('dialog', {name: selector, exact: true}).waitFor();
    await delay(300);
    if (label === 'Modules') {
      await page.getByRole('tab', {name: 'Browse'}).click();
      await page.locator('.module-browse-bar button').click();
      await page.getByPlaceholder('Search modules').fill('sample');
      await capture(page, name + '-registry');
      await page.getByRole('tab', {name: /Installed/}).click();
    }
    if (label === 'MCP connections') {
      const row = page.locator('.mcp-connection').filter({has: page.getByText('acme', {exact: true})});
      await button(row, 'Disable').click();
      await button(row, 'Enable').click();
      await button(row, 'Check connection').click();
      await row.getByText(/Last check passed/).waitFor();
      assert.doesNotMatch(await row.innerText(), /dummy-private|access-value/);
      const dialog = page.locator('.mcp-operation');
      await button(row, 'Sign in again').click();
      await dialog.locator('a').waitFor();
      assert.equal(await dialog.locator('a').getAttribute('href'), adapter.approval);
      if (onMac) {
        await desktop.evaluate(({shell}) => {
          globalThis.approvalLinks = [];
          shell.openExternal = async (url) => {
            globalThis.approvalLinks.push(url);
          };
        });
        await dialog.locator('a').click();
        await until(
          () => desktop.evaluate((_, url) => globalThis.approvalLinks.includes(url), adapter.approval),
          'MCP approval link did not reach the browser',
        );
      } else {
        await page
          .context()
          .route('https://acme.example/**', (route) => route.fulfill({contentType: 'text/html', body: '<p>Sample approval</p>'}));
        const [approval] = await Promise.all([page.context().waitForEvent('page'), dialog.locator('a').click()]);
        await approval.waitForURL(adapter.approval);
        await approval.close();
      }
      await button(dialog, 'Cancel').click();
      await dialog.waitFor({state: 'hidden'});
      await button(row, 'Sign in again').click();
      await dialog.locator('summary').click();
      await dialog.getByLabel('OAuth callback address').fill(adapter.callback);
      await button(dialog, 'Complete sign-in').click();
      await dialog.waitFor({state: 'hidden'});
      await button(page, 'Add server').click();
      const add = page.locator('.mcp-add');
      await button(add, 'Cancel').click();
      await button(page, 'Add server').click();
      await add.getByLabel('Name').fill('sample-' + name);
      await add.getByLabel('MCP URL').fill('https://sample-' + name + '.example/mcp');
      await add.locator('select').selectOption('none');
      await button(add, 'Save server').click();
      await page.getByText('sample-' + name, {exact: true}).waitFor();
    }
    if (label === 'Automations') {
      await button(page, 'Weekday summary').click();
      await button(page, 'Save disabled draft').click();
      await button(page, 'Turn on').first().waitFor();
      assert.equal(
        (await api('/automations')).automations.every((a) => !a.enabled),
        true,
      );
      await button(page, 'Export template').first().click();
      await button(page, 'Download template').waitFor();
    }
    await capture(page, name + '-management-' + label.toLowerCase().replaceAll(' ', '-'));
    await close();
  }
  await checkModule({page, home, name, button, close, capture});
  await page.keyboard.press('Control+Backquote');
  await page.locator('.terminal-panel').waitFor();
  await delay(300);
  await capture(page, name + '-terminal');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Turn on terminal').click();
  await page.locator('.terminal-view').waitFor();
  await page.locator('.terminal-status').waitFor({state: 'hidden'});
  await page.locator('.xterm-helper-textarea').focus();
  await page.keyboard.type('echo muster-terminal-check');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent?.includes('muster-terminal-check'));
  const term = page.locator('.xterm-helper-textarea');
  await term.pressSequentially('sleep 25');
  await term.press('Enter');
  await delay(180);
  await page.getByTitle('Ctrl+C', {exact: true}).click();
  await term.pressSequentially('obsolete');
  await button(page, 'Ctrl').click();
  await term.press('u');
  await page.locator('.terminal-keys button[aria-pressed=false]').waitFor();
  await term.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', "printf 'paste-%s\\n' confirmed");
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
  });
  await term.press('Enter');
  await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent?.includes('paste-confirmed'));
  await button(page, 'New terminal').click();
  await button(page, 'Close terminal 2').waitFor();
  const terminalOne = page.locator('.terminal-tabs [role=tab]').first();
  await terminalOne.click();
  assert.equal(await terminalOne.getAttribute('aria-selected'), 'true');
  await button(page, 'Hide terminal').click();
  await button(page, 'Terminal').click();
  await button(page, 'Close terminal 2').waitFor();
  assert.equal(await page.locator('.terminal-tabs [role=tab]').count(), 2);
  for (const index of [2, 1]) {
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Close terminal ' + index).click();
    await button(page, 'Close terminal ' + index).waitFor({state: 'hidden'});
  }
  await button(page, 'Turn off terminal').click();
  await button(page, 'Turn on terminal').waitFor();
  await button(page, 'Hide terminal').click();
  // The fixture can inject a failed attach without having to hang a real Chrome renderer.
  await page.addInitScript(() => {
    if (!location.pathname.includes('viewer')) return;
    const Base = WebSocket;
    window.WebSocket = class extends Base {
      constructor(...args) {
        super(...args);
        window.fixtureSocket = this;
      }
    };
  });
  await button(page, 'Open BrowserOS').click();
  await page.locator('.browser-panel iframe').waitFor();
  assert.equal((await api('/status')).takeover, true);
  const remote = page.frameLocator('.browser-panel iframe');
  const url = 'http://127.0.0.1:' + fixture.address().port;
  await target.goto(url + '/review');
  await remote.locator('#refresh').click();
  const option = remote.locator('#tabs option').filter({hasText: 'Sample export'}).first();
  await option.waitFor({state: 'attached'});
  await remote.locator('#tabs').selectOption(await option.getAttribute('value'));
  await remote.locator('#notice').filter({hasText: 'Human control active'}).waitFor();
  const layout = remote.locator('#layout');
  const initial = await layout.innerText();
  await layout.click();
  assert.notEqual(await layout.innerText(), initial);
  await layout.click();
  await remote.locator('#screen').dispatchEvent('wheel', {ctrlKey: true, deltaY: -60, clientX: 160, clientY: 220});
  await remote.locator('#fit').click();
  await remote.locator('#fit').waitFor({state: 'hidden'});
  await remote.locator('#url').fill(url + '/input');
  await remote.locator('#go').click();
  await target.waitForURL('**/input');
  await target.locator('input').waitFor();
  await remote.locator('#notice').filter({hasText: 'Human control active'}).waitFor();
  await target.evaluate(() => {
    const pad = document.createElement('button');
    pad.id = 'pointer-pad';
    pad.style = 'position:fixed;left:40vw;top:40vh;width:20vw;height:20vh';
    pad.textContent = 'Tap';
    pad.onclick = () => (pad.textContent = pad.textContent === 'Tap' ? 'One' : 'Two');
    document.body.append(pad);
  });
  await remote.locator('#screen').click();
  await target.locator('#pointer-pad').filter({hasText: 'One'}).waitFor();
  await remote.locator('#screen').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const touch = new Touch({identifier: 1, target: el, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2});
    for (const type of ['touchstart', 'touchend'])
      el.dispatchEvent(
        new TouchEvent(type, {bubbles: true, cancelable: true, touches: type === 'touchstart' ? [touch] : [], changedTouches: [touch]}),
      );
  });
  await target.locator('#pointer-pad').filter({hasText: 'Two'}).waitFor();
  await target.locator('#pointer-pad').evaluate((el) => el.remove());
  await target.locator('input').focus();
  await target.waitForFunction(() => document.activeElement === document.querySelector('input'));
  await remote.locator('#text').fill('Checked!');
  await remote.locator('#typing button').first().click();
  await until(async () => (await target.locator('input').inputValue()) === 'Checked!', 'viewer did not enter fixture text');
  assert.equal(await remote.locator('#text').inputValue(), '');
  await remote.locator('#back').click();
  await until(async () => (await target.locator('input').inputValue()) === 'Checked', 'viewer backspace did not reach the fixture');
  await remote.locator('#tab').click();
  await until(async () => target.locator('button').evaluate((el) => document.activeElement === el), 'viewer Tab did not move focus');
  await remote.locator('#enter').click();
  await target.getByText('Review complete').waitFor();
  await delay(300);
  await capture(page, name + '-browser');
  // Only the isolated Chrome page opens a dialog. Its response must stay out of the underlying input.
  const keepOpen = () => {};
  target.on('dialog', keepOpen);
  try {
    await target.evaluate(() => {
      setTimeout(() => (document.title = 'Answered ' + prompt('Fixture note?')), 50);
    });
    await remote.locator('#dialog-text').fill('reviewed');
    await capture(page, name + '-browser-prompt');
    await remote.locator('#dialog-ok').click();
    await target.waitForFunction(() => document.title === 'Answered reviewed');
    await target.evaluate(() => {
      setTimeout(() => (document.title = 'Confirmed ' + confirm('Fixture confirmation?')), 50);
    });
    await remote.locator('#dialog-cancel').click();
    await target.waitForFunction(() => document.title === 'Confirmed false');
    assert.equal(await target.locator('input').inputValue(), 'Checked');
  } finally {
    target.off('dialog', keepOpen);
  }
  await remote.locator('#url').fill(url + '/new-tab-' + name);
  await remote.locator('#new').click();
  // CDP creates a tab in Chrome's default context, separate from Playwright's target context.
  await until(async () => {
    await remote.locator('#refresh').click();
    return (
      (await remote
        .locator('#tabs option')
        .filter({hasText: 'Fresh tab ' + name})
        .count()) === 1
    );
  }, 'new tab missing in viewer');
  const fresh = remote.locator('#tabs option').filter({hasText: 'Fresh tab ' + name});
  const freshId = await fresh.getAttribute('value');
  await until(async () => (await remote.locator('#tabs').inputValue()) === freshId, 'new tab was not selected');
  await remote.locator('#notice').filter({hasText: 'Human control active'}).waitFor();
  await remote
    .locator('#notice')
    .evaluate(() =>
      window.fixtureSocket.dispatchEvent(
        new MessageEvent('message', {data: JSON.stringify({type: 'stuck', message: 'Fixture failed to attach'})}),
      ),
    );
  await remote.locator('#close-tab').click();
  await remote.locator('#keep-tab').click();
  assert.equal(await fresh.count(), 1);
  await remote.locator('#close-tab').click();
  await remote.locator('#discard-tab').click();
  await fresh.waitFor({state: 'detached'});
  assert.equal(target.isClosed(), false);
  await button(page, 'Hide').click();
  assert.equal((await api('/status')).takeover, true);
  await page.getByRole('button', {name: /Browser paused/}).click();
  await page.locator('.browser-panel').getByRole('button', {name: 'Return control to agent'}).click();
  await until(async () => !(await api('/status')).takeover, 'agent remained paused');
  console.log(name, 'management panels, draft, portable preview, terminal and viewer takeover passed');
}

async function nativeAlerts(page) {
  const toggle = async (enabled) =>
    desktop.evaluate((_, checked) => {
      const preferences = globalThis.fixtureMenu.items.find((item) => item.label === 'Notifications');
      // Electron toggles the checkbox before invoking the application's click handler.
      if (preferences.checked !== checked) preferences.click();
      if (preferences.checked !== checked) throw Error('Notification tray state did not change');
    }, enabled);
  const run = async (title) => {
    const {id} = await post('/threads', {cwd: home, automatic: false});
    await post('/threads/' + id + '/run', {prompt: title});
    await until(
      () => desktop.evaluate((_, title) => globalThis.fixtureMenu.items.some((item) => item.label === title), title),
      'tray did not list ' + title,
    );
    return id;
  };
  const notices = () => desktop.evaluate(() => globalThis.fixtureNotices.map((n) => n.title));
  await toggle(false);
  await run('Muted notification fixture');
  assert.ok(!(await notices()).includes('Muted notification fixture'));
  await toggle(true);
  const label = 'Review overdue invoices';
  const id = await run(label);
  assert.equal((await notices()).filter((s) => s === label).length, 1);
  await desktop.evaluate((_, title) => {
    globalThis.fixtureNotices.find((n) => n.title === title).emit('click');
  }, label);
  await page.waitForURL('**/*thread=' + id);
  await page.locator('.thread-bar').getByText(label, {exact: true}).waitFor();
  await until(async () => !(await api('/threads')).find((t) => t.id === id)?.attention, 'notification remained unread');
  console.log('Tray preferences, suppressed notice, native notification click and seen state passed');
}

async function launch(preview) {
  const started = performance.now();
  desktop = await _electron.launch({
    executablePath: path.join(root, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: [path.join(root, 'test/fixtures/queue-desktop.mjs'), ...(preview ? ['--preview'] : [])],
    env,
    timeout: 15000,
  });
  const page = await desktop.firstWindow();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (err) => errors.push(err.message));
  if (preview) {
    await page.getByText('Offline preview', {exact: true}).waitFor();
    assert.equal(new URL(page.url()).origin, 'http://muster.invalid');
    console.log('Offline preview ready before starting service, ms', Math.round(performance.now() - started));
    await walkthrough(page, true);
    await page.locator('.mac-row').filter({hasText: 'Check webhook retries'}).click();
    await page.locator('.queue-summary').waitFor();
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

async function walkthrough(page, mac) {
  const start = performance.now();
  const shots = process.env.MUSTER_CAPTURE_DIR;
  const snap = async (name) => {
    if (!shots) return;
    mkdirSync(shots, {recursive: true});
    await page.screenshot({path: path.join(shots, (mac ? 'mac' : 'web') + '-' + name + '.png')});
  };
  await page.getByText(/Missing accounts · 64/).waitFor();
  assert.equal(await button(page, 'Start voice typing').count(), 0);
  await snap('01-sample');
  const task = 'Find the 64 accounts missing from the export and prepare a tested fix.';
  await button(page, 'New session').click();
  await page.locator('.finder textarea').fill(task);
  await button(page, 'Start now').click();
  await page.getByText(/Without the mapping decision/).waitFor();
  await snap('01b-without-context');
  await button(page, 'Find region').click();
  await page.locator('.source-card').first().waitFor();
  await snap('02-history');
  await button(page, 'Preview').first().click();
  await page.getByRole('dialog', {name: 'Source preview'}).waitFor();
  await snap('02b-preview');
  if (mac) await button(page, 'Close inspector').click();
  else await page.locator('.preview header button').first().click();
  await button(page, 'Add source').first().click();
  await button(page, '✓ Selected').click();
  assert.equal(await page.locator('.source-card.selected').count(), 0);
  await button(page, 'Add source').first().click();
  await button(page, 'Add source').first().click();
  await page.locator('.finder textarea').fill('Find the 64 accounts missing from the export and prepare a tested fix.');
  if (mac) await page.locator('.mac-inspector .finder-options').waitFor();
  const choices = page.locator('.finder-options .model-picker select');
  await choices.first().selectOption({index: 1});
  await choices.last().selectOption({index: 1});
  assert.ok(await choices.last().inputValue());
  await snap('03-sources');
  await button(page, 'Start with 2 selected sources').click();
  const editor = page.locator('.composer textarea');
  await editor.waitFor();
  assert.match(await editor.inputValue(), /64 accounts/);
  await button(page, 'Send').click();
  await button(page, 'Hold off').waitFor();
  if (mac) await page.getByTitle('Changes and activity').click();
  else await page.getByRole('button', {name: /^Files, /}).click();
  await page.getByText('accounts.ts', {exact: true}).first().click();
  await page.locator('.diff-view').waitFor();
  await snap('04-review');
  await page.getByRole('checkbox', {name: 'Whole file'}).check();
  await page.getByRole('tab', {name: 'File', exact: true}).click();
  await page.locator('.files-body pre').filter({hasText: 'export function exportAccounts'}).waitFor();
  await snap('04b-file');
  await page.getByRole('button', {name: '← Files'}).click();
  await page.getByRole('tab', {name: /Pull requests/}).click();
  await button(page, 'Review diff').click();
  await page.locator('.pr-description summary').click();
  await page.locator('.pr-description p').waitFor();
  const prFile = page.locator('.pr-file-head').first();
  await prFile.click();
  assert.equal(await prFile.getAttribute('aria-expanded'), 'true');
  await prFile.click();
  assert.equal(await prFile.getAttribute('aria-expanded'), 'false');
  await button(page, 'Expand all').click();
  await button(page, 'Collapse all').click();
  await button(page, 'Hide diff').click();
  await button(page, 'View diff').click();
  await button(page, 'Expand all').click();
  await button(page, "I've reviewed this diff").click();
  await button(page, 'Merge…').waitFor();
  assert.ok(await button(page, 'Merge…').isDisabled());
  await snap('04c-pull-request');
  if (!mac) await button(page, 'Close files').click();
  await button(page, 'Hold off').click();
  await button(page, 'Review suggested lesson').click();
  await page
    .getByText(/Confirm before running a staging backfill/)
    .first()
    .waitFor();
  await page.locator('.lesson-quotes-toggle').first().click();
  await page.locator('.lesson-card q').first().waitFor();
  await snap('05-lesson');
  await button(page, 'Off').click();
  await page.getByLabel('Coach model').selectOption({index: 1});
  await button(page, 'On').click();
  await button(page, 'Off').waitFor();
  assert.ok(await page.getByLabel('Coach model').isDisabled());
  await button(page, 'Off').waitFor();
  await page.getByLabel('How far back to learn').selectOption('90');
  await button(page, 'Learn now').click();
  await page.getByLabel('Daily', {exact: true}).waitFor();
  assert.ok(await page.getByLabel('Daily', {exact: true}).isChecked());
  await page.getByLabel('Daily', {exact: true}).click();
  await page.locator('.learn-daily input:not(:checked)').waitFor();
  await page.getByRole('tab', {name: /To review/}).click();
  await button(page, 'Keep').first().click();
  if (!mac) await button(page, 'Close').click();
  await button(page, 'Review automation draft').click();
  await page.getByText('Weekday export review', {exact: true}).waitFor();
  await button(page, 'Turn on').waitFor();
  await snap('06-automation');
  await button(page, 'Edit').click();
  await page.locator('.automation-form input').first().fill('Private unsaved sample draft');
  if (mac) {
    await button(page, 'Learnings').click();
    await button(page, 'Automations').click();
    assert.equal(await page.locator('.automation-form input').first().inputValue(), 'Private unsaved sample draft');
    await button(page, 'Close inspector').click();
  } else await button(page, 'Close').click();
  await editor.fill('Check staging again.');
  await button(page, 'Send').click();
  await page.getByText(/Applying your reviewed lesson/).waitFor();
  await snap('07-reuse');
  await editor.fill('/');
  await page.getByRole('listbox', {name: 'Commands'}).waitFor();
  await editor.press('ArrowDown');
  await page.locator('.slash-menu .active').filter({hasText: '/summary'}).waitFor();
  await editor.press('ArrowUp');
  await editor.press('Tab');
  assert.equal(await editor.inputValue(), '/review ');
  await editor.fill('/re');
  await page.locator('.slash-menu').waitFor();
  await editor.press('Escape');
  await page.locator('.slash-menu').waitFor({state: 'hidden'});
  await editor.fill('First line');
  await editor.press('End');
  await editor.press('Shift+Enter');
  assert.equal(await editor.inputValue(), 'First line\n');
  await editor.fill('');
  const text = 'The nightly export was checked.\n'.repeat(40);
  await editor.evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
  }, text);
  await page.getByTitle('Preview the pasted text').click();
  assert.equal(await page.locator('.snippet-modal pre').textContent(), text);
  await snap('07b-paste');
  await page.keyboard.press('Escape');
  await button(page, 'Remove pasted text').click();
  for (const kind of ['paste', 'drop']) {
    await editor.evaluate((el, kind) => {
      const data = new DataTransfer();
      const bytes = Uint8Array.from(
        atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='),
        (c) => c.charCodeAt(0),
      );
      data.items.add(new File([bytes], 'pixel.png', {type: 'image/png'}));
      el.dispatchEvent(
        kind === 'drop'
          ? new DragEvent(kind, {dataTransfer: data, bubbles: true, cancelable: true})
          : new ClipboardEvent(kind, {clipboardData: data, bubbles: true, cancelable: true}),
      );
    }, kind);
    await button(page, 'Remove image').click();
  }
  await button(page, 'Learnings').click();
  await page.getByRole('tab', {name: 'Active'}).click();
  await page.getByLabel('Add a lesson').fill('Do a local check.');
  await button(page, 'Add').click();
  const lesson = page.locator('.lesson-card').filter({hasText: 'Do a local check.'});
  await button(lesson, 'Edit').click();
  await button(page, 'Cancel').click();
  await button(lesson, 'Edit').click();
  await page.locator('.lesson-edit textarea').first().fill('Run local checks first.');
  await page.locator('.lesson-edit input').last().fill('/work/acme-api');
  await button(page, 'Save').click();
  const changed = page.locator('.lesson-card').filter({hasText: 'Run local checks first.'});
  await button(changed, 'Retire').click();
  await page.getByRole('tab', {name: 'Retired'}).click();
  await button(changed, 'Restore').click();
  await page.getByRole('tab', {name: 'Active'}).click();
  await button(changed, 'Retire').click();
  await page.getByRole('tab', {name: 'Retired'}).click();
  await button(changed, 'Delete').click();
  await changed.waitFor({state: 'hidden'});
  await button(page, mac ? 'Close inspector' : 'Close').click();
  await button(page, 'Automations').click();
  if (mac) await button(page, 'Cancel').click();
  await button(page, 'New automation').click();
  await button(page, 'Cancel').click();
  await button(page, 'New automation').click();
  const form = page.locator('.automation-form');
  await form.locator('input').first().fill('Local summary');
  await form.locator('textarea').fill('Summarize unfinished export work.');
  await form.locator('select').first().selectOption('request');
  await form.locator('select').first().selectOption('every');
  await form.getByLabel('Minutes', {exact: true}).fill('45');
  await form.getByRole('radio', {name: /Act:/}).check();
  await form.getByRole('radio', {name: /Prepare only/}).check();
  await form.getByPlaceholder(/a PR is open/).fill('The summary is ready');
  await form.getByLabel('Most runs').fill('2');
  await button(page, 'Save disabled draft').click();
  const a = page.locator('.lesson-card').filter({hasText: 'Local summary'});
  await button(a, 'Turn on').click();
  await button(a, 'Turn off').click();
  await button(a, 'Edit').click();
  await form.locator('select').first().selectOption('daily');
  await form.getByLabel('Time', {exact: true}).fill('08:30');
  await form.getByLabel('Weekdays only').uncheck();
  await form.getByLabel('Weekdays only').check();
  await button(page, 'Save').click();
  await a.getByText(/Weekdays at 08:30/).waitFor();
  await button(a, 'Run now').click();
  await page.getByText(/Sample report · 0 missing accounts/).waitFor();
  await button(page, 'Automations').click();
  await button(a, 'open thread').click();
  await page.getByText(/Sample report · 0 missing accounts/).waitFor();
  await button(page, 'Automations').click();
  page.once('dialog', (d) => d.accept());
  await button(a, 'Delete').click();
  await a.waitFor({state: 'hidden'});
  const portable = {format: 'muster-automation', version: 1, recipe: 'review', trigger: {kind: 'daily', at: '09:25', weekdays: true}};
  await page
    .getByLabel('Import template')
    .setInputFiles({name: 'template.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(portable))});
  await form.getByLabel('Folder').fill('/work/acme-api');
  await snap('07c-template');
  await button(page, 'Save disabled draft').click();
  await button(page.locator('.lesson-card').filter({hasText: 'Review changes'}), 'Turn on').waitFor();
  await button(page, mac ? 'Close inspector' : 'Close').click();
  await button(page, 'Pause').click();
  await button(page, 'Resume').click();
  await button(page, 'Reset & replay').click();
  await page.waitForURL('**/*thread=1');
  await button(page, 'Hold off').waitFor();
  await page.getByText(/Missing accounts · 64/).waitFor();
  assert.equal(await page.getByText(/Applying your reviewed lesson/).count(), 0);
  const inboxTab = page.getByRole('button', {name: /^Inbox/}).first();
  const request = page.locator('.sidebar .request').filter({hasText: 'Investigate duplicate charges'});
  const detail = mac ? page.locator('.inspector-request .request') : request;
  await inboxTab.click();
  await page.locator('.inbox-bar button').first().click();
  await request.locator('.request-toggle').click();
  await detail.getByText(/Please send me your findings/).waitFor();
  await snap('08-inbox');
  await button(detail, 'Mark done').click();
  await button(page, 'Done 1').click();
  if (mac) await request.locator('.request-toggle').click();
  await button(detail, 'Reopen').click();
  await button(page, 'Done 0').click();
  for (const [title, action, expected] of [
    ['Investigate duplicate charges', 'Prepare', 'Only investigate'],
    ['Review the release notes', 'Act', 'Work on a new branch'],
  ]) {
    await inboxTab.click();
    const row = page.locator('.sidebar .request').filter({hasText: title});
    if (mac) await row.locator('.request-toggle').click();
    await button(mac ? detail : row, action).click();
    await page.waitForFunction((prefix) => document.querySelector('.composer textarea')?.value.startsWith(prefix), expected);
    assert.equal(await page.locator('.sample-transcript .mac-user').count(), 0);
    await snap('09-' + action.toLowerCase());
    await inboxTab.click();
    if (mac) await row.locator('.request-toggle').click();
    await button(mac ? detail : row, 'Open session').click();
    await page.waitForFunction((prefix) => document.querySelector('.composer textarea')?.value.startsWith(prefix), expected);
  }
  await page
    .getByRole('button', {name: /^My work/})
    .first()
    .click();
  console.log('Sample, lesson, disabled automation and replay passed, automated ms', Math.round(performance.now() - start));
}

async function exercise(page, label, isMac, mobile) {
  console.log('Checking', label);
  const editor = page.locator(isMac ? '.composer textarea' : '.copilotKitInput textarea');
  const select = async (text) => {
    if (mobile) await page.getByRole('button', {name: /^Toggle sessions/}).click();
    await page
      .locator(isMac ? '.mac-row' : '.thread-card')
      .filter({hasText: text})
      .first()
      .click();
  };
  const title = 'Stream export checks ' + label;
  const id = await post('/threads', {cwd: home, automatic: false}).then((t) => t.id);
  const route = '/threads/' + id;
  const read = () => api(route);
  await post(route + '/run', {prompt: title});
  await until(async () => (await read()).run?.status === 'running', 'no running job');
  if (isMac) await select(title);
  else await page.goto(origin + '/?thread=' + id);
  await page
    .getByText(/Checking the sample export/)
    .first()
    .waitFor();
  const queued = page.locator('.queue-text');
  const queue = async (text) => {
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
  await post(route + '/queue', {text: 'Remove me', images: [{type: 'image', source: {type: 'data', value: pixel, mimeType: 'image/png'}}]});
  await page.waitForFunction(() => document.querySelector('.queue-images img')?.naturalWidth === 1);
  await queue('Send immediately');
  await queue('Last follow-up');
  assert.deepEqual(await queued.allTextContents(), ['First follow-up', 'Remove me', 'Send immediately', 'Last follow-up']);
  await page.locator('.queue-summary').press('Enter');
  assert.equal(await queued.count(), 0);
  await page.locator('.queue-summary').press('Enter');
  await editor.fill('Draft for ' + label);
  await page
    .locator('.composer input[type=file]')
    .setInputFiles({name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(pixel, 'base64')});
  await button(page, 'Remove image').waitFor();
  await capture(page, label + '-queue');
  if (isMac) {
    await page.getByTitle('Changes and activity').click();
    const divider = page.getByRole('separator', {name: 'Resize inspector'});
    const width = () => page.locator('.mac-inspector').evaluate((el) => el.offsetWidth);
    const before = await width();
    await divider.press('ArrowLeft');
    assert.equal(await width(), before + 24);
    const rect = await divider.boundingBox();
    await page.mouse.move(rect.x + 5, rect.y + 40);
    await page.mouse.down();
    await page.mouse.move(rect.x + 25, rect.y + 40);
    await page.mouse.up();
    assert.ok((await width()) < before + 24);
    await button(page, 'Expand inspector').click();
    await button(page, 'Restore inspector').click();
    const resized = await width();
    await button(page, 'Close inspector').click();
    await page.getByTitle('Changes and activity').click();
    await divider.waitFor();
    assert.equal(await width(), resized);
    await button(page, 'Close inspector').click();
    await desktop.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(800, 700));
    const opener = page.getByTitle('Changes and activity');
    await opener.focus();
    await opener.press('Enter');
    await page.locator('.mac-inspector.over').waitFor();
    await capture(page, 'mac-narrow-inspector');
    await page.keyboard.press('Escape');
    await page.locator('.mac-inspector.over').waitFor({state: 'hidden'});
    assert.ok(await opener.evaluate((element) => document.activeElement === element));
    await desktop.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1392, 844));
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
  await button(page, 'Remove image').click();
  const row = (text) => page.locator('.queue-panel li').filter({hasText: text});
  await button(row('Remove me'), 'Remove from the queue').click();
  await row('Remove me').waitFor({state: 'detached'});
  await button(row('Send immediately'), 'Send now').click();
  await row('Send immediately').waitFor({state: 'detached'});
  assert.deepEqual(await queued.allTextContents(), ['First follow-up', 'Last follow-up']);
  assert.equal(await editor.inputValue(), 'Draft for ' + label);
  await (isMac ? page.getByTitle('Stop', {exact: true}) : button(page, 'Stop job')).click();
  await button(page, 'Resume queue').waitFor();
  await capture(page, label + '-hold');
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
  const saved = (await read()).messages.filter((m) => m.role === 'user');
  assert.deepEqual(
    saved.map((m) => m.content),
    expected,
  );
  assert.equal(new Set(saved.map((m) => m.id)).size, expected.length);
  await page.reload();
  for (const text of expected.slice(1)) {
    const message = page.getByText(text, {exact: true});
    try {
      await message.waitFor({timeout: 20000});
    } catch (error) {
      console.error('Failed to restore the queued conversation', label, {
        sameThread: new URL(page.url()).searchParams.get('thread') === id,
        visibleUserMessages: await page.locator('.copilotKitUserMessage').count(),
        pending: await queued.count(),
        errors,
      });
      throw error;
    }
    assert.equal(await message.count(), 1);
  }
  assert.equal(await queued.count(), 0);
  await editor.fill('A fresh idle message');
  await button(page, 'Send').click();
  await until(async () => (await read()).messages.filter((m) => m.content === 'A fresh idle message').length === 1, 'idle message missing');
  await page.getByText('A fresh idle message', {exact: true}).waitFor();
  assert.equal(await page.getByText('A fresh idle message', {exact: true}).count(), 1);
  console.log('Passed', label);
  return id;
}

let cookie, other;
async function api(route, body) {
  const res = await fetch(origin + '/api' + route, {
    signal: AbortSignal.timeout(10000),
    method: body ? 'POST' : 'GET',
    headers: {origin, cookie: cookie || '', 'content-type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(res.ok, route + ' ' + res.status);
  if (route === '/login') cookie = res.headers.get('set-cookie').split(';')[0];
  return res.json();
}
const post = (route, body) => api(route, body);
const actionsOnly = process.argv.includes('--actions');
async function run() {
  if (actionsOnly) seedActions(home, data);
  if (mac && !actionsOnly) await launch(true);
  // A disposable CDP target isolates BrowserOS viewer tests from any browser the owner has open.
  const viewerPort = createServer().listen(0, '127.0.0.1');
  await once(viewerPort, 'listening');
  const cdpPort = viewerPort.address().port;
  viewerPort.close();
  await once(viewerPort, 'close');
  const cdpUrl = 'http://127.0.0.1:' + cdpPort;
  viewer = await chromium.launch({channel: 'chrome', args: ['--remote-debugging-port=' + cdpPort]});
  fixture = serveFixture((_req, res) => {
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    const title = _req.url === '/new-tab-mac' ? 'Fresh tab mac' : _req.url === '/new-tab-web' ? 'Fresh tab web' : 'Sample export';
    res.end(`<title>${title}</title><style>body{margin:36px;font:20px system-ui;background:#f3f7fc;color:#142438}input,button{padding:10px;font:inherit}button{color:white;background:#226349;border:none}</style>
      <h1>Export review</h1><p>Sample data · 64 missing accounts reduced to zero.</p>
      <input autofocus aria-label="Note"><button onclick="this.textContent='Review complete'">Review</button>`);
  }).listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  target = await viewer.newPage();
  target.setDefaultTimeout(9000);
  await target.setContent('<title>Sample export</title><h1>Export review</h1><p>Fixture only · 64 missing accounts reduced to zero.</p>');
  server = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), path.join(root, 'server/index.ts')], {
    cwd: home,
    env: {
      ...env,
      BROWSEROS_CDP_URL: cdpUrl,
      PORT: String(port),
      MUSTER_ALLOWED_HOSTS: '127.0.0.1:' + port,
      MUSTER_DATA_DIR: data,
      MUSTER_WORKSPACE_ROOTS: home,
      MUSTER_INBOX_DISABLED: '1',
      MUSTER_MODULE_REGISTRIES: 'file:///nonexistent-muster-registry',
      PI_BIN: driver,
      MUSTER_EXISTING_PI:'1',
      PI_CODING_AGENT_DIR: adapter.agent,
      FIXTURE_ADAPTER: adapter.bin,
      FIXTURE_PI: path.join(root, 'test/fake-pi.mjs'),
      FAKE_PI_SCENARIO: 'queue',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await until(
    () =>
      fetch(origin + '/api/health').then(
        (r) => r.ok,
        () => false,
      ),
    'service unavailable',
  );
  const password = readFileSync(path.join(data, 'initial-password.txt'), 'utf8').trim();
  await post('/login', {password});
  other = (await post('/threads', {cwd: home, automatic: false})).id;
  await post('/threads/' + other + '/run', {prompt: 'Other fixture'});
  browser = await chromium.launch({channel: 'chrome'});
  const web = await browser.newPage({viewport: {width: 1440, height: 900}});
  web.setDefaultTimeout(10000);
  web.on('pageerror', (err) => errors.push(err.message));
  if (actionsOnly) {
    await web.context().addCookies([{url: origin, name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1)}]);
    await checkActions({page: web, origin, api, button, home, mac: false});
    await web.close();
    if (mac) {
      mkdirSync(path.join(home, '.config/muster'), {recursive: true});
      writeFileSync(path.join(home, '.config/muster/desktop.json'), JSON.stringify({url: origin, dataDir: data}));
      const page = await launch(false);
      await page.getByText('Set up workspace', {exact: true}).waitFor();
      console.log('Checking Mac fixture actions');
      await checkActions({page, origin, api, button, home, mac: true, desktop});
    }
    assert.deepEqual(errors, []);
    return;
  }
  const sample = await browser.newPage({viewport: {width: 1440, height: 900}});
  sample.setDefaultTimeout(8000);
  sample.on('pageerror', (err) => errors.push(err.message));
  const leaks = [];
  await sample.route('**/api/**', (route) => {
    leaks.push(route.request().url());
    return route.abort();
  });
  await sample.goto(origin + '/?sample=1&thread=1');
  await walkthrough(sample, false);
  assert.deepEqual(leaks, []);
  await sample.close();
  await web.goto(origin);
  const login = web.locator('input[type=password]');
  await login.fill('incorrect-fixture-password');
  await login.press('Enter');
  await web
    .getByRole('alert')
    .filter({hasText: /incorrect/i})
    .waitFor();
  await login.fill(password);
  await login.press('Enter');
  await button(web, 'Set up workspace').waitFor();
  await web.getByText(/No prior tool sessions found/).waitFor();
  await capture(web, 'web-setup-1');
  await button(web, 'Set up workspace').click();
  await button(web, 'Connect accounts').click();
  await button(web, 'Continue without a provider').waitFor();
  await capture(web, 'web-setup-2');
  await web.reload();
  await button(web, 'Continue without a provider').click();
  await button(web, 'Skip for now').click();
  await web.getByRole('heading', {name: 'Start your first task'}).waitFor();
  assert.deepEqual((await api('/status')).setup.history.sources, []);
  await button(web, 'Open workspace').waitFor();
  await capture(web, 'web-setup-3');
  await button(web, 'Open workspace').click();
  await button(web, 'App menu').waitFor();
  await button(web, 'Find local sessions').click();
  await button(web, 'Add history').click();
  await web.getByRole('heading', {name: 'Choose your history'}).waitFor();
  assert.equal(await web.locator('.discovery input:checked').count(), 0);
  await button(web, 'Return to workspace').click();
  await button(web, 'Add history').click();
  await checkFirstImport({page: web, home, api, button, capture});
  await web.getByRole('button', {name: /^My work/}).first().click();
  assert((await api('/threads')).some(t => t.id === other));
  const first = await exercise(web, 'wide web', false, false);
  await web.locator('.thread-card').filter({hasText: 'Other fixture'}).click();
  await web.waitForURL('**/*thread=' + other);
  let finish;
  const gate = new Promise((resolve) => {
    finish = resolve;
  });
  const slow = '**/api/threads/' + first;
  await web.route(
    slow,
    async (route) => {
      const response = await route.fetch();
      await gate;
      await route.fulfill({response});
    },
    {times: 1},
  );
  const requested = web.waitForRequest(slow);
  await web.evaluate(() => history.back());
  await requested;
  await web.evaluate(() => history.forward());
  await web.waitForURL('**/*thread=' + other);
  finish();
  await delay(400);
  assert.equal(new URL(web.url()).searchParams.get('thread'), other);
  await web.locator('h2').filter({hasText: 'Other fixture'}).waitFor();
  console.log('Delayed Back then Forward stayed on the latest selection');
  await panels(web, false);
  const phone = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: {width: 390, height: 844},
    storageState: await web.context().storageState(),
  });
  phone.setDefaultTimeout(10000);
  phone.on('pageerror', (err) => errors.push(err.message));
  await exercise(phone, 'mobile web', false, true);
  const manifest = await phone.evaluate(async () => {
    const url = document.querySelector('link[rel=manifest]').href;
    const data = await (await fetch(url)).json();
    const icons = await Promise.all(
      data.icons.map(async (icon) => {
        const img = new Image();
        img.src = new URL(icon.src, url).href;
        await img.decode();
        return img.naturalWidth;
      }),
    );
    return {display: data.display, start: data.start_url, icons};
  });
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start, '/');
  assert.ok(manifest.icons.includes(192) && manifest.icons.includes(512));
  await phone.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cached = await phone.evaluate(async () => {
    const cache = await caches.open('muster-shell-v1');
    return (await cache.keys()).map((req) => new URL(req.url).pathname);
  });
  assert.deepEqual(cached.sort(), ['/icons/icon-192.png', '/offline.html']);
  await phone.context().setOffline(true);
  await phone.reload();
  await phone.getByText("Can't reach your desktop").waitFor();
  await capture(phone, 'mobile-offline');
  await phone.context().setOffline(false);
  await phone.getByRole('link', {name: 'Try again'}).tap();
  await button(phone, 'App menu').waitFor();
  console.log('Mobile offline shell and recovery passed');
  if (mac) {
    mkdirSync(path.join(home, '.config/muster'), {recursive: true});
    writeFileSync(path.join(home, '.config/muster/desktop.json'), JSON.stringify({url: origin, dataDir: data}));
    const page = await launch(false);
    const id = await exercise(page, 'Mac', true, false);
    await panels(page, true);
    await web.goto(origin + '/?thread=' + id);
    await web.getByText('Last follow-up', {exact: true}).waitFor();
    assert.equal(await web.getByText('Send immediately', {exact: true}).count(), 1);
    console.log('Web reopened the Mac thread');
    await nativeAlerts(page);
  }
  await button(web, 'App menu').click();
  await button(web, 'Sign out').click();
  await web.locator('input[type=password]').waitFor();
  assert.equal(await web.evaluate(async () => (await fetch('/api/threads')).status), 401);
  const smoke = spawn(process.execPath, [path.join(root, 'scripts/smoke-browser.mjs')], {
    env: {...env, MUSTER_URL: origin, MUSTER_DATA_DIR: data, BROWSEROS_CDP_URL: cdpUrl},
    stdio: 'inherit',
  });
  const [code] = await once(smoke, 'exit');
  assert.equal(code, 0);
  assert.deepEqual(errors, []);
}
try {
  await run();
} finally {
  await desktop?.close();
  await browser?.close();
  await viewer?.close();
  fixture?.close();
  fixture?.closeAllConnections();
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, 'exit');
  }
  rmSync(home, {recursive: true, force: true, maxRetries: 10, retryDelay: 200});
}

// Desktop workflow test with the real local service and a disposable repository.
// Set MUSTER_CHECK_PUBLIC_PR=1 to exercise the companion reader against a public PR.
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {mkdtempSync, realpathSync, mkdirSync, writeFileSync, rmSync, existsSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {_electron, chromium} from 'playwright-core';
const root = path.resolve(import.meta.dirname, '..');
const explore = process.argv.includes('--explore');
const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'muster-review-')));
const data = path.join(home, 'data'),
  repo = path.join(home, 'muster');
const live = process.env.MUSTER_CHECK_PUBLIC_PR === '1';
const moduleDir = process.env.MUSTER_TEST_MODULES || path.join(root, '../muster-wave-3-modules/packages');
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const {port} = probe.address();
probe.close();
await once(probe, 'close');
const origin = 'http://127.0.0.1:' + port;
function save(file, obj) {
  mkdirSync(path.dirname(file), {recursive: true});
  writeFileSync(file, JSON.stringify(obj));
}
const env = {
  NODE_DISABLE_COMPILE_CACHE: '1',
  HOME: home,
  PATH: process.env.PATH,
  CFFIXED_USER_HOME: home,
  MUSTER_FIXTURE_HOME: home,
  TMPDIR: home,
  PORT: String(port),
  MUSTER_ALLOWED_HOSTS: '127.0.0.1:' + port,
  MUSTER_DATA_DIR: data,
  MUSTER_WORKSPACE_ROOTS: home,
  MUSTER_INBOX_DISABLED: '1',
  MUSTER_EXISTING_PI: '1',
  PI_BIN: path.join(root, 'test/fake-pi.mjs'),
  PI_CODING_AGENT_DIR: path.join(home, '.pi/agent'),
  PYTHON:
    process.env.MUSTER_TEST_PYTHON ||
    path.join(process.env.MUSTER_TEST_RELEASE || path.join(root, '.data/release-runtime'), 'python/bin/python3'),
  ...(explore ? {MUSTER_TERMINAL_DISABLED: '1'} : {}),
  MUSTER_MODULE_REGISTRIES: 'file:///nonexistent-muster-registry',
  ...(live ? {MUSTER_MODULES_DIR: moduleDir} : {}),
};
const id = 'b1134e58-9b87-4794-a264-0d8de6372fb1';
const now = Date.now();
const thread = {
  id,
  cwd: repo,
  title: (explore ? 'Demo · ' : '') + 'Ship the Mac onboarding update',
  created: now,
  updated: now,
  events: [],
  automatic: false,
  queue: [],
  context: [],
  sources: [],
  messages: [
    {
      id: 'a',
      role: 'user',
      content: 'Check https://github.com/agentmuster/muster/pull/1 before building the Mac app. Leave retries unchanged.',
    },
    {id: 'b', role: 'assistant', content: 'I tested revision 9603920. I’ll check the current release before rebuilding.'},
  ],
};
mkdirSync(repo);
const git = (...args) => execFileSync('git', args, {cwd: repo, env, encoding: 'utf8'});
git('init', '-q', '-b', 'main');
git('remote', 'add', 'origin', 'https://github.com/agentmuster/muster.git');
writeFileSync(path.join(repo, 'export.ts'), 'export const retries = 2\n');
git('add', '.');
git('-c', 'user.name=Sample', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Prepare release');
writeFileSync(path.join(repo, 'release.md'), 'Check build');
save(path.join(home, '.config/muster/desktop.json'), {url: origin, dataDir: data});
save(path.join(data, 'setup.json'), {
  version: 1,
  revision: 1,
  step: 'ready',
  history: {sources: ['pi'], projects: [repo]},
  scope: 'legacy',
});
save(path.join(data, 'modules/settings.json'), {'github-evidence': {enabled: live}});
thread.messages.push({
  id: 'summary',
  role: 'assistant',
  content: 'Summary of earlier conversation:\n\nCheck the release and build the Mac app.',
});
for (let n = 0; n < 3; n++) {
  const file = path.join(home, '.pi/agent/sessions/run' + n + '.jsonl');
  mkdirSync(path.dirname(file), {recursive: true});
  const rows = [{type: 'session', id: 'example-' + n, cwd: repo, version: 3}];
  for (const [i, command] of ['npm test', 'pnpm test'].entries()) {
    const timestamp = now - (n + 1) * 86400000 + i * 5000;
    rows.push(
      {
        type: 'message',
        id: 'a' + i,
        message: {role: 'assistant', timestamp, content: [{type: 'toolCall', id: 'c' + i, name: 'bash', arguments: {command}}]},
      },
      {
        type: 'message',
        id: 'r' + i,
        message: {
          role: 'toolResult',
          timestamp: timestamp + 100,
          toolCallId: 'c' + i,
          isError: i === 0,
          content: [{type: 'text', text: i ? 'passed' : 'failed'}],
        },
      },
    );
  }
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}
writeFileSync(path.join(repo, 'export.ts'), 'export const retries = 5\n');
writeFileSync(
  path.join(repo, 'release.test.mjs'),
  "import test from 'node:test';import assert from 'node:assert/strict';test('retry budget',()=>assert.equal(2+2,4))",
);
save(path.join(data, 'terminal.json'), {enabled: true});
const client = path.join(home, 'bin/claude');
mkdirSync(path.dirname(client), {recursive: true});
writeFileSync(
  client,
  '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "2 fixture"; exit; fi\necho "Receiving test client"\nread -r line\n',
  {mode: 0o700},
);
env.PATH = path.dirname(client) + ':' + env.PATH;
env.FAKE_PI_SCENARIO = 'repeat-test';
const guidance = {id: 'guide', rule: 'Use npm test for release checks.'};
save(path.join(data, 'lessons', 'lessons.json'), {
  lessons: [{...guidance, scope: repo, status: 'kept', owner: true, created: now, updated: now, how: '', why: '', evidence: []}],
  processed: [],
  learning: 'off',
});
thread.appliedLessons = [guidance];
const other = '77d697cc-9c02-4315-b224-10f754fc255a',
  worker = path.join(home, 'worker');
git('worktree', 'add', '-q', '-b', 'api-change', worker, 'HEAD');
writeFileSync(path.join(worker, 'export.ts'), 'export const retries = 8\n');
save(path.join(data, 'threads', other + '.json'), {
  ...thread,
  id: other,
  cwd: worker,
  updated: now - 15000,
  title: 'Update the retry contract',
  messages: [{id: 'y', role: 'user', content: 'Review the retry count.'}],
});
// Optional local client test on macOS. Use empty profiles, synthetic keys and no network access.
const clients = process.env.MUSTER_TEST_CLIENTS === '1';
const sourceFile = path.join(home, '.codex/sessions/codex-example.jsonl');
const originalPrompt = 'Verify release packaging. Keep retries unchanged.';
const originalSource =
  [
    {type: 'session_meta', payload: {id: 'demo-codex', cwd: repo}},
    {type: 'event_msg', timestamp: new Date(now - 360000).toISOString(), payload: {type: 'user_message', message: originalPrompt}},
    {
      type: 'response_item',
      timestamp: new Date(now - 360000).toISOString(),
      payload: {type: 'message', role: 'user', content: [{type: 'input_text', text: originalPrompt}]},
    },
    {
      type: 'response_item',
      timestamp: new Date(now - 350000).toISOString(),
      payload: {type: 'message', role: 'assistant', content: [{type: 'output_text', text: 'I will check the current build.'}]},
    },
  ]
    .map((row) => JSON.stringify(row))
    .join('\n') + '\n';
if (clients || explore) {
  mkdirSync(path.dirname(sourceFile), {recursive: true});
  writeFileSync(sourceFile, originalSource);
  save(path.join(data, 'setup.json'), {
    version: 1,
    revision: 1,
    step: 'ready',
    history: {sources: ['pi', 'codex'], projects: [repo]},
    scope: 'legacy',
  });
}
if (clients) {
  const codex = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
  const claude = '/opt/homebrew/bin/claude';
  assert([codex, claude, '/usr/bin/sandbox-exec'].every((p) => existsSync(p)));
  Object.assign(env, {
    CODEX_HOME: path.join(home, '.codex'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    ANTHROPIC_API_KEY: 'local-test',
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:65532',
  });
  mkdirSync(env.CODEX_HOME, {recursive: true});
  writeFileSync(
    path.join(env.CODEX_HOME, 'config.toml'),
    'model = "test"\nmodel_provider = "local_test"\n[model_providers.local_test]\nname = "Local test"\nbase_url = "http://127.0.0.1:65532/v1"\nwire_api="responses"\n',
  );
  save(path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'), {
    hasCompletedOnboarding: true,
    theme: 'dark',
    projects: {[repo]: {hasTrustDialogAccepted: true}},
    customApiKeyResponses: {approved: ['local-test']},
  });
  for (const [name, bin] of Object.entries({codex, claude})) {
    writeFileSync(
      path.join(home, 'bin', name),
      "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' \"" +
        bin +
        '" ' +
        (name === 'claude' ? '--bare ' : '') +
        '"$@"\n',
      {mode: 0o700},
    );
  }
}
save(path.join(data, 'threads', id + '.json'), thread);
let desktop, page;
const release = process.env.MUSTER_TEST_RELEASE;
const server = spawn(
  release ? path.join(release, 'node/bin/node') : process.execPath,
  [
    '--import',
    release ? path.join(release, 'service/node_modules/tsx/dist/loader.mjs') : import.meta.resolve('tsx'),
    path.join(release ? path.join(release, 'service') : root, 'server/index.ts'),
  ],
  {env, cwd: home, stdio: ['ignore', 'ignore', 'inherit']},
);
const capture = async (name) => {
  const dir = process.env.MUSTER_CAPTURE_DIR;
  if (dir) {
    mkdirSync(dir, {recursive: true});
    await page.screenshot({scale: 'css', path: path.join(dir, name + '.png')});
  }
  console.log('Passed', name);
};
const click = (label) => page.getByRole('button', {name: label, exact: true}).click();
const choose = (label) => page.getByLabel('Review tool').selectOption({label});
try {
  for (let i = 0; i < 120; i++) {
    if (
      await fetch(origin + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await sleep(100);
  }
  const packaged = process.env.MUSTER_TEST_APP;
  desktop = await _electron.launch(
    packaged
      ? {executablePath: packaged, args: ['--user-data-dir=' + path.join(home, 'chromium')], env}
      : {
          executablePath: path.join(root, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
          args: [path.join(root, process.env.MUSTER_DEV ? '.data/dev' : '', 'test/fixtures/queue-desktop.mjs')],
          env,
        },
  );
  const health = await (await fetch(origin + '/api/health')).json();
  assert.equal(health.service, 'muster');
  assert.equal(health.protocol, 1);
  if (packaged) {
    const info = await desktop.evaluate(({app}) => [app.isPackaged, app.getVersion(), app.getPath('userData')]);
    assert.deepEqual(info, [true, health.version, path.join(home, 'chromium')]);
    assert(release, 'Packaged tests require the bundled service.');
  }
  page = await desktop.firstWindow();
  page.setDefaultTimeout(12000);

  page.on('pageerror', (e) => console.error('Renderer:', e.message));
  await desktop.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1360, 864));
  await page.locator('.mac-row').filter({hasText: thread.title}).first().click();
  await click('Check what changed');
  await page.getByText('Build evidence', {exact: true}).waitFor();
  if (explore) {
    console.log(
      'Demo is ready. This workspace is temporary. Pi replies are simulated and terminals are disabled. Quit Electron or press Return here to finish.',
    );
    await Promise.race([once(desktop, 'close'), once(process.stdin, 'data'), once(process, 'SIGTERM')]);
    process.stdin.pause();
  } else if (clients) {
    for (const target of ['codex', 'claude']) {
      if (target === 'claude') {
        await page
          .getByRole('button', {name: /^History /})
          .first()
          .click();
        const card = page.locator('.source-card').filter({hasText: 'Verify release packaging'});
        await card.getByRole('button', {name: 'Continue in Muster'}).click({timeout: 30000});
        await page.waitForFunction((id) => location.search.includes('thread=') && !location.search.includes(id), id);
        if (!(await page.locator('.continuity').isVisible())) await click('Check what changed');
      }
      await choose('Handoff');
      await page.getByLabel('Destination', {exact: true}).selectOption(target);
      const outgoing = page.getByLabel('Handoff · editable');
      if (target === 'claude') assert((await outgoing.inputValue()).includes(originalPrompt));
      await outgoing.fill(target === 'claude' ? originalPrompt : 'Keep retries unchanged.');
      await click('Open client');
      await page.waitForFunction((t) => {
        const s = document.querySelector('.xterm-rows')?.textContent || '';
        return t === 'codex'
          ? s.includes('Ask Codex') || (s.includes('shortcuts') && s.includes('›'))
          : s.includes('Claude Code') && s.includes('❯');
      }, target);
      await click('Insert handoff at ready prompt');
      await page.waitForFunction(() =>
        document.querySelector('.xterm-rows')?.textContent.replace(/\s/g, '').includes('Keepretriesunchanged.'),
      );
      const {readFileSync} = await import('node:fs');
      assert.equal(readFileSync(sourceFile, 'utf8'), originalSource);
      await capture('client-' + target);
      await click('Hide terminal');
      await click('Check what changed');
    }
  } else {
    if (!process.env.ONLY_LATE) {
      if (live) {
        await click('Check selected links');
        await page.getByText(/Merge reached main/).waitFor({timeout: 30000});
      }
      if (live && process.env.MUSTER_TEST_STACK) {
        const findings = await page.evaluate(async (id) => {
          const response = await fetch('/api/threads/' + id + '/continuity', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              op: 'review',
              target: 'main',
              links: [1, 2, 3].map((n) => 'https://github.com/agentmuster/muster/pull/' + n),
            }),
          });
          return (await response.json()).facts.filter((f) => f.url);
        }, id);
        assert.deepEqual(
          findings.map((f) => f.state),
          ['confirmed', 'confirmed', 'confirmed'],
        );
        console.log(
          'Read-only stacked PR check passed',
          findings.map((f) => f.detail),
        );
      }
      if (live || !existsSync(path.join(process.env.MUSTER_CAPTURE_DIR || home, '01-resume.png'))) await capture('01-resume');
      await click('Open draft');
      await page.locator('.continuity').waitFor({state: 'hidden'});
      await click('Check what changed');
      await page.getByText('Same checkout as your last review').waitFor();
      await choose('Context recovery');
      await page.getByLabel('Leave retries unchanged.').check();
      await capture('02-recovery');
      await click('Restore to draft');
      await page.locator('.continuity').waitFor({state: 'hidden'});
      assert.match(await page.locator('.copilotKitInput textarea').first().inputValue(), /Leave retries unchanged/);
      await click('Check what changed');
      await choose('Toolsmith');
      await click('Scan this project');
      await click('Test suggestion');
      await capture('03-toolsmith');
      await click('Enable suggestion');
      await click('Roll back');
      await page.getByText('Test suggestion').waitFor();
      await choose('Share challenge');
      await page.getByLabel('Code host unavailable').uncheck();
      await click('Review export');
      await page.locator('.continuity').getByRole('button', {name: 'Cancel', exact: true}).click();
      await click('Review export');
      await capture('04-challenge');
      const output = path.join(home, 'example.html');
      await desktop.evaluate(
        ({session}, out) => session.defaultSession.once('will-download', (_, item) => item.setSavePath(out)),
        output,
      );
      await click('Save offline file');
      for (let n = 0; n < 40 && !existsSync(output); n++) await sleep(100);
      const browser = await chromium.launch({channel: 'chrome'});
      try {
        const p = await browser.newPage({offline: true});
        await p.goto('file://' + output);
        const {readFileSync, copyFileSync} = await import('node:fs');
        assert.doesNotMatch(readFileSync(output, 'utf8'), /9603920|agentmuster|release.md|muster-review-|export\.ts|Ship the Mac/);
        if (process.env.MUSTER_TEST_EXPORT) copyFileSync(output, process.env.MUSTER_TEST_EXPORT);
        await p.locator('#check').click();
        assert.match(await p.locator('#result').innerText(), /Correct/);
        await p.locator('#facts').selectOption('2');
        await p.locator('#check').click();
        assert.match(await p.locator('#result').innerText(), /Try again/);
        const down = p.waitForEvent('download');
        await p.locator('#save').click();
        await (await down).saveAs(path.join(home, 'variant.html'));
        await p.goto('file://' + home + '/variant.html');
        assert.equal(await p.locator('#facts').inputValue(), '2');
      } finally {
        await browser.close();
      }
    }
    if (process.env.MUSTER_TEST_STAGE === 'P0') console.log('P0 complete');
    else {
      if (!process.env.ONLY_LATE) {
        await choose('Decisions');
        await page.getByPlaceholder('What did we agree to?').fill('Maybe increase retries.');
        await click('Defer');
        await page.getByText(/Deferred · Owner/).waitFor();
        await page.getByPlaceholder('What did we agree to?').fill('Leave retries unchanged.');
        await click('Accept decision');
        await page.getByText('+export const retries = 5', {exact: true}).waitFor();
        await capture('05-decisions');
        await choose('Completion');
        await click('Review test run');
        await click('Confirm test run');
        await page.getByText('Passed', {exact: true}).waitFor();
        writeFileSync(path.join(repo, 'export.ts'), 'export const retries = 3\n');
        await click('Refresh checks');
        await page.getByText('Recheck required', {exact: true}).waitFor();
        await capture('06-completion');
        const testFile = path.join(repo, 'release.test.mjs');
        writeFileSync(testFile, "import test from 'node:test';test('cancel',()=>new Promise(resolve=>setTimeout(resolve,30000)))");
        await click('Refresh checks');
        await click('Review test run');
        await click('Confirm test run');
        await page.getByRole('button', {name: 'Cancel check', exact: true}).waitFor();
        await page.evaluate(async (id) => {
          for (let n = 0; n < 50; n++) {
            const response = await fetch('/api/threads/' + id + '/continuity', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({op: 'verification'}),
            });
            if ((await response.json()).active) return;
            await new Promise((r) => setTimeout(r, 100));
          }
          throw Error('No active test process');
        }, id);
        await click('Cancel check');
        await page.getByRole('heading', {name: 'Cancelled'}).waitFor({timeout: 7000});
        console.log('Passed cancelling a running Node test');
      }
      await choose('Handoff');
      await page.getByLabel('Destination', {exact: true}).selectOption('claude');
      await page.getByLabel('Handoff · editable').fill('Verify the Mac release. Keep retries unchanged.');
      await click('Save draft');
      await page.getByRole('button', {name: 'Draft saved'}).waitFor();
      await choose('Memory');
      await choose('Handoff');
      await page.getByLabel('Handoff · editable').waitFor();
      assert.match(await page.getByLabel('Handoff · editable').inputValue(), /Verify the Mac release/);
      await capture('07-handoff');
      await click('Open client');
      await page
        .locator('.xterm-rows')
        .getByText(/Receiving test client/)
        .waitFor();
      await click('Insert handoff at ready prompt');
      await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('Verify the Mac release'));
      await click('Hide terminal');
      await click('Check what changed');
      await choose('Repeated failures');
      await page.evaluate(async (id) => {
        const r = await fetch('/api/threads/' + id + '/run', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({prompt: 'Test the release'}),
        });
        if (!r.ok) throw Error(await r.text());
      }, id);
      await page.evaluate(async (id) => {
        for (let attempt = 0; attempt < 40; attempt++) {
          if (
            (
              await (
                await fetch('/api/threads/' + id + '/continuity', {
                  method: 'POST',
                  headers: {'Content-Type': 'application/json'},
                  body: JSON.stringify({op: 'repeated'}),
                })
              ).json()
            ).item?.count === 3
          )
            return;
          await new Promise((res) => setTimeout(res, 300));
        }
        throw Error('Missing run evidence ' + JSON.stringify((await (await fetch('/api/threads/' + id)).json()).run));
      }, id);
      await click('Check again');
      await page.getByRole('heading', {name: '3 identical failures'}).waitFor();
      await capture('08-failures');
      await click('Dismiss');
      await page.getByText('No current matching failures.').waitFor();
      await choose('Memory');
      await page.getByLabel('New guidance').fill('Use pnpm test for release checks.');
      await click('Review impact');
      await page
        .getByText(/Used in this task/)
        .nth(1)
        .waitFor();
      await capture('09-memory');
      await click('Apply correction');
      await page.getByRole('button', {name: 'Undo correction'}).waitFor();
      assert.equal(await page.getByLabel('New guidance').inputValue(), 'Use pnpm test for release checks.');
      await page.reload();
      await page.locator('.mac-row').filter({hasText: thread.title}).first().click();
      await click('Check what changed');
      await choose('Memory');
      await click('Undo correction');
      await page.getByRole('button', {name: 'Undo correction'}).waitFor({state: 'hidden'});
      assert.equal(await page.getByLabel('New guidance').inputValue(), 'Use npm test for release checks.');
      await choose('Coordination');
      const action = async (worker, kind, prompt) =>
        page.evaluate(
          async ({worker, kind, prompt}) => {
            const response = await fetch('/api/threads/' + worker + '/' + kind, {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({prompt}),
            });
            if (!response.ok) throw Error(await response.text());
          },
          {worker, kind, prompt},
        );
      await action(id, 'run', 'Monitor API release changes');
      await action(other, 'run', 'Monitor API retry contract');
      await click('Check active work');
      await page.getByText('export.ts · line 1').waitFor();
      await page.getByRole('button', {name: 'Check active work', disabled: false}).waitFor();
      await capture('10-coordination');
      await click('Draft for api-change');
      await page.getByRole('button', {name: 'Open unsent note'}).waitFor();
      await click('Dismiss these edits');
      await page.getByText('No new overlapping edits found.').waitFor();
      await click('Check active work');
      await page.getByText('No new overlapping edits found.').waitFor();
      await action(id, 'stop');
      await action(other, 'stop');
      await choose('Handoff');
      await page.getByLabel('Destination', {exact: true}).selectOption('pi');
      const goal = 'Inspect release evidence and leave retries unchanged.';
      await page.getByLabel('Handoff · editable').fill(goal);
      await click('Open Pi draft');
      await page.locator('.continuity').waitFor({state: 'hidden'});
      await page.waitForFunction((goal) => document.querySelector('.copilotKitInput textarea')?.value === goal, goal);
      assert.equal(
        await page.evaluate(
          async (id) =>
            (await (await fetch('/api/threads/' + id)).json()).messages.some(
              (m) => m.content === document.querySelector('.copilotKitInput textarea')?.value,
            ),
          id,
        ),
        false,
      );
      console.log('Passed Pi draft transfer without submission');
      if (process.env.MUSTER_TEST_WEB) {
        const web = await chromium.launch({channel: 'chrome'});
        try {
          const p = await web.newPage({viewport: {width: 1170, height: 860}});
          const {readFileSync} = await import('node:fs');
          const loggedIn = await p.request.post(origin + '/api/login', {
            headers: {origin},
            data: {password: readFileSync(path.join(data, 'initial-password.txt'), 'utf8').trim()},
          });
          assert(loggedIn.ok());
          await p.goto(origin + '/?thread=' + id);
          p.setDefaultTimeout(12000);
          await p.getByRole('button', {name: 'Check what changed'}).click();
          await p.getByText('Build evidence', {exact: true}).waitFor();
          await p.getByLabel('Review tool').selectOption({label: 'Memory'});
          await p.getByLabel('New guidance').waitFor();
          assert.equal(await p.getByLabel('New guidance').inputValue(), 'Use npm test for release checks.');
          await p.setViewportSize({width: 390, height: 800});
          await p.getByLabel('Review tool').selectOption({label: 'Context recovery'});
          await p.getByLabel('Leave retries unchanged.').waitFor();
          const box = await p.locator('.continuity').boundingBox();
          assert(box.x >= 0 && box.x + box.width <= 390);
          await p.getByLabel('Review tool').selectOption({label: 'Share challenge'});
          await p.getByRole('button', {name: 'Review export'}).click();
          await p.getByRole('button', {name: 'Save offline file'}).waitFor();
          console.log('Passed wide and narrow shared web review.');
        } finally {
          await web.close();
        }
      }
    }
  }
} catch (e) {
  if (page)
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-1100),
    );
  throw e;
} finally {
  await desktop?.close().catch(() => {});
  server.kill('SIGTERM');
  if (server.exitCode === null) await Promise.race([once(server, 'exit'), sleep(2000)]);
  rmSync(home, {recursive: true, force: true, maxRetries: 8, retryDelay: 180});
}

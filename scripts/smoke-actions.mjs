// Both production clients read a persisted synthetic conversation through the real CopilotKit runtime.
// Stub just the provider, progress and optional integration responses needed to exercise UI decisions.
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const ids = ['c1134e58-9b87-4794-a264-0d8de6372fb1', '0fe00854-ff0b-4a50-9d31-0d8de6372fb2'];
const heading = 'Reconcile ticket totals';
const report = 'Report generated from fictional data.\n';
const prUrl = 'https://code.example/billing/reports/pull/42';
const reply =
  '**Complete**. [Pull request](' +
  prUrl +
  '). See `totals.txt`.\n\n| Region | Total |\n| --- | --- |\n| West | 64 |\n\n```js\nconst total = 64;\nconsole.log(total);\n```';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NkYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==';
const now = Date.now();
const source = {
  id: 'prior',
  engine: 'pi',
  modified: now / 1000,
  title: 'Ticket mapping',
  path: 'prior.jsonl',
  excerpt: 'Use the older region mapping.',
  chunks: [{line: 12, role: 'user', text: 'Use the older region mapping.', branch: ''}],
};
const text = '  keep the leading spaces\n    and indentation';
export function seedActions(home, data) {
  mkdirSync(path.join(data, 'threads'), {recursive: true});
  writeFileSync(path.join(home, 'totals.txt'), report);
  mkdirSync(path.join(data, 'uploads'), {recursive: true});
  for (const id of ids) {
    writeFileSync(path.join(data, 'uploads', id + '.png'), Buffer.from(png, 'base64'));
    const thread = {
      id,
      cwd: home,
      title: heading,
      created: now,
      updated: now,
      events: [],
      automatic: false,
      queue: ['discussion', 'scope', 'owner'].map((held, i) => ({
        id: 'held-' + i,
        text: 'Awaiting a decision ' + i,
        from: 'Lee',
        note: 'Confirm scope',
        held,
        at: now,
        parts: i ? [] : [{type: 'image', source: {type: 'url', value: '/api/uploads/' + id + '.png', mimeType: 'image/png'}}],
      })),
      context: [{...source, session: source.id, line: 12, text: source.excerpt}],
      sources: [source.id],
      contextUsage: {tokens: 25000, contextWindow: 100000, percent: 25, at: now},
      run: {id: 'done', status: 'completed', activity: 'Verified totals'},
      files: [
        {
          id: 'e8ef93b2-2664-4079-849a-711fd689f4fe',
          path: path.join(home, 'totals.txt'),
          name: 'totals.txt',
          kind: 'artifact',
          size: report.length,
          mtime: now,
          added: now,
          via: 'write',
        },
      ],
      messages: [
        {
          id: 'ask',
          role: 'user',
          content: [
            {type: 'text', text: 'Review TIC400114 and TIC400115\n\n````pasted\n' + text + '\n````'},
            {type: 'image', source: {type: 'url', value: 'data:image/png;base64,' + png, mimeType: 'image/png'}},
          ],
        },
        {id: 'analysis', role: 'reasoning', content: 'Compare both source counts.'},
        {
          id: 'tools',
          role: 'assistant',
          content: '',
          toolCalls: ['read', 'write'].map((name) => ({id: name, type: 'function', function: {name, arguments: '{"path":"totals.txt"}'}})),
        },
        {id: 'read-result', role: 'tool', toolCallId: 'read', content: '64 rows from the region map'},
        {id: 'write-result', role: 'tool', toolCallId: 'write', content: 'Coach: Check the review first. Why: Staging is on hold.'},
        {id: 'learned-one', role: 'assistant', content: 'Learned from your message: Wait for approval before staging.'},
        {id: 'finished', role: 'assistant', content: reply},
      ],
    };
    writeFileSync(path.join(data, 'threads', id + '.json'), JSON.stringify(thread));
  }
}

export async function checkActions({page, origin, api, button, home, mac, desktop}) {
  const until = async (check) => {
    for (let i = 0; i < 120; i++) {
      if (await check()) return;
      await delay(50);
    }
    throw Error('Timed out waiting for ' + check);
  };
  const name = mac ? 'Mac' : 'Chrome';
  const id = ids[Number(mac)];
  const prefix = '/threads/' + id;
  const thread = await api(prefix);
  const status = await api('/status');
  delete status.setup;
  status.index = {phase: 'ready', sessions: 2, finished: now};
  let notice;
  let seen = false,
    removedProject = false,
    reloaded = false,
    stopped = false,
    details = 0,
    threshold = null,
    locked = false,
    compacted = false;
  const job = {kind: 'subagent', id: 'check', title: 'Check totals', state: 'running', active: true};
  const work = () => ({items: [job], active: +job.active, alive: job.active, at: now});
  const modules = [
    {
      id: 'fixture',
      name: 'Example code host',
      enabled: true,
      version: '1.0.0',
      network: [],
      settings: [],
      values: {},
      secretsSet: {},
      missing: [],
      oauth: {label: 'Example account', connected: true},
      providers: {pullRequests: {links: [{host: 'code.example', path: '/{owner}/{repo}/pull/{number}'}], mergeAction: 'merge'}},
      actions: [{id: 'audit', title: 'Inspect region map', confirm: 'Inspect'}],
    },
  ];
  let configured = true,
    merges = 0,
    signIns = 0,
    disconnected = false;
  const pr = {key: '42', number: '42', url: prUrl, module: 'fixture', moduleName: modules[0].name, repository: 'billing/reports'};
  const revision = {source: 'abc1234', destination: 'def5678', fingerprint: 'sample'};
  const diff = {
    ...revision,
    title: 'Test region report',
    state: 'OPEN',
    sourceBranch: 'billing',
    target: 'main',
    statuses: [],
    blockers: [],
    approvals: 1,
    review: {...revision, at: now},
    diff: 'diff --git a/report.txt b/report.txt\n--- a/report.txt\n+++ b/report.txt\n@@ -1 +1 @@\n-63\n+64\n',
  };
  const lessons = {learning: 'ask', fresh: 0, lessons: [], running: false};
  const decisions = [];
  const skills = {
    improving: [],
    watching: true,
    checking: false,
    proposals: ['report', 'totals'].map((key) => ({
      key,
      skill: key,
      findings: [{id: key, gap: 'Missing region check', change: 'Check the mapping', at: now, thread: id, threadTitle: heading}],
    })),
  };
  const changes = [];
  const photo = '/api/uploads/' + id + '.png';
  const inbox = {
    feeds: [{key: 'example', title: 'Fixture', every: 30, lastAt: now}],
    ignored: ['other'],
    lessonsFresh: 1,
    triage: {ok: false, error: 'Retry grouping', running: false},
    pending: 1,
    automation: 'Test request intake',
    items: [
      {
        key: 'primary',
        source: 'Fixture',
        author: 'Lee',
        text: 'Check billing before staging',
        time: new Date(now).toISOString(),
        images: [photo],
        url: 'https://code.example/discussions/7',
      },
      {key: 'other', source: 'Fixture', author: 'Jamie', time: new Date(now).toISOString(), text: 'Follow up on the region change'},
    ],
    requests: [
      {
        id: 'check',
        title: 'Check the export',
        people: ['Lee'],
        items: ['primary'],
        status: 'open',
        states: {primary: 'discussion'},
        latest: now,
        priority: 'normal',
        summary: 'Review the mapping.',
      },
    ],
  };
  let handedOff = false;
  const approval = 'https://code.example/approve';
  const prRoot = prefix + '/pull-requests';
  const external = [];
  if (mac)
    await desktop.evaluate(({shell}) => {
      globalThis.sentLinks = [];
      shell.openExternal = async (url) => {
        globalThis.sentLinks.push(url);
      };
    });
  else
    await page.context().route('https://code.example/**', async (route) => {
      external.push(route.request().url());
      await route.fulfill({contentType: 'text/html', body: '<p>Simulated consent</p>'});
    });
  const questions = ['select', 'confirm', 'confirm', 'input', 'editor', 'select'].map((method, i) => ({
    method,
    id: 'q' + i,
    at: now,
    title: 'Decision ' + i,
    options: ['First', 'Second'],
  }));
  const answers = [],
    retry = [],
    sessions = [];
  let finder = {},
    searches = 0;
  const query = 'Find the ticket mapping';
  const match = {
    ...source,
    cwd: home,
    canContinue: true,
    recentlyActive: true,
    why: 'Matched the ticket.',
    state: 'Reviewed',
    action: 'split',
  };
  const menu = (label) => button(page, label).click();
  const close = async (label) => menu(mac ? 'Close inspector' : label);
  const confirm = (pattern, yes = true) =>
    page.once('dialog', async (d) => {
      assert.match(d.message(), pattern);
      await (yes ? d.accept() : d.dismiss());
    });
  await page.addInitScript(() => {
    window.fixtureCopies = [];
    let allowed = false;
    window.SpeechRecognition = class {
      start() {
        if (!allowed) {
          allowed = true;
          this.onerror({error: 'not-allowed'});
          return;
        }
        this.onstart();
        this.onresult({resultIndex: 0, results: [{0: {transcript: 'draft voice input'}, isFinal: false}]});
      }
      stop() {
        const final = {resultIndex: 0, results: [{0: {transcript: 'final voice input'}, isFinal: true}]};
        this.onresult(final);
        this.onresult(final);
        this.onend();
      }
      abort() {}
    };
    window.Notification = class {
      static permission = sessionStorage.getItem('testPermission') || 'default';
      static async requestPermission() {
        this.permission = this.permission === 'default' ? 'denied' : 'granted';
        sessionStorage.setItem('testPermission', this.permission);
        return this.permission;
      }
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.fixtureCopies.push(value);
        },
      },
    });
  });
  // Electron's session protocol bypasses Playwright request routing. Keep the exact
  // same fixture boundary on both clients and pass unhandled fetches to the real service.
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (resource, init) => {
      if (typeof resource === 'string' && resource.startsWith('/api/') && !resource.startsWith('/api/copilotkit')) {
        const result = await window.fixtureApi(resource, init?.body);
        if (result) return Response.json(result.json, {status: result.status});
      }
      return fetch(resource, init);
    };
  });
  await page.exposeFunction('fixtureApi', async (resource, raw) => {
    const url = new URL(resource, origin);
    const key = url.pathname.slice(4);
    const body = raw ? JSON.parse(raw) : undefined;
    const send = (json, status = 200) => ({json, status});
    if (key === '/modules') return send({modules, runs: []});
    if (key === '/modules/fixture/actions/audit/fields') return send({error: 'Configure the example account first.'}, 400);
    if (key === '/modules/fixture/oauth/disconnect') {
      modules[0].oauth.connected = false;
      disconnected = true;
      return send({modules});
    }
    if (key === '/modules/fixture/oauth/start') {
      signIns++;
      return send({url: approval});
    }
    if (key === prRoot) return send({providers: [{module: 'fixture', name: pr.moduleName, configured}], prs: [{...pr, configured}]});
    if (key === prRoot + '/42/diff') return send(diff);
    if (key === prRoot + '/42/preview')
      return send({token: 'fixture-only', summary: 'Merge fixture #42?', confirmLabel: 'Approve fixture merge'});
    if (key === prRoot + '/42/merge') {
      assert.deepEqual(body, {token: 'fixture-only'});
      merges++;
      return send({status: 'succeeded', result: {text: 'Simulated merge accepted'}});
    }
    if (key === '/lessons') return send(lessons);
    if (key === '/lessons/learning') {
      decisions.push(body);
      lessons.learning = body.on ? 'on' : 'off';
      return send(lessons);
    }
    if (key === '/coach')
      return send({
        enabled: false,
        model: '',
        models: [],
        active: '',
        stats: {notes: 1, followed: 1},
        recent: [{id: 'first', at: now, outcome: 'followed', note: 'Check region before staging', thread: id, title: heading}],
      });
    if (key === '/skills/proposals') return send(skills);
    if (key.startsWith('/skills/proposals/')) {
      changes.push([key.split('/').pop(), body.key]);
      skills.proposals = skills.proposals.filter((p) => p.key !== body.key);
      return send({...skills, thread: key.endsWith('/improve') ? id : undefined});
    }
    if (key === '/inbox') return send(inbox);
    if (key === '/inbox/regroup') {
      inbox.pending = 0;
      inbox.triage.ok = true;
      return send(inbox);
    }
    if (key === '/inbox/promote') {
      assert.equal(body.key, 'other');
      inbox.ignored = [];
      inbox.requests.push({...inbox.requests[0], id: 'review', title: 'Promoted region review', items: ['other'], states: {}});
      return send(inbox);
    }
    if (key === '/inbox/requests/check/automate') {
      handedOff = true;
      inbox.requests[0].thread = id;
      return send(inbox);
    }
    if (key.startsWith('/inbox/requests/')) return send(inbox);
    if (key === '/status') return send(status);
    if (key === '/models') return send({defaults: {model: 'fixture/fast', thinking: 'off'}, models: [], thinkingLevels: []});
    if (key === '/threads' && !body)
      return send([
        {
          ...thread,
          projects: removedProject ? [] : [{name: 'Billing', key: 'billing'}],
          tickets: ['TIC400114', 'TIC400115'],
          attention: seen ? undefined : {kind: 'reply', label: 'New reply', at: now},
        },
        {...thread, id: ids[Number(!mac)], title: 'Unassigned notes', projects: [], attention: notice},
      ]);
    if (key === prefix) return send({...thread, background: work(), question: questions[answers.length]});
    if (key === prefix + '/seen') {
      seen = true;
      return send({});
    }
    if (key === prefix + '/question') {
      answers.push(body);
      return send({});
    }
    if (key === prefix + '/background') return send(work());
    if (key === prefix + '/background/subagent/check')
      return send({...job, output: ++details === 1 ? 'Reading rows' : 'All 64 rows checked'});
    if (key === prefix + '/background/stop') {
      job.active = false;
      job.state = 'stopped';
      stopped = true;
      return send(work());
    }
    if (key === '/compaction') {
      if (body) {
        assert.equal(body.model, 'fixture/fast');
        threshold = body.threshold;
      }
      return send({
        enabled: true,
        source: locked ? 'folder' : 'default',
        defaultReserve: 10000,
        reserveTokens: threshold === null ? 10000 : 100000 - threshold,
      });
    }
    if (key === prefix + '/context') {
      if (!url.search) compacted = true;
      return send({});
    }
    if (key === prefix + '/retry') {
      retry.push(body);
      return send({});
    }
    if (key === '/sources/prior') return send({...source, cwd: home});
    if (key === '/index') return send({error: 'Fixture scan unavailable. Retry.'}, 503);
    if (key === '/reload') {
      reloaded = true;
      return send({});
    }
    if (key === '/finder' && body) {
      assert.equal(body.query, query);
      searches++;
      finder = {
        id: 'result' + searches,
        query,
        status: searches === 1 ? 'running' : 'done',
        steps: [{at: now, text: 'Ranking ticket matches'}],
        summary: 'Most relevant results',
        matches: [match, {...match, id: 'import', engine: 'codex', canContinue: false, recentlyActive: false}],
      };
      return send(finder);
    }
    if (key === '/finder/' + finder.id + '/cancel') {
      finder = {...finder, status: 'failed', error: 'Cancelled'};
      return send({});
    }
    if (key === '/finder/' + finder.id) return send(finder);
    if (key === '/threads/from-session') {
      sessions.push([body.sessionId, body.action]);
      return send(thread);
    }
    return null;
  });
  page.setDefaultTimeout(7000);
  try {
    await page.goto(origin + (mac ? '/__muster/' : '/') + '?thread=' + id);
    await page.locator('.thread-bar').waitFor();
    const filter = page.locator('.project-filter select');
    await filter.selectOption('billing');
    await page.locator('.ticket-tag').waitFor();
    assert.equal(await page.locator('.ticket-tag').getAttribute('title'), 'TIC400114, TIC400115');
    assert.equal(await page.getByText('Unassigned notes', {exact: true}).count(), 0);
    await page.reload();
    await page.locator('.ticket-tag').waitFor();
    assert.equal(await filter.inputValue(), 'billing');
    await filter.selectOption('-');
    await page.getByText('Unassigned notes', {exact: true}).waitFor();
    assert.equal(await page.locator('.ticket-tag').count(), 0);
    await filter.selectOption('billing');
    removedProject = true;
    await menu('App menu');
    await page.locator('.app-menu button').filter({hasText: 'Reload app'}).click();
    await page.waitForURL(/r=\d+/);
    await page.getByText('Unassigned notes', {exact: true}).waitFor();
    assert.ok(reloaded && seen);
    assert.equal(await filter.count(), 0);
    if (mac) {
      await page.keyboard.press('Meta+b');
      await page.locator('.no-sidebar').waitFor();
      await menu('Toggle sidebar');
    } else {
      await page.setViewportSize({width: 390, height: 844});
      await page.getByRole('button', {name: /^Toggle sessions/}).click();
      await page.locator('.sidebar.visible').waitFor();
      await page.getByRole('button', {name: /^Toggle sessions/}).click();
      await page.setViewportSize({width: 1440, height: 900});
    }
    await page.locator('.index-status button').click();
    await page.getByText('Fixture scan unavailable. Retry.', {exact: false}).waitFor();
    await menu('Dismiss error');
    console.log(name, 'sidebar, project filters, reply, tickets, reload and index recovery passed');
    const card = page.locator('.question-card');
    for (const [i, answer] of ['Second', 'Yes', 'No', 'short', 'first\nsecond', 'Skip this question'].entries()) {
      await card.getByText('Decision ' + i, {exact: true}).waitFor();
      if (i === 3 || i === 4) {
        await card.locator('textarea').fill(answer);
        if (i === 3) await card.locator('textarea').press('Enter');
        else await button(card, 'Send answer').click();
      } else await button(card, answer).click();
    }
    await card.waitFor({state: 'hidden'});
    assert.deepEqual(
      answers,
      [{value: 'Second'}, {confirmed: true}, {confirmed: false}, {value: 'short'}, {value: 'first\nsecond'}, {skip: true}].map((v, i) => ({
        ...v,
        question: 'q' + i,
      })),
    );
    await button(page, '1 subagent running').waitFor();
    await page.locator('.background-strip').filter({hasText: '1 subagent running'}).click();
    await page.locator('.background-row').click();
    await page.getByText('Reading rows', {exact: true}).waitFor();
    await page.getByText('All 64 rows checked', {exact: true}).waitFor();
    await page.locator('.background-panel header .quiet').click();
    confirm(/Stop this background/);
    await menu('Stop it');
    await page.locator('.background-state.stopped').waitFor();
    assert.ok(stopped);
    await close('Close background work');
    console.log(name, 'question decisions, background progress and stop passed');
    const meter = page.locator('.context-meter');
    assert.equal(await meter.innerText(), '25%');
    await meter.click();
    await page.locator('.context-details').getByText('25% of the context window used').waitFor();
    const slider = page.locator('#auto-compact-range');
    await slider.press('ArrowLeft');
    await page.getByText(/Saved. Applies/).waitFor();
    assert.equal(threshold, 85000);
    await menu('Reset to Pi default');
    await delay(750);
    assert.equal(threshold, null);
    await page.locator('.menu-backdrop').click({position: {x: 1, y: 1}});
    locked = true;
    await meter.click();
    await page.locator('.auto-compact input:disabled').waitFor();
    await page.locator('.context-details button.menu-item').click();
    await until(() => compacted);
    assert.ok(compacted);
    await menu('Thread options');
    await page.getByLabel('Show thinking', {exact: true}).check();
    await page.getByLabel('Show tool calls', {exact: true}).check();
    await page.locator('.thread-menu button').filter({hasText: 'Sources and lessons ·'}).click();
    await page.locator('.context-entry button').click();
    await page.getByRole('dialog', {name: 'Source preview'}).waitFor();
    await page.getByRole('dialog', {name: 'Source preview'}).getByText(source.excerpt, {exact: false}).first().waitFor();
    if (mac) await menu('Close inspector');
    else await page.locator('.preview header button').first().click();
    await page.locator('.context-head button').click();
    console.log(name, 'usage, threshold, folder override, compaction and cited source passed');
    await page.reload();
    await page.locator('.thinking-body').waitFor();
    await page.locator('.thinking summary').click();
    assert.equal(await page.locator('.thinking-body').isVisible(), false);
    await page.locator('.thinking summary').click();
    await page.locator('.tool-call.done summary').click();
    await page.locator('.tool-output').getByText('64 rows from the region map').waitFor();
    await page.locator('.coach-card.learned').waitFor();
    await menu('Thread options');
    await page.getByLabel('Show tool calls', {exact: true}).uncheck();
    await page.locator('.menu-backdrop').click({position: {x: 1, y: 1}});
    await page.locator('.coach-card.paused').waitFor();
    const editor = page.locator('.copilotKitInput textarea');
    await editor.fill('Existing draft');
    await menu('Start voice typing');
    await page
      .locator('.dictation-error')
      .getByText(/access was denied/)
      .waitFor();
    assert.equal(await editor.inputValue(), 'Existing draft');
    await menu('Start voice typing');
    await page.locator('.dictation-interim').getByText('draft voice input').waitFor();
    await menu('Stop voice typing');
    assert.equal(await editor.inputValue(), 'Existing draft final voice input');
    await editor.fill('Do not lose this draft');
    await menu('Reload latest messages');
    await page.locator('.copilotKitMessage table td').filter({hasText: 'West'}).waitFor();
    assert.equal(await editor.inputValue(), 'Do not lose this draft');
    await menu('Copy to clipboard');
    assert.equal(await page.evaluate(() => window.fixtureCopies.at(-1)), reply);
    await page.locator('.copilotKitCodeBlockToolbarButton').last().click();
    assert.equal((await page.evaluate(() => window.fixtureCopies.at(-1))).trimEnd(), 'const total = 64;\nconsole.log(total);');
    confirm(/not undone/, false);
    await menu('Retry: run your last message again without this reply');
    assert.equal(retry.length, 0);
    confirm(/not undone/);
    await menu('Retry: run your last message again without this reply');
    await until(() => retry.length === 1);
    assert.equal(retry.length, 1);
    await page.locator('.snippet-card').click();
    await page
      .locator('.snippet-modal button')
      .filter({hasText: /^Copy$/})
      .click();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.fixtureCopies.at(-1)), text);
    await page.locator('.copilotKitUserMessage img').first().click();
    await page.getByRole('dialog', {name: 'Image', exact: true}).waitFor();
    await menu('Close image');
    await page.locator('.lightbox').waitFor({state: 'hidden'});
    console.log(name, 'persisted thinking, tool results, Coach, lesson, table, paste and image passed');
    const clickExternal = async (link, url) => {
      assert.equal(await link.getAttribute('href'), url);
      if (mac) {
        await link.click();
        await until(() => desktop.evaluate((_, url) => globalThis.sentLinks.includes(url), url));
      } else {
        const [target] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
        await target.waitForURL(url);
        assert.ok(external.includes(url));
        await target.close();
      }
    };
    const popup = async (link, expected) => {
      const next = page.context().waitForEvent('page');
      await link.click();
      const opened = await next;
      try {
        await opened.waitForLoadState();
        assert.equal(new URL(opened.url()).origin, origin);
        if (expected === photo) {
          assert.equal(new URL(opened.url()).pathname, photo);
          await opened.locator('img').evaluate((img) => img.decode());
        } else {
          assert.equal(await opened.locator('pre').textContent(), expected);
        }
      } finally {
        await opened.close();
      }
    };
    const queued = page.locator('.queue-panel');
    for (const label of ['Being discussed', 'Changes the scope', 'Waiting for you']) {
      const row = queued.locator('li').filter({hasText: label});
      assert.match(await row.innerText(), /From Lee/);
      assert.match(await row.innerText(), /Confirm scope/);
    }
    await popup(queued.locator('.queue-images a').first(), photo);
    const fileLink = page.locator('.copilotKitMessage code.file-link').first();
    assert.equal(await fileLink.getAttribute('role'), 'button');
    await fileLink.press('Enter');
    await page.locator('.file-text').waitFor();
    assert.equal(await page.locator('.file-text').textContent(), report);
    await popup(page.locator('.file-head a').first(), report);
    const download = page.locator('.file-head a[download]');
    if (mac) {
      await desktop.evaluate(
        ({session}, file) =>
          session.defaultSession.once('will-download', (_event, item) => {
            item.setSavePath(file);
            item.once('done', (_, state) => {
              globalThis.downloadState = [state, item.getFilename()];
            });
          }),
        path.join(home, 'downloaded.txt'),
      );
      await download.click();
      await until(() => desktop.evaluate(() => !!globalThis.downloadState));
      assert.deepEqual(await desktop.evaluate(() => globalThis.downloadState), ['completed', 'totals.txt']);
      assert.equal(readFileSync(path.join(home, 'downloaded.txt'), 'utf8'), report);
    } else {
      const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);
      assert.equal(saved.suggestedFilename(), 'totals.txt');
      assert.equal(readFileSync(await saved.path(), 'utf8'), report);
    }
    await page.locator('.files-panel header .quiet').click();
    await page.getByRole('tab', {name: /Artifacts/}).click();
    await menu('Remove totals.txt from the list');
    await button(page, 'Remove totals.txt from the list').waitFor({state: 'hidden'});
    assert.equal(readFileSync(path.join(home, 'totals.txt'), 'utf8'), report);
    thread.files = (await api(prefix)).files || [];
    assert.equal(thread.files.length, 0);
    await fileLink.waitFor({state: 'detached'});
    await close('Close files');
    console.log(name, 'held messages, image popup, file open, download and unlist passed');
    const prLink = page.locator('.copilotKitMessage a.pr-link').first();
    await prLink.click();
    await page.locator('.pr-name').getByText(diff.title).waitFor();
    await clickExternal(page.locator('.pr-source'), prUrl);
    await menu('Merge…');
    await button(page.locator('.pr-confirm'), 'Cancel').click();
    assert.equal(merges, 0);
    await menu('Merge…');
    await menu('Approve fixture merge');
    await page.getByText('Simulated merge accepted').waitFor();
    assert.equal(merges, 1);
    await close('Close files');
    configured = false;
    await prLink.click();
    await menu('Open Example code host');
    await page.locator('.module-card').waitFor();
    confirm(/Disconnect Example/);
    await menu('Disconnect');
    await button(page, 'Connect Example account').waitFor();
    assert.ok(disconnected);
    await close('Close');
    await menu('Actions');
    await page.locator('.module-action-list button').filter({hasText: 'Inspect region map'}).click();
    await menu('Open module settings');
    await page.getByRole('dialog', {name: /^(Modules|Example code host)$/}).waitFor();
    await close('Close');
    console.log(name, 'PR link, setup, fake merge cancellation and approval, disconnect and settings passed');
    await button(page, 'New session').click();
    const box = page.locator('.finder textarea').first();
    await box.fill(query);
    confirm(/matching history excerpts/);
    await box.press('Control+Enter');
    await page.locator('.finder-progress').waitFor();
    await button(page, 'Cancel').click();
    await page.locator('.run-error').filter({hasText: 'Cancelled'}).waitFor();
    assert.equal(await box.inputValue(), query);
    confirm(/matching history excerpts/);
    await menu('Try again');
    await page.locator('.match .warn').waitFor();
    assert.equal(searches, 2);
    const choices = page.locator('.match');
    assert.equal(
      await choices
        .nth(1)
        .getByRole('button', {name: /^Resume original/})
        .isDisabled(),
      true,
    );
    confirm(/last few minutes/, false);
    await choices
      .first()
      .getByRole('button', {name: /^Resume original/})
      .click();
    assert.deepEqual(sessions, []);
    for (const [index, label] of [
      [0, 'Resume original'],
      [0, 'Continue in Muster'],
      [1, 'Continue in Muster'],
      [1, 'Start related task'],
    ]) {
      if (sessions.length) {
        await box.fill(query);
        confirm(/matching history excerpts/);
        await menu('Find sessions');
      }
      if (label === 'Resume original') confirm(/last few minutes/);
      await choices
        .nth(index)
        .getByRole('button', {name: new RegExp('^' + label)})
        .click();
      await page.locator('.thread-bar').waitFor();
      await menu('New session');
    }
    assert.deepEqual(sessions, [
      ['prior', 'continue'],
      ['prior', 'split'],
      ['import', 'split'],
      ['import', 'new'],
    ]);
    console.log(name, 'finder, provider notice, cancel, retry, recommendations, Resume original, Continue in Muster and Start related task passed');
    if (mac) {
      await desktop.evaluate(
        ({dialog}, folder) => {
          let first = true;
          dialog.showOpenDialog = async () => {
            if (first) {
              first = false;
              return {canceled: true, filePaths: []};
            }
            return {canceled: false, filePaths: [folder]};
          };
        },
        path.join(home, 'data'),
      );
      const selected = page.locator('#cwd');
      const before = await selected.inputValue();
      await menu('Choose folder…');
      assert.equal(await selected.inputValue(), before);
      await menu('Choose folder…');
      await until(async () => (await selected.inputValue()) === path.join(home, 'data'));
    } else {
      await page.locator('.finder-options summary').click();
      await page.locator('#cwd').fill(path.join(home, 'data'));
    }
    await menu('Not now');
    await until(() => decisions.length === 1);
    await page.reload();
    await page.locator('.finder').waitFor();
    assert.equal(lessons.learning, 'off');
    assert.equal(await page.locator('.learn-offer').count(), 0);
    lessons.learning = 'ask';
    await page.reload();
    await menu('Learn from the last 30 days');
    await page.getByText(/Nothing to learn from/).waitFor();
    assert.deepEqual(decisions, [
      {on: false, days: 30},
      {on: true, days: 30},
    ]);
    await button(page.locator('.learn-offer'), 'Close').click();
    await page.locator('.learn-offer').waitFor({state: 'hidden'});
    const inboxTab = page.getByRole('button', {name: /^Inbox/}).first();
    await inboxTab.click();
    await page.locator('.inbox-error button').click();
    await page.locator('.inbox-error').waitFor({state: 'hidden'});
    assert.ok(inbox.triage.ok);
    await page.locator('.inbox-other summary').click();
    await menu('Make request');
    await page.getByText('Promoted region review', {exact: true}).waitFor();
    const request = page.locator('.sidebar .request').filter({hasText: 'Check the export'});
    await request.locator('.request-toggle').click();
    const discussion = page.locator('.inbox-message').filter({hasText: 'Check billing before staging'});
    assert.match(await discussion.locator('.message-state').getAttribute('title'), /Held back/);
    await clickExternal(discussion.locator('a[title="Open in Fixture"]'), inbox.items[0].url);
    await popup(discussion.locator('.inbox-images a'), photo);
    await button(page, 'Hand to automation').first().click();
    await until(() => handedOff);
    if (mac) await menu('Close inspector');
    await page.locator('.lessons-digest').click();
    await page.locator('.coach-record button').click();
    await page.locator('.coach-notes').getByText('Followed', {exact: true}).waitFor();
    const proposals = page.locator('.toolsmith .lesson-card');
    await proposals.first().locator('.lesson-quotes-toggle').click();
    assert.equal(await proposals.first().locator('.toolsmith-findings span').innerText(), 'Missing region check');
    await proposals.first().locator('.toolsmith-findings button').click();
    await page.locator('.thread-bar').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('thread'), id);
    await menu('Learnings');
    await button(proposals.first(), 'Dismiss').click();
    await until(() => changes.length === 1);
    assert.deepEqual(changes, [['dismiss', 'report']]);
    await button(proposals.last(), 'Improve skill').click();
    await page.getByRole('dialog', {name: 'Learnings', exact: true}).waitFor({state: 'hidden'});
    assert.deepEqual(changes, [
      ['dismiss', 'report'],
      ['improve', 'totals'],
    ]);
    console.log(name, 'learning consent, regrouping, discussion, attachment, promotion, handoff, Coach and Toolsmith passed');
    const rule = 'Always check totals in the ' + name + ' sample.';
    await editor.fill('remember: ' + rule);
    await menu('Send');
    await until(async () => (await api('/lessons')).lessons.some((lesson) => lesson.rule === rule));
    if (!mac) {
      const toggle = async (label) => {
        await menu('App menu');
        await page.locator('.app-menu button').filter({hasText: label}).click();
      };
      await toggle('Turn on notifications');
      await page.getByText(/Notifications are blocked/).waitFor();
      await menu('Dismiss error');
      await toggle('Turn on notifications');
      await toggle('Turn off notifications');
      await page.reload();
      await menu('App menu');
      await page.locator('.app-menu button').filter({hasText: 'Turn on notifications'}).waitFor();
      await page.locator('.menu-backdrop').click({position: {x: 1, y: 1}});
      notice = {kind: 'question', at: now + 1, label: 'Decision needed'};
      await menu('Reload latest messages');
      await menu('Dismiss');
      await page.locator('.notice-open').waitFor({state: 'hidden'});
      notice = {...notice, at: now + 2};
      await menu('Reload latest messages');
      await page.locator('.notice-open').click();
      await page.waitForURL('**/*thread=' + ids[1]);
      notice = undefined;
    }
    await menu('App menu');
    await page
      .locator('.app-menu button')
      .filter({hasText: /^Modules/})
      .click();
    const picker = page.locator('.module-picker button').first();
    await page.locator('.module-picker button:visible,.module-connect:visible').first().waitFor();
    if (await picker.isVisible()) await picker.click();
    await page
      .locator('.module-connect')
      .getByText(/Sign in to Example account/)
      .waitFor();
    await menu('Connect Example account');
    await until(() => signIns === 1);
    if (mac) await until(() => desktop.evaluate((_, url) => globalThis.sentLinks.includes(url), approval));
    else await page.waitForURL(approval);
    console.log(name, 'explicit remember prompt and isolated OAuth handoff passed');
  } catch (e) {
    console.error(
      name,
      (
        await page
          .locator('body')
          .innerText({timeout: 1000})
          .catch(() => '')
      ).slice(0, 850),
    );
    throw e;
  }
}

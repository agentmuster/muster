// Add old local work to a workspace that started empty. Everything lives under the fixture home.
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export async function checkFirstImport({page, home, api, button, capture}) {
  const archives = path.join(home, '.codex/archived_sessions');
  const parent = path.join(home, 'work');
  mkdirSync(archives, {recursive: true});
  const sample = (id, cwd, message) => {
    const rows = [
      {type: 'session_meta', payload: {id, cwd}},
      {type: 'event_msg', timestamp: '2001-06-11T12:00:00Z', payload: {type: 'user_message', message}},
    ];
    writeFileSync(path.join(archives, id + '.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  };
  for (const name of ['billing', 'catalog']) {
    const repo = path.join(parent, name);
    mkdirSync(path.join(repo, '.git'), {recursive: true});
    sample(name, repo, 'Review ' + name + ' changes');
  }
  sample('parent', parent, 'Check inventory import');
  await button(page, 'Check again').click();
  await page.locator('.discovery').getByText('3 files', {exact: true}).waitFor();
  assert.equal(await page.getByLabel('Import messages from').inputValue(), '90');
  await page.getByRole('checkbox', {name: /Codex/}).check();
  await button(page, 'Build local search only').click();
  await page.getByText('No sessions matched these choices').waitFor();
  await capture(page, 'web-old-history');
  assert.equal((await api('/status')).index.sessions, 0);
  await button(page, 'Review all dates').click();
  assert.equal(await page.getByLabel('Import messages from').inputValue(), 'all');
  assert.ok((await api('/status')).setup.history.since, 'reviewing the range must not expand the saved scope');
  await button(page, 'Build local search only').click();
  await button(page, 'Choose your first task').click();
  const filter = page.getByLabel('Project in these results');
  await filter.selectOption({label: 'billing'});
  assert.equal(await page.locator('.setup-task').count(), 1);
  assert.match(await page.locator('.setup-task').innerText(), /Review billing changes/);
  assert.match(await page.locator('.setup-task').innerText(), /2001/, 'copying the archive must not make it appear current');
  await filter.selectOption('');
  await page.locator('.setup-task').filter({hasText: 'Check inventory import'}).click();
  await button(page, 'catalog').click();
  assert.equal(await page.getByLabel('Working folder').inputValue(), path.join(parent, 'catalog'));
  await capture(page, 'web-choose-repository');
  await button(page, 'Open workspace').click();
  await page.locator('.source-card').filter({hasText: 'Check inventory import'}).waitFor();
  const status = await api('/status');
  assert.equal(status.index.sessions, 3);
  assert.equal(status.setup.analysis.state, 'skipped');
  assert.deepEqual(status.onboarding, {daily: false, coach: false});
  console.log('Verified fresh start, later import, date recovery, project selection and local-only search.');
}

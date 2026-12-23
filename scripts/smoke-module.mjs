// Uses a fixture with no network permissions, external commands or credentials.
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function checkModule({page, home, name, button, close, capture}) {
  const folder = path.join(home, 'sample-module-' + name);
  const moduleName = 'Local export check';
  mkdirSync(folder);
  function version(version) {
    writeFileSync(
      path.join(folder, 'muster-module.json'),
      JSON.stringify({
        id: 'sample-' + name,
        name: moduleName,
        version,
        apiVersion: 1,
        entry: './index.mjs',
        network: [],
        settings: [{key: 'project', label: 'Project label', type: 'string', required: true}],
        actions: [{id: 'review', title: 'Summarize sample export'}],
      }),
    );
    writeFileSync(
      path.join(folder, 'index.mjs'),
      `export default {actions: {review: {
      async fields() {return []},
      async preview(ctx) {return {summary:'Review '+ctx.settings.project, details:['No changes or network access'],confirmLabel:'Run preview check'}},
      async run(ctx) {return {text:'Sample export checked for '+ctx.settings.project}}
    }}};`,
    );
  }
  const settings = async () => {
    await button(page, 'App menu').click();
    await page
      .locator('.app-menu .menu-item')
      .filter({hasText: /^Modules/})
      .first()
      .click();
    await page.getByRole('dialog', {name: /^(Modules|Local export check)$/}).waitFor();
  };
  const review = async () => {
    await page.getByRole('tab', {name: 'Browse'}).click();
    await page.locator('.module-link-install summary').click();
    await page.locator('.module-link-install input').first().fill(folder);
    await button(page, 'Review').click();
    await page.locator('.module-consent').getByText('Not reviewed', {exact: true}).waitFor();
    await page.locator('.module-consent').getByText('Summarize sample export', {exact: false}).first().waitFor();
  };
  version('1.0.0');
  await settings();
  await review();
  await capture(page, name + '-install');
  await button(page, 'Cancel').click();
  await review();
  await button(page, 'Install').click();
  const card = page.locator('.module-card');
  await card.getByText(/Installed. Fill/).waitFor();
  const toggle = card.getByRole('switch');
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  await card.locator('input').first().fill('Billing');
  if (name === 'mac') {
    await button(page, 'Learnings').click();
    await settings();
    await page.waitForFunction(() => document.querySelector('.module-card input')?.value === 'Billing');
    assert.equal(await card.locator('input').first().inputValue(), 'Billing');
  }
  await button(card, 'Save').click();
  await card.getByText('Saved', {exact: true}).waitFor();
  await toggle.click();
  await card.getByRole('switch', {name: moduleName + ' on'}).waitFor();
  await card.getByText('Saved', {exact: true}).waitFor();
  await close();
  await button(page, 'Actions').click();
  await page.getByRole('button', {name: /Summarize sample export/}).click();
  await button(page, 'Preview').click();
  await page.getByText('Review Billing', {exact: true}).waitFor();
  await capture(page, name + '-action-review');
  await button(page, 'Back').last().click();
  await button(page, 'Preview').click();
  await button(page, 'Run preview check').click();
  await page.getByText('Sample export checked for Billing', {exact: true}).waitFor();
  await capture(page, name + '-action-result');
  await button(page, 'Back to actions').click();
  await close();
  await settings();
  if (name === 'mac') await button(page, '← All modules').click();
  await page.getByRole('button', {name: /Local export check/}).click();
  await card.getByRole('switch', {name: moduleName + ' on'}).click();
  await card.getByRole('switch', {name: moduleName + ' off'}).waitFor();
  await button(page, '← All modules').click();
  version('1.1.0');
  await review();
  await button(page, 'Update').click();
  await card.getByText(/Updated to 1.1.0/).waitFor();
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Roll back to 1.0.0').click();
  await card.locator('header').getByText(/1.0.0/).waitFor();
  page.once('dialog', (dialog) => dialog.accept());
  await button(card, 'Remove').click();
  await card.waitFor({state: 'hidden'});
  await close();
  console.log(name, 'local module install, preview, action, update, rollback and removal passed');
}

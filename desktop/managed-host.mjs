import {existsSync, readFileSync, writeFileSync, chmodSync} from 'node:fs';
import {shell} from 'electron';
import path from 'node:path';
import {diagnostics, lifecycle} from './lifecycle.mjs';

export function managedHost({app, dialog, where, client, reload}) {
  const manifestPath = path.join(import.meta.dirname, 'managed/release.json');
  const archive = path.join(process.resourcesPath, 'service.tgz');
  const bundled = app.isPackaged && existsSync(manifestPath) && existsSync(archive);
  const service = lifecycle({where});
  let working = false;
  function demo() {
    app.relaunch({args: [...process.argv.slice(1).filter((arg) => arg !== '--live'), '--preview']});
    app.quit();
  }
  async function manage(action) {
    if (working) return false;
    working = true;
    let retry = false;
    try {
      const info = await service.inspect();
      if (action === 'diagnostics') {
        await dialog.showMessageBox({message: 'Local service diagnostics', detail: JSON.stringify(diagnostics(info), null, 2)});
        return false;
      }
      if (action === 'install' && info.up) return true;
      let migrate = false,
        managedPi = false,
        force = false;
      if (info.legacy && action === 'install' && !info.occupied) {
        const {response} = await dialog.showMessageBox({
          message: 'Migrate the stopped source installation?',
          detail: 'Reuse its data, port and environment settings. Keep the checkout and save its previous login service for removal.',
          buttons: ['Migrate', 'Cancel'],
          cancelId: 1,
          defaultId: 1,
        });
        if (response !== 0) return false;
        migrate = true;
      }
      if (action === 'install') {
        const {response} = await dialog.showMessageBox({
          message: 'Set up the local service?',
          detail:
            'Use the private Node and Python runtimes. Choose bundled Pi or keep your existing Pi installation. You can browse history without signing in to a provider.',
          buttons: ['Use bundled Pi', 'Use existing Pi', 'Cancel'],
          cancelId: 2,
          defaultId: 1,
        });
        if (response === 2) return false;
        managedPi = response === 0;
      }
      if (action !== 'install' || info.jobs) {
        const {response} = await dialog.showMessageBox({
          type: 'warning',
          message:
            action === 'uninstall'
              ? 'Remove the managed service?'
              : action === 'rollback'
                ? 'Restore the previous release?'
                : 'Restart the service with this app’s release?',
          detail:
            (info.jobs ? info.jobs + ' active jobs will be interrupted. ' : '') +
            'Your projects, account, threads, history, settings, lessons and automations will stay on this Mac.',
          buttons: [action === 'uninstall' ? 'Remove service' : 'Continue', 'Cancel'],
          cancelId: 1,
          defaultId: 1,
        });
        if (response !== 0) return false;
        force = !!info.jobs;
      }
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      await service.apply(action, {manifest, archive, managedPi, migrate, force});
      client.token = undefined;
      if (action !== 'uninstall') await client.signIn();
      await reload(action);
      return action !== 'uninstall';
    } catch (error) {
      const safe = String(error.message).split('\n')[0];
      const detail = /^[A-Za-z0-9 ,.()’-]+$/.test(safe)
        ? safe
        : 'Setup could not finish. Check the port, storage and Login Items permissions.';
      const {response} = await dialog.showMessageBox({
        type: 'warning',
        message: 'Muster could not change the local service',
        detail,
        buttons: ['Retry', 'View diagnostics', 'Try sample data', 'Cancel'],
        cancelId: 3,
        defaultId: 3,
      });
      if (response === 2) demo();
      if (response < 2) retry = response === 0 ? action : 'diagnostics';
    } finally {
      working = false;
    }
    return retry ? manage(retry) : false;
  }
  async function begin() {
    if (!bundled || (await client.health())) return true;
    if (!service.current() && !process.argv.includes('--live')) {
      const {response} = await dialog.showMessageBox({
        message: 'Welcome to Muster',
        detail: 'Explore an offline sample or set up a local service to work with your own projects.',
        buttons: ['Explore a sample workspace', 'Set up my workspace', 'Cancel'],
        cancelId: 2,
      });
      if (response === 0) demo();
      if (response !== 1) return false;
    }
    return manage('install');
  }
  function menu() {
    if (!bundled) return [];
    const commands = service.current()
      ? [
          ['repair', 'Update or repair…'],
          ['rollback', 'Restore previous version…'],
          ['uninstall', 'Remove managed service…'],
        ]
      : [['install', 'Set up managed service…']];
    commands.push(['diagnostics', 'Diagnostics…']);
    return [
      {label: 'Local service', submenu: commands.map(([action, label]) => ({label, click: () => void manage(action)}))},
      {label: 'Sample workspace · privacy mode…', click: demo},
    ];
  }
  async function openPi() {
    const record = service.current();
    if (!record) return false;
    const {env} = service.plan(record);
    if (!path.isAbsolute(env.PI_BIN) || !existsSync(env.PI_BIN)) return false;
    const {response} = await dialog.showMessageBox({
      message: 'Open Pi in Terminal?',
      detail: 'Use /login inside Pi. Sign in directly with your provider. Muster does not collect credentials in chat.',
      buttons: ['Open Pi', 'Cancel'],
      cancelId: 1,
      defaultId: 1,
    });
    if (response !== 0) return false;
    const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
    const launcher = path.join(app.getPath('userData'), 'Connect Pi.command');
    writeFileSync(launcher, '#!/bin/sh\ncd "$HOME"\nexport PATH=' + quote(env.PATH) + '\nexec ' + quote(env.PI_BIN) + '\n', {mode: 0o700});
    chmodSync(launcher, 0o700);
    return !(await shell.openPath(launcher));
  }
  return {begin, menu, openPi};
}

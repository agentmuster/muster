// Record real interactions with the bundled offline sample. The --preview host has no live service or filesystem bridge.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {_electron} from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const output = path.resolve(process.argv[2] || '.data/walkthrough');
const packaged = process.env.MUSTER_SAMPLE_APP;
const home = mkdtempSync(path.join(tmpdir(), 'muster-record-'));
mkdirSync(output, {recursive: true});
const app = await _electron.launch({
  executablePath: packaged || path.join(root, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  args: [...(packaged ? [] : [path.join(root, 'test/fixtures/queue-desktop.mjs')]), '--user-data-dir='+path.join(home,'profile'), '--preview'],
  env: {HOME: home, CFFIXED_USER_HOME: home, MUSTER_FIXTURE_HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: home},
  timeout: 16000,
});
console.log('Recording host ready');
let clip;
let capture;
let recording = false;
try {
  const page = await app.firstWindow({timeout: 12000});
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => console.warn(e.message));
  page.on('requestfailed', (request) => console.warn(request.url(), request.failure()?.errorText));
  await page.getByText('Offline preview', {exact: true}).waitFor();
  console.log('Loaded preview');
  clip = spawn(
    process.env.FFMPEG || 'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      '10',
      '-vcodec',
      'mjpeg',
      '-i',
      '-',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      path.join(output, 'Muster-sample.mp4'),
    ],
    {stdio: ['pipe', 'ignore', 'inherit']},
  );
  await once(clip, 'spawn');
  recording = true;
  capture = (async () => {
    const start = performance.now();
    let frames = 0;
    while (recording) {
      const shot = await page.screenshot({type: 'jpeg', quality: 92});
      do {
        if (!clip.stdin.write(shot)) await once(clip.stdin, 'drain');
        frames++;
      } while (frames < Math.floor((performance.now() - start) / 100));
      await delay(Math.max(0, start + frames * 100 - performance.now()));
    }
  })();
  assert.equal(new URL(page.url()).origin, 'http://muster.invalid');
  const button = (name) => page.getByRole('button', {name, exact: true}).first();
  const pause = async (file, seconds) => {
    await delay(350);
    await page.screenshot({path: path.join(output, file + '.png')});
    await delay(seconds * 1000);
  };
  await button('Hold off').waitFor();
  await pause('01-problem', 4);
  await button('Find region').click();
  await button('Add source').waitFor();
  await pause('02-evidence', 4);
  await button('Add source').click();
  await delay(900);
  await button('Add source').click();
  await page
    .locator('.finder textarea')
    .pressSequentially('Find the 64 accounts missing from the export and prepare a tested fix.', {delay: 48});
  await pause('03-sources', 3);
  await button('Start with 2 selected sources').click();
  await page.locator('.composer textarea').waitFor();
  await pause('04-draft', 3);
  await button('Send').click();
  await button('Hold off').waitFor();
  await pause('05-result', 4);
  await page.getByTitle('Changes and activity').click();
  await page.getByText('accounts.ts', {exact: true}).first().click();
  await page.locator('.diff-view').waitFor();
  await pause('06-diff', 6);
  await button('Hold off').click();
  await button('Review suggested lesson').waitFor();
  await pause('07-decision', 3);
  await button('Review suggested lesson').click();
  await button('Keep').waitFor();
  await pause('08-lesson', 4);
  await button('Keep').click();
  await delay(1000);
  await button('Review automation draft').click();
  await button('Turn on').waitFor();
  await pause('09-automation', 4);
  await button('Close inspector').click();
  await page.locator('.composer textarea').pressSequentially('Check staging again.', {delay: 60});
  await button('Send').click();
  await page.getByText(/Applying your reviewed lesson/).waitFor();
  await pause('10-next-run', 4);
} finally {
  recording = false;
  if (capture) {
    await capture;
    clip.stdin.end();
    const [code] = await once(clip, 'close');
    assert.equal(code, 0);
  }
  await app.close();

  rmSync(home, {recursive: true, force: true, maxRetries: 5});
}

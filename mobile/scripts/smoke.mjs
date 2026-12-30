import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';

const root = resolve(process.env.PREVIEW_DIR ?? '../build/ci/preview');
const reports = resolve(process.env.SCREENSHOT_DIR ?? '../build/ci/screenshots');
await mkdir(reports, { recursive: true });

const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', ttf: 'font/ttf', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, path === '/' ? 'index.html' : '.' + path);
    if (!file.startsWith(root + sep)) throw new Error('Invalid path');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});

const browser = await chromium.launch({ channel: 'chrome' });
try {
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
    const phone = name === 'phone';
    const page = await browser.newPage({ timezoneId: 'Europe/Dublin', viewport: { width, height }, hasTouch: phone, isMobile: phone, colorScheme: phone ? 'dark' : 'light' });
    await page.clock.setFixedTime(new Date('2026-09-23T10:00:00Z'));
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400 && response.url().startsWith(origin)) errors.push(response.url());
    });
    const tab = label => page.getByRole('tab', { name: label, exact: true });
    const home = phone ? 'Today' : 'This week';
    try {
      await page.goto(origin);
      await tab(home).waitFor();
      assert.equal(await tab(home).getAttribute('aria-selected'), 'true');
      if (!phone) await page.getByText('Today’s classes', { exact: true }).waitFor();
      await page.locator('[data-class-id]').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ animations: 'disabled', path: reports + '/' + name + '.png' });
      if (process.argv.includes('--capture-only')) continue;
      if (phone) await tab('Deadlines').tap();
      else {
        await tab('Deadlines').hover();
        await tab('Deadlines').click();
      }
      await page.getByText('Scheduler assignment', { exact: true }).first().waitFor();
      await tab('Account').click();
      await page.getByRole('heading', { name: 'Account', exact: true }).waitFor();
      await tab(home).click();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.context().setOffline(true);
      await page.reload();
      await tab(home).waitFor();
      assert.deepEqual(errors, []);
      console.log(name + ' passed navigation and offline launch');
    } catch (error) {
      console.error(name, errors, await page.locator('body').innerText().catch(() => ''));
      await page.screenshot({ path: reports + '/' + name + '-failure.png' }).catch(() => {});
      throw error;
    } finally {
      await page.context().close();
    }
  }
} finally {
  server.close();
  await browser.close();
}

#!/usr/bin/env node
// Browser test of the web build: sets up a vault, saves a note, reloads, unlocks,
// makes a backup and restores it, on an iPhone-sized Safari engine and an
// Android-sized Chrome engine. Screenshots go to web-smoke/.
//
//   node scripts/serve-web.mjs &   then   node scripts/web-smoke.mjs
// Needs Playwright (CI installs it; it is not a project dependency).
import { mkdirSync } from 'node:fs';
import { chromium, devices, webkit } from 'playwright';

const URL = process.env.ADUKKU_URL || 'http://localhost:4173/adukku/';
const OUT = 'web-smoke';
const PASSWORD = 'kerala sunrise 42';
mkdirSync(OUT, { recursive: true });

async function run(name, browserType, device) {
  const browser = await browserType.launch();
  const context = await browser.newContext({ ...devices[device], acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  const shot = n => page.screenshot({ path: `${OUT}/${name}-${n}.png` });
  const step = async (label, fn) => {
    try {
      await fn();
      console.log(`  ✓ ${label}`);
    } catch (e) {
      await shot(`FAILED-${label.replace(/\W+/g, '-')}`).catch(() => undefined);
      throw new Error(`${name}: ${label}: ${e.message}\n${errors.join('\n')}`);
    }
  };
  console.log(`${name} (${device})`);

  await step('opens the welcome screen', async () => {
    await page.goto(URL);
    await page.getByText('Set up my vault').waitFor({ timeout: 60_000 });
    await shot('1-welcome');
  });
  await step('creates a vault with a password', async () => {
    await page.getByText('Set up my vault').click();
    await page.getByText('Use a password instead').click();
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create vault' }).click();
    await page.getByText('You’re all set').waitFor({ timeout: 60_000 });
    await shot('2-done');
    await page.getByRole('button', { name: 'Open Adukku' }).click();
    await page.getByText('Nothing saved yet').waitFor({ timeout: 30_000 });
    await shot('3-home-empty');
  });
  if (page.viewportSize().width >= 600) {
    await step('keeps the phone layout in a wide window', async () => {
      const width = await page.evaluate(() => Math.round(document.body.getBoundingClientRect().width));
      if (width !== 480) throw new Error(`app column is ${width}px wide, expected 480`);
    });
  }
  await step('saves a note', async () => {
    await page.getByRole('button', { name: 'Add something' }).last().click();
    await page.getByText('Add to Adukku').waitFor();
    await page.waitForTimeout(900); // let the sheet finish sliding up
    await shot('4-add-sheet');
    await page.getByText('Note', { exact: true }).click();
    const note = page.getByPlaceholder(/Write anything/);
    await note.waitFor();
    await page.waitForTimeout(600);
    await note.click();
    await note.pressSequentially('Masala dosa at Vidyarthi Bhavan, Bangalore', { delay: 15 });
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText(/Vidyarthi Bhavan/).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    await shot('5-home-note');
  });
  await step('keeps the note after a reload and unlocks', async () => {
    await page.waitForTimeout(1500);
    await page.reload();
    await page.locator('input[type="password"]').waitFor({ timeout: 60_000 });
    await shot('6-locked');
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText(/Vidyarthi Bhavan/).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  });
  await step('wrong password is refused', async () => {
    // Locked again by reloading; a wrong password must not open the vault.
    await page.reload();
    await page.locator('input[type="password"]').fill('not the password');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.waitForTimeout(2500);
    if (await page.getByText(/Vidyarthi Bhavan/).filter({ visible: true }).count()) throw new Error('vault opened with a wrong password');
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText(/Vidyarthi Bhavan/).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  });
  let backupPath = '';
  await step('makes an encrypted backup', async () => {
    await page.getByText('Settings', { exact: true }).filter({ visible: true }).last().click();
    await page.getByText('On this device', { exact: true }).first().waitFor();
    await shot('7-settings');
    await page.getByText('Back up or restore').click();
    const fields = page.locator('input[type="password"]');
    await fields.nth(0).fill('backup pass 2026');
    await fields.nth(1).fill('backup pass 2026');
    const download = page.waitForEvent('download', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Create backup' }).click();
    const file = await download;
    backupPath = `${OUT}/${name}-backup.adukku`;
    await file.saveAs(backupPath);
    if (!file.suggestedFilename().endsWith('.adukku')) throw new Error(`file name ${file.suggestedFilename()}`);
  });
  await step('restores the backup (in-app alert shows)', async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose backup file' }).click();
    await (await chooser).setFiles(backupPath);
    await page.getByText(/backup\.adukku/).first().waitFor();
    const visiblePasswords = page.locator('input[type="password"]').filter({ visible: true });
    await page.waitForFunction(() => document.querySelectorAll('input[type="password"]').length >= 3);
    const restorePass = visiblePasswords.last();
    await restorePass.click();
    await restorePass.pressSequentially('backup pass 2026', { delay: 10 });
    await page.getByRole('button', { name: 'Restore' }).click();
    await page.getByText('Backup restored').waitFor({ timeout: 60_000 });
    await shot('8-restored');
    await page.getByRole('button', { name: 'OK' }).click();
  });

  const serious = errors.filter(e => !/favicon|Download the React DevTools/.test(e));
  if (serious.length) console.log(`  notes from the browser console:\n    ${serious.join('\n    ')}`);
  await browser.close();
}

await run('iphone', webkit, 'iPhone 14');
await run('android', chromium, 'Pixel 7');
await run('desktop', chromium, 'Desktop Chrome');
console.log('Web smoke test passed');

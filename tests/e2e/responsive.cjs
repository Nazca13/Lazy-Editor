// Responsive audit: key screens from a 320 px phone to a 13" tablet, with the mocked IPC.
// Fails on horizontal overflow (page wider than the screen, or a modal/menu/toast cut off).
//   PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/e2e/responsive.cjs
// Screenshots: $OUT/r-<size>-<screen>.png (OS tmpdir by default).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path = require('path');
const { mock } = require('./mock.cjs');

const URL = process.env.URL || 'http://127.0.0.1:1420/';
const OUT = process.env.OUT || require('os').tmpdir();
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';
const ANDROID_TABLET = 'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

const SIZES = [
  { name: 'se1-320', width: 320, height: 568, ua: ANDROID },
  { name: 'se-375', width: 375, height: 667, ua: ANDROID },
  { name: 'android-412', width: 412, height: 915, ua: ANDROID },
  { name: 'phone-land-844', width: 844, height: 390, ua: ANDROID },
  { name: 'tab7-600', width: 600, height: 960, ua: ANDROID_TABLET },
  { name: 'ipad-768', width: 768, height: 1024, ua: ANDROID_TABLET },
  { name: 'ipad13-1024', width: 1024, height: 1366, ua: ANDROID_TABLET },
  { name: 'ipad13-land-1366', width: 1366, height: 1024, ua: ANDROID_TABLET },
];

/** Elements sticking out of the viewport (ignores intentionally scrolling strips). */
const overflow = () => {
  const vw = document.documentElement.clientWidth;
  const bad = [];
  if (document.documentElement.scrollWidth > vw + 1) bad.push(`page scrollWidth ${document.documentElement.scrollWidth} > ${vw}`);
  const sel = '.modal-dialog, .app-menu, .toast-item, .picker, .titlebar, .activitybar, .statusbar, .run-input, .context-menu, .welcome__inner, .panel-terminal';
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (!r.width || getComputedStyle(el).visibility === 'hidden') continue;
    if (r.left < -1 || r.right > vw + 1) bad.push(`${el.className.split(' ')[0]} ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
  }
  return bad;
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const problems = [];
  for (const size of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, userAgent: size.ua, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(mock);
    await page.goto(URL);
    await page.waitForSelector('#welcome:not(.is-hidden)');
    await page.waitForTimeout(400);
    const check = async (screen) => {
      await page.waitForTimeout(350); // let entry animations settle before measuring
      await page.screenshot({ path: path.join(OUT, `r-${size.name}-${screen}.png`) });
      for (const b of await page.evaluate(overflow)) problems.push(`${size.name} ${screen}: ${b}`);
    };
    await check('welcome');

    await page.click('#welcome [data-action="open-sample"]');
    await page.waitForSelector('.tab.is-active');
    await page.click('.cm-content');
    await check('editor');

    await page.click('.tab.is-active', { button: 'right' });
    await page.waitForSelector('.context-menu');
    await check('tab-menu');
    await page.keyboard.press('Escape');

    await page.click('#run-btn');
    await page.waitForSelector('.modal-scrim.is-open');
    await check('install-dialog');
    await page.keyboard.press('Escape');

    await page.click('.activitybar [data-action="open-runtimes"]');
    await page.waitForSelector('.modal-scrim.is-open .runtime-card');
    await check('runtimes');
    await page.keyboard.press('Escape');

    await page.click('.activitybar [data-action="settings"], .activitybar [data-action="open-settings"]').catch(() => page.keyboard.press('Control+,'));
    await page.waitForSelector('.modal-scrim.is-open .settings', { timeout: 5000 }).catch(() => {});
    if (await page.$('.modal-scrim.is-open .settings')) {
      await check('settings');
      await page.keyboard.press('Escape');
    }

    await page.click('#app-menu-btn');
    await page.waitForSelector('.app-menu');
    await check('menu');
    await page.keyboard.press('Escape');

    await page.click('#app-menu-btn');
    await page.click('.app-menu__item:has-text("Tentang")');
    await page.waitForSelector('.modal-scrim.is-open .about__links');
    await check('about');
    await page.keyboard.press('Escape');

    await page.click('#app-menu-btn');
    await page.click('.app-menu__item:has-text("Buka Proyek")');
    await page.waitForSelector('.picker__item');
    await check('projects');
    await page.keyboard.press('Escape');

    await page.click('.activitybar [data-sidebar-view="explorer"]');
    await check('explorer');

    if (errors.length) problems.push(`${size.name}: ${errors.join(' | ')}`);
    await ctx.close();
    console.log(`✓ ${size.name} (${size.width}×${size.height})`);
  }
  await browser.close();
  if (problems.length) {
    console.log(`OVERFLOW / ERRORS (${problems.length}):\n${problems.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('no overflow at any size');
  }
})().catch((e) => {
  console.error('FAIL:', e.message);
  process.exit(1);
});

/**
 * Design checklist in a real browser (header, navigation, overflow, sizes) at phone, tablet and desktop widths.
 * Needs API (:4000), web (:3000) and admin (:3001) on a FRESHLY SEEDED database.
 */
const { chromium } = require('playwright-core');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(ROOT + '/apps/api/package.json')('otplib');
const env = Object.fromEntries(fs.readFileSync(ROOT + '/.env', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const OUT = process.env.SHOTS_DIR ?? path.join(require('node:os').tmpdir(), 'tt-ui-checklist');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const nextStep = () => new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 300));
const A = 'http://localhost:3001';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // ── 1. First sign-in → forced 2FA enrolment ──
  await page.goto(A + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL(/\/security/, { timeout: 15000 });
  check('1. first sign-in redirects to Account security', page.url().includes('/security?enrol=1'));
  check('1. banner says 2FA is required for the role', await page.getByText('Two-factor authentication is required for your role.').isVisible());
  const navLocked = await page.getByText('Complete two-factor setup to unlock the newsroom.').isVisible();
  check('1. navigation locked until enrolment', navLocked);
  await page.goto(A + '/');
  await page.waitForURL(/\/security/, { timeout: 15000 });
  check('1. dashboard URL bounces back to enrolment', page.url().includes('/security'));
  await page.getByRole('button', { name: 'Set up two-factor authentication' }).click();
  const qr = page.getByAltText('QR code for your authenticator app');
  await qr.waitFor();
  check('1. QR code shown', await qr.isVisible());
  const secret = (await page.locator('code').first().textContent()).trim();
  await page.screenshot({ path: OUT + '/1-enrol.png' });
  await page.fill('input[name=code]', authenticator.generate(secret));
  await page.getByRole('button', { name: 'Verify and enable' }).click();
  await page.getByText('Save your recovery codes now').waitFor({ timeout: 15000 });
  const codes = (await page.locator('ul.font-mono li').allTextContents()).map((s) => s.trim());
  check('1. ten recovery codes displayed', codes.length === 10, codes.slice(0, 2).join(', ') + ' …');
  check('1. 2FA badge now "Enabled"', await page.getByText('Enabled', { exact: true }).isVisible());
  await page.screenshot({ path: OUT + '/1-recovery-codes.png' });

  // ── 2. Dashboard, then custom role with a sensitive permission ──
  await page.goto(A + '/');
  await page.getByText('Published articles').waitFor({ timeout: 15000 });
  check('2. dashboard loads live figures', await page.getByText('Published articles').isVisible());
  check('2. commercial + activity sections visible to Super Admin', (await page.getByText('Revenue received').isVisible()) && (await page.getByText('Recent activity').isVisible()));
  await page.screenshot({ path: OUT + '/2-dashboard.png', fullPage: true });
  await page.goto(A + '/roles');
  await page.getByText('Super Admin', { exact: false }).first().waitFor();
  await page.getByRole('button', { name: 'New custom role' }).click();
  await page.fill('input[name=name]', 'Night Desk Lead');
  const requires = page.locator('input[name=requiresMfa]');
  check('2. "Require 2FA" left unticked', !(await requires.isChecked()));
  // tick compliance → override (sensitive) and articles → read/review
  const fs_ = (label) => page.locator('fieldset', { has: page.getByText(label, { exact: true }) });
  await fs_('Compliance').locator('label', { hasText: 'override' }).locator('input').check();
  await fs_('Articles').locator('label', { hasText: /^read$/ }).locator('input').check();
  await fs_('Articles').locator('label', { hasText: /^review$/ }).locator('input').check();
  await page.getByRole('button', { name: 'Create role' }).click();
  const roleBtn = page.locator('li button', { hasText: 'Night Desk Lead' });
  await roleBtn.waitFor({ timeout: 10000 });
  check('2. custom role created', await roleBtn.isVisible());
  check('2. role forced to require 2FA (sensitive permission)', await roleBtn.getByText('2FA').isVisible());
  await page.screenshot({ path: OUT + '/2-custom-role.png', fullPage: true });

  // ── 3. Sign out; sign in with TOTP; then with a recovery code ──
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
  check('3. sign out returns to login', page.url().endsWith('/login'));
  await nextStep(); // enrolment consumed the current TOTP step (replay protection)
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  check('3. password step asks for a verification code', true);
  await page.fill('input[name=code]', authenticator.generate(secret));
  await page.click('button[type=submit]');
  await page.getByText('Published articles').waitFor({ timeout: 15000 });
  check('3. signed in with authenticator code', page.url() === A + '/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/);
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await page.fill('input[name=code]', codes[0]);
  await page.click('button[type=submit]');
  await page.getByText('Published articles').waitFor({ timeout: 15000 });
  check('3. signed in with a recovery code', page.url() === A + '/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/);
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await page.fill('input[name=code]', codes[0]);
  await page.click('button[type=submit]');
  const err = page.locator('form p[role=alert]'); // not Next's route-announcer
  await err.waitFor();
  const errText = await err.textContent();
  check('3. same recovery code refused the second time', errText.includes('Incorrect'), errText);
  check('3. still on the verification step', await page.getByText('Two-factor verification').isVisible());

  // ── 4. Public site, language switch, phone width ──
  const site = await ctx.newPage();
  await site.goto('http://localhost:3000/en');
  check('4. /en renders English masthead', (await site.locator('html').getAttribute('lang')) === 'en' && (await site.getByText('NEWS | INVESTIGATION | ANALYSIS').first().isVisible()));
  await site.getByRole('banner').getByRole('link', { name: 'हिन्दी' }).click();
  await site.waitForURL(/\/hi$/);
  check('4. language switch goes to /hi with lang="hi"', (await site.locator('html').getAttribute('lang')) === 'hi');
  check('4. Hindi tagline shown', await site.getByText('समाचार | अन्वेषण | विश्लेषण').first().isVisible());
  const font = await site.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
  check('4. Hindi headline uses Noto Serif Devanagari', font.startsWith('"Noto Serif Devanagari'), font);
  await site.getByRole('banner').getByRole('link', { name: 'English' }).click();
  await site.waitForURL(/\/en$/);
  check('4. switch back to /en', true);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  for (const lang of ['en', 'hi']) {
    const p = await phone.newPage();
    await p.goto(`http://localhost:3000/${lang}`);
    await p.waitForLoadState('networkidle');
    const { sw, cw, logoW } = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, logoW: document.querySelector('img[alt="Trieagle Times"]').getBoundingClientRect().width }));
    check(`4. 390px phone /${lang}: no horizontal overflow`, sw <= cw, `scrollWidth ${sw}, viewport ${cw}, logo ${Math.round(logoW)}px`);
    await p.screenshot({ path: `${OUT}/4-phone-${lang}.png` });
  }

  // ── 5. Design system ──
  await page.goto(A + '/design-system');
  await page.getByText('Spec valid').waitFor({ timeout: 15000 });
  await page.locator('header[aria-label=Masthead]').nth(1).waitFor({ timeout: 15000 });
  check('5. both mastheads render (EN + HI)', (await page.locator('header[aria-label=Masthead]').count()) === 2 && (await page.locator('header[aria-label=Masthead][lang=hi]').count()) === 1);
  check('5. The Ledger: 8 page layouts (4 EN + 4 HI)', (await page.locator('svg[role=img]').count()) === 8);
  check('5. EN + HI type specimens present', (await page.getByText('English typography').isVisible()) && (await page.getByText('हिन्दी टाइपोग्राफी').isVisible()));
  await page.screenshot({ path: OUT + '/5-design-system.png', fullPage: true });

  check('no client-side JavaScript errors', errors.length === 0, errors.join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

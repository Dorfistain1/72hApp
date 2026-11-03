// Takes the Studio screenshots for the team manual (src/ui/manual), with
// numbered boxes around what to click, into src/ui/manual/img/. Run it against
// `npm run dev` (fresh emulators, so the seeded sample Knowledge Base) after
// the UI changes:
//
//   npm run dev                      (in one terminal)
//   npm run manual:screenshots       (in another)
//
// The app's screenshots (app-*.png) are taken by hand on a phone; see the
// manual's README section in src/ui/manual/README.md.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const studio = process.env.STUDIO_URL ?? 'http://localhost:5173';
const out = fileURLToPath(new URL('../src/ui/manual/img/', import.meta.url));
// Wide enough for the card's rail, also with another language beside it, and tall enough for its settings to fit.
const desktop = { width: 1536, height: 1000 };
const phone = { width: 390, height: 844 };

await mkdir(out, { recursive: true });
const browser = await chromium.launch();

/** A signed-in page of the given size; confirmations are accepted. */
async function signedIn(viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('dialog', (d) => d.accept());
  await page.goto(studio);
  await page.fill('input[type=email]', 'publisher@example.com');
  await page.fill('input[type=password]', 'publisher-123');
  await page.locator('form button').first().click();
  await page.locator('.topbar').waitFor();
  await page.waitForTimeout(1500);
  return page;
}

/** Numbered boxes around what to click: `[locator, number?]`. */
async function mark(page, marks) {
  for (const [locator] of marks) await locator.first().scrollIntoViewIfNeeded();
  // Measured once everything has scrolled, as scrolling to one may move another (e.g. inside the card's rail).
  await page.waitForTimeout(400);
  const boxes = [];
  for (const [locator, n] of marks) boxes.push({ box: await locator.first().boundingBox(), n });
  await page.evaluate((boxes) => {
    for (const { box, n } of boxes) {
      if (!box) continue;
      // Kept inside the window, so a box around something at its edge stays whole.
      const left = Math.max(box.x - 4, 3);
      const top = Math.max(box.y - 4, 3);
      const right = Math.min(box.x + box.width + 4, window.innerWidth - 3);
      const bottom = Math.min(box.y + box.height + 4, window.innerHeight - 3);
      const frame = document.createElement('div');
      frame.className = 'manual-mark';
      Object.assign(frame.style, {
        position: 'fixed',
        boxSizing: 'border-box',
        left: `${left}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${bottom - top}px`,
        border: '3px solid #e5007d',
        borderRadius: '6px',
        boxShadow: '0 0 0 3px rgb(255 255 255 / 0.85)',
        zIndex: 10000,
        pointerEvents: 'none',
      });
      if (n !== undefined) {
        const badge = document.createElement('span');
        badge.textContent = String(n);
        Object.assign(badge.style, {
          position: 'absolute',
          left: left < 14 ? '2px' : '-14px',
          top: top < 14 ? '2px' : '-14px',
          width: '24px',
          height: '24px',
          borderRadius: '50%',
          background: '#e5007d',
          color: '#fff',
          font: '700 14px/24px system-ui, sans-serif',
          textAlign: 'center',
          boxShadow: '0 0 0 2px #fff',
        });
        frame.append(badge);
      }
      document.body.append(frame);
    }
  }, boxes);
}

async function shot(page, name, marks = []) {
  await mark(page, marks);
  await page.screenshot({ path: `${out}${name}.png` });
  await page.evaluate(() => document.querySelectorAll('.manual-mark').forEach((m) => m.remove()));
  console.log(`  ${name}.png`);
}

/** Opens an item from the tree (through the drawer on a phone). */
async function openInTree(page, text) {
  if (await page.locator('.topbar-tree-toggle').isVisible()) await page.click('.topbar-tree-toggle');
  await page.locator('#studio-tree .tree-card', { hasText: text }).first().click();
  await page.waitForTimeout(1200);
}

async function nav(page, name) {
  await page.locator('.topbar-nav button', { hasText: name }).first().click();
  await page.waitForTimeout(1200);
}

// Signing in
{
  const page = await browser.newPage({ viewport: desktop });
  await page.goto(studio);
  await page.locator('form.access').waitFor();
  await shot(page, 'studio-signin', [
    [page.locator('input[type=email]'), 1],
    [page.locator('input[type=password]'), 2],
    [page.locator('form.access button'), 3],
  ]);
  await page.close();
}

// The Studio at a glance, a card, a new card, languages, history, deleting, the dev app, Feedback
{
  const page = await signedIn(desktop);
  await shot(page, 'studio-overview', [
    [page.locator('#studio-tree'), 1],
    [page.locator('.topbar-nav'), 2],
    [page.locator('.topbar-feedback'), 3],
    [page.locator('.account summary'), 4],
  ]);

  await page.click('.account summary');
  await page.waitForTimeout(300);
  await shot(page, 'studio-account', [[page.locator('.account-panel')]]);
  await page.keyboard.press('Escape');

  await openInTree(page, 'Power outage');
  await page.locator('.card-rail .language-tabs button', { hasText: 'English' }).first().click();
  await shot(page, 'studio-card', [
    [page.locator('.card-title'), 1],
    [page.locator('.keywords'), 2],
    [page.locator('.tip-switch'), 3],
    [page.locator('.card-images'), 4],
    // At the top of the page the formatting tools are drawn over their invisible twin above the text.
    [page.locator('.body-tools.dock-ghost'), 5],
  ]);

  await shot(page, 'studio-card-sources', [[page.locator('.card-source').first(), 1]]);
  await shot(page, 'studio-card-needs', [[page.locator('.need-texts'), 1]]);

  await page.locator('.ProseMirror').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Keep candles away from curtains.');
  await shot(page, 'studio-card-save', [[page.locator('.card-rail [data-dock-item="save"] button'), 1]]);
  await page.keyboard.press('Control+s');
  // The save is sent to the dev app a moment later; the top bar shows its code again once it is there.
  await page.waitForTimeout(2000);
  await page.locator('.topbar-nav button', { hasText: /Draft [0-9a-f]+/ }).waitFor();
  await page.locator('.history').scrollIntoViewIfNeeded();
  await shot(page, 'studio-history', [[page.locator('.history'), 1]]);

  await page.locator('.card-rail .language-tabs button', { hasText: 'English' }).first().click();
  await page.locator('.card-rail .language-reference select').selectOption('cs');
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('.editor')?.scrollTo(0, 0));
  await shot(page, 'studio-card-languages', [
    [page.locator('.card-control-languages .language-tabs'), 1],
    [page.locator('.card-control-beside .language-reference'), 2],
    [page.locator('.reference-bar button').first(), 3],
  ]);

  await page.locator('.tree-section-tools button', { hasText: 'New card' }).first().click();
  await page.locator('.tree-name-input input').fill('Bouřka');
  await shot(page, 'studio-new-card', [
    [page.locator('.tree-section-tools button', { hasText: 'New card' }), 1],
    [page.locator('.tree-name-input input'), 2],
  ]);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);

  await page.locator('.card-delete').click();
  await page.waitForTimeout(1500);
  await page.locator('#studio-tree .tree-add', { hasText: 'Deleted items' }).click();
  await page.waitForTimeout(1200);
  await shot(page, 'studio-deleted', [
    [page.locator('#studio-tree .tree-add', { hasText: 'Deleted items' }), 1],
    [page.locator('.deleted li button').first(), 2],
  ]);

  // The Studio's own texts in Czech.
  await page.locator('#studio-tree .tree-card', { hasText: 'Czech (cs)' }).nth(1).click();
  await page.waitForTimeout(1500);
  await shot(page, 'studio-translate', [
    [page.locator('.translate-row:not(.translate-columns) textarea'), 1],
    [page.locator('.translate-rail [data-dock-item="save"] button'), 2],
  ]);

  await nav(page, 'Dev app');
  await shot(page, 'studio-dev-app', [[page.locator('.topbar-nav button').first(), 1], [page.locator('.draft-code').first(), 2]]);

  await nav(page, 'Needs');
  await shot(page, 'studio-needs', [
    [page.locator('.needs .primary'), 1],
    [page.locator('.need-list .need-open').first(), 2],
  ]);
  await page.locator('.need-list .need-open').first().click();
  await page.locator('.need-names').waitFor();
  await shot(page, 'studio-need', [
    [page.locator('.need-names'), 1],
    [page.locator('.language-texts'), 2],
  ]);

  await nav(page, 'Tests');
  await page.locator('.test-runs .need-open').first().waitFor();
  await shot(page, 'studio-tests', [
    [page.locator('.tests-actions'), 1],
    [page.locator('.test-set-list').first(), 2],
    [page.locator('.test-runs'), 3],
  ]);
  await page.locator('.test-set-list .need-open').first().click();
  await page.locator('.test-case').first().waitFor();
  await shot(page, 'studio-test-set', [[page.locator('.test-case').first(), 1]]);

  await nav(page, 'Tests');
  await page.locator('.tests-actions button', { hasText: 'Personas' }).click();
  await page.locator('.persona-list').waitFor();
  await shot(page, 'studio-personas', [[page.locator('.persona-list'), 1]]);

  await nav(page, 'Tests');
  await page.locator('.test-runs .need-open').first().click();
  await page.locator('.run-table').waitFor();
  await shot(page, 'studio-test-run', [
    [page.locator('.run-table'), 1],
    [page.locator('.tests-actions'), 2],
  ]);
  await shot(page, 'studio-test-rating', [[page.locator('.run-rating').first(), 1]]);

  await page.click('.topbar-feedback');
  await page.waitForTimeout(300);
  await shot(page, 'studio-feedback', [[page.locator('.feedback-choice')]]);
  await page.locator('.feedback-choice button').nth(1).click();
  await page.locator('.feedback-choice button').nth(0).click();
  await page.fill('.feedback-text textarea', 'Po uložení karty se historie neobnoví, dokud kartu znovu neotevřu.');
  await page.click('.feedback-actions .primary');
  await page.waitForTimeout(1000);
  await page.keyboard.press('Escape');

  // Publisher only
  await nav(page, 'Releases');
  await shot(page, 'publisher-releases', [[page.locator('.releases button', { hasText: 'Cut Release' }), 1]]);
  await page.locator('.releases button', { hasText: 'Cut Release' }).click();
  await page.locator('.release-list > li').first().waitFor();
  await page.locator('.release-list > li button', { hasText: 'Export' }).first().click();
  await page.locator('.release-export button').first().waitFor();
  await shot(page, 'publisher-release-export', [
    [page.locator('.release-list > li button', { hasText: 'Export' }).first(), 1],
    [page.locator('.release-export'), 2],
  ]);
  await nav(page, 'Team');
  await shot(page, 'publisher-team', [[page.locator('.team button', { hasText: 'New invite link' }), 1]]);
  await nav(page, 'Languages');
  await shot(page, 'publisher-languages', [[page.locator('.languages select').first(), 1], [page.locator('.languages input').first(), 2]]);
  await nav(page, 'Feedback');
  await shot(page, 'publisher-feedback', [
    [page.locator('.feedback-filters'), 1],
    [page.locator('.feedback li button').first(), 2],
  ]);
  await page.close();
}

// On a phone
{
  const page = await signedIn(phone);
  await shot(page, 'studio-phone', [
    [page.locator('.topbar-tree-toggle'), 1],
    [page.locator('.topbar-nav'), 2],
  ]);
  await page.click('.topbar-tree-toggle');
  await page.waitForTimeout(400);
  await shot(page, 'studio-phone-tree', [[page.locator('.tree-drawer-head button'), 1]]);
  await page.close();
}

await browser.close();

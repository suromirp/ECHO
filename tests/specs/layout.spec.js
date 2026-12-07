const { test, expect } = require('@playwright/test');
const path = require('path');
const { openApp, runCompareFixtures } = require('../helpers');

const FIX = path.join(__dirname, '..', 'fixtures');

/** DOM order of the given selectors (index in document order), -1 when absent. */
async function domOrder(page, selectors) {
  return page.evaluate(sels => {
    const all = [...document.querySelectorAll('*')];
    return sels.map(s => {
      const el = document.querySelector(s);
      return el ? all.indexOf(el) : -1;
    });
  }, selectors);
}

function expectAscending(order) {
  order.forEach(i => expect(i).toBeGreaterThan(-1));
  for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
}

// docs/ui-conventions.md "Verdict" and "Result layout": verdict + "Where to
// look" → stats strip → Findings (Worth checking inside) → Header fields
// (collapsed) → search box → tables → raw messages.
test('Compare results: verdict, tiles, then Findings with Worth checking inside', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'date-shift.sup.edi'), path.join(FIX, 'desadv', 'date-shift.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  expectAscending(await domOrder(page, ['#verdict', '#strip', '#findingsPanel', '#hdrFields', '#searchPanel', '#lineTable', '#rawDetails']));
  expect(await page.locator('#findingsPanel #wcPanel').count()).toBe(1);
  expect(await page.locator('#hdrFields details.hdr-fields').evaluate(e => e.open)).toBe(false);
  // The search box is directly above the tables it filters.
  expectAscending(await domOrder(page, ['#searchPanel', '#backorderPanel', '#lineTable', '#ssccPanel']));
});

// Once a result is on screen the import block folds to one line, so the
// answer starts at the top; "Change files" opens it again, Reset too.
test('the import block folds to one line while a result is shown', async ({ page }) => {
  await openApp(page);
  const panel = page.locator('#importPanel');
  await expect(panel).not.toHaveClass(/collapsed/);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'date-shift.sup.edi'), path.join(FIX, 'desadv', 'date-shift.bol.edi'));
  await expect(panel).toHaveClass(/collapsed/);
  await expect(page.locator('#dropSup')).toBeHidden();
  await expect(page.locator('#zipDrop')).toBeHidden();
  await expect(page.locator('#importSumText')).toContainText('date-shift.sup.edi');
  await expect(page.locator('#importSumText')).toContainText('date-shift.bol.edi');
  // Folded, Compare and Reset are off the line; Change files brings them back.
  await expect(page.locator('#compareBtn')).toBeHidden();
  await expect(page.locator('#orderOptCompare .filebtn')).toBeVisible();
  await page.locator('#importChangeBtn').click();
  await expect(panel).not.toHaveClass(/collapsed/);
  await expect(page.locator('#compareBtn')).toBeVisible();
  await expect(page.locator('#dropSup')).toBeVisible();
  await page.locator('#compareBtn').click();
  await expect(panel).toHaveClass(/collapsed/);
  await page.locator('#importChangeBtn').click();
  await page.locator('#resetBtn').click();
  await expect(panel).not.toHaveClass(/collapsed/);
  await expect(page.locator('#zipDrop')).toBeVisible();
});

// Help follows the screen: the step you are at is marked, and the marks
// that are on screen right now are lit in the legend. A pill explains
// itself on hover with the legend's own sentence.
test('Help marks the current step and lights the marks that are on screen', async ({ page }) => {
  await openApp(page);
  const help = page.locator('#legendDetails');
  await help.locator('summary').click();
  await expect(help.locator('.help-steps li')).toHaveCount(3);
  await expect(help.locator('.help-steps li.now')).toContainText('Drop the package');
  await expect(help.locator('#legendGrid > div.here')).toHaveCount(0);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'date-shift.sup.edi'), path.join(FIX, 'desadv', 'date-shift.bol.edi'));
  await expect(help.locator('.help-steps li.now')).toContainText('Start at the verdict');
  await expect(help.locator('.help-steps li.done')).toHaveCount(1);
  await expect(help.locator('#legendGrid > div.here .pill', { hasText: /^Match$/ })).toHaveCount(1);
  await expect(help.locator('#helpHint')).toContainText('on your screen right now');
  const pill = page.locator('#lineTable .pill', { hasText: /^Match$/ }).first();
  await pill.hover();
  await expect(pill).toHaveAttribute('title', 'The compared values are the same.');
  await page.locator('#tabQuickBtn').click();
  await expect(help.locator('.help-steps li.now')).toContainText('Drop one message');
});

test('a clean comparison says there is nothing to act on', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'desadv', 'two-messages.edi'),
    path.join(FIX, 'desadv', 'transusxml-two-messages.bol.edi'),
  );
  const verdict = page.locator('#verdict');
  await expect(verdict).toHaveClass(/\bok\b/);
  await expect(verdict.locator('.vtitle')).toHaveText("Bol's output matches the supplier message");
  await expect(verdict.locator('.vplay')).toHaveText('Loud and clear.');
  await expect(verdict.locator('.vwhere')).toContainText('Where to look: Nothing to act on.');
});

// The "Where to look" link scrolls to the section it names.
test('the "Where to look" link points at the findings section it names', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'date-shift.sup.edi'), path.join(FIX, 'desadv', 'date-shift.bol.edi'));
  const link = page.locator('#verdict .vwhere a', { hasText: 'Transformation differences' });
  await expect(link).toHaveAttribute('onclick', /cfc-diff/);
  await expect(page.locator('#cfc-diff')).toHaveText('Transformation differences');
});

test('INVOIC results: verdict with "Where to look", tiles before Findings, Invoice details collapsed', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'invoic', 'zero-ean-bol-output.sup.edi'), path.join(FIX, 'invoic', 'zero-ean-bol-output.bol.ubl.xml'));
  await expect(page.locator('#invoiceResults')).toBeVisible();
  const verdict = page.locator('#invVerdict');
  await expect(verdict.locator('.vtitle')).toHaveText("Bol's invoice differs from the supplier invoice");
  await expect(verdict.locator('.vwhere')).toContainText('Transformation differences (1)');
  expectAscending(await domOrder(page, ['#invVerdict', '#invoiceResults .strip', '#invoiceResults ul.findings', '#invHdrDetails', '#invRawDetails']));
  expect(await page.locator('#invHdrDetails').evaluate(e => e.open)).toBe(false);
  await expect(page.locator('#invHdrDetails > summary')).toContainText('Invoice details');
});

// Tables never contradict findings (docs/ui-conventions.md): a line whose
// EAN bol's output replaced by zeros shows "supplier EAN → 0000000000000"
// and Difference (it used to read Match), its SSCC's pallet pill is a
// Difference, and the Quantities tile says it is per EAN.
test('a zeroed bol EAN shows in the line table and pallet overview as a Difference', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'zero-ean-shared-pallet.sup.edi'), path.join(FIX, 'desadv', 'zero-ean-shared-pallet.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  await page.locator('#lineFilterToggle').uncheck({ force: true });
  const zeroRows = page.locator('#lineTable tr', { hasText: '→ 0000000000000' });
  await expect(zeroRows).toHaveCount(2);
  for (const r of await zeroRows.all()) await expect(r.locator('.pill')).toHaveText('Difference');
  const pallets = page.locator('#ssccBody .pallet-det > summary', { hasText: '387000000000000033' });
  await expect(pallets).toHaveCount(2);
  for (const p of await pallets.all()) {
    await expect(p).toContainText('Difference');
    await expect(p).toContainText("EAN zeroed in bol's output");
    await expect(p).not.toContainText('Match');
  }
  const qty = page.locator('#strip .stat', { hasText: 'Quantities' });
  await expect(qty.locator('.l')).toHaveText('Quantities (per EAN)');
  await expect(qty).toHaveAttribute('title', /per EAN/);
});

test('an SSCC a Message check is about never shows a plain OK/Match pill (Quick check and Compare)', async ({ page }) => {
  const fx = path.join(FIX, 'desadv', 'gs1-check-digit.edi');
  await openApp(page);
  await page.locator('#tabQuickBtn').click();
  await page.locator('#quickFileInput').setInputFiles(fx);
  const qc = page.locator('#quickOverview .pallet-det > summary', { hasText: '387000000000000012' });
  await expect(qc).toContainText("check digit doesn't match");
  await expect(qc).not.toContainText('OK');

  await openApp(page);
  await runCompareFixtures(page, fx, fx);
  const cmp = page.locator('#ssccBody .pallet-det > summary', { hasText: '387000000000000012' });
  await expect(cmp.first()).toContainText("check digit doesn't match");
  await expect(cmp.first()).not.toContainText('Match');
});

test('INVOIC: a zeroed bol EAN shows in the line table as a Difference', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'invoic', 'zero-ean-bol-output.sup.edi'), path.join(FIX, 'invoic', 'zero-ean-bol-output.bol.ubl.xml'));
  await expect(page.locator('#invoiceResults')).toBeVisible();
  const row = page.locator('#invoiceResults table.inv tr', { hasText: '→ 0000000000000' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.pill')).toHaveText('Difference');
});

// One glossary (docs/ui-conventions.md "Terminology"): DESADV QTY+12 is
// "Despatched", DTM+132 is "Expected delivery", "Packing reference"
// everywhere, and "Check" no longer means three things.
test('terminology: Despatched, Expected delivery, Packing reference, and distinct words for "check"', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'gtin-padding.sup.edi'), path.join(FIX, 'desadv', 'gtin-padding.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  await page.locator('#lineFilterToggle').uncheck({ force: true });
  await expect(page.locator('#lineTable')).toContainText('Despatched:');
  await expect(page.locator('#lineTable')).not.toContainText('Confirmed:');
  // Search counts name items (one row per item), not lines.
  await page.locator('#resultSearchInput').fill('zzz-no-such-value');
  await expect(page.locator('#lineFilterNote')).toContainText('No items match');

  await openApp(page);
  await page.locator('#tabQuickBtn').click();
  await page.locator('#quickFileInput').setInputFiles(path.join(FIX, 'desadv', 'bill-of-lading-reference.sup.edi'));
  const ov = page.locator('#quickOverview');
  await expect(ov.locator('.field .l', { hasText: /^Packing reference$/ })).toHaveCount(1);
  await expect(ov).not.toContainText('Packing reference number');
  await expect(ov).not.toContainText('Arrival date');
  await expect(ov.locator('#quickLinesTable th', { hasText: 'Despatched' })).toHaveCount(1);

  const legend = page.locator('#legendDetails');
  await expect(legend).not.toContainText('Check this first');
  await expect(legend).toContainText('Look at this first');
  await expect(legend.locator('.pill', { hasText: 'Minor difference' })).toHaveCount(1);
  await expect(legend.locator('.pill.neutral', { hasText: 'Not applicable' })).toHaveCount(1);
  await expect(legend.locator('.pill.neutral', { hasText: 'One side only' })).toHaveCount(1);
});

// "Not applicable" means absent on both sides (legend); a total sent on one
// side only is "One side only", and neither is shown in a warning colour.
test('INVOIC: a one-sided total is "One side only" in a neutral colour', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'invoic', 'rounding-gaps.sup.edi'), path.join(FIX, 'invoic', 'rounding-gaps.bol.ubl.xml'));
  const pill = page.locator('#invoiceResults table.inv tr', { hasText: 'Taxable amount' }).locator('.pill');
  await expect(pill).toHaveText('One side only');
  await expect(pill).toHaveClass(/neutral/);
});

function contrast(a, b) {
  const L = c => {
    const [r, g, bl] = c.match(/\d+/g).slice(0, 3).map(Number).map(v => v / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [L(a), L(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// Contrast: faint text and the "More info" toggle reach 4.5:1 on panels;
// the Compare button stands out from its panel.
test('faint text and "More info" reach 4.5:1 contrast; the Compare button stands out', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'desadv', 'date-shift.sup.edi'), path.join(FIX, 'desadv', 'date-shift.bol.edi'));
  const colors = await page.evaluate(() => {
    const cs = e => getComputedStyle(e);
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-faint)';
    document.body.appendChild(probe);
    const panel = cs(document.querySelector('.panel')).backgroundColor;
    const panel3 = (() => { const d = document.createElement('div'); d.style.background = 'var(--panel-3)'; document.body.appendChild(d); return cs(d).backgroundColor; })();
    const more = cs(document.querySelector('details.f-more > summary')).color;
    const btn = document.getElementById('compareBtn');
    return { faint: cs(probe).color, panel, panel3, more, btnBg: cs(btn).backgroundColor, btnFg: cs(btn).color };
  });
  expect(contrast(colors.faint, colors.panel)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.faint, colors.panel3)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.more, colors.panel3)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.btnFg, colors.btnBg)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.btnBg, colors.panel)).toBeGreaterThanOrEqual(3);
});

// Mobile isn't a priority, but the page must not scroll sideways at 390px
// (the version tag in the header used to cause it).
test('no horizontal page scroll at 390px wide', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await openApp(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.close();
});

// A narrow window is the usual way to keep ECHO next to the portal. The
// package list's header (search, Check all, Download all, Remove all) did
// not wrap and pushed the whole page wider; the tab names broke over three
// lines.
test('a narrow window: the package list and the tabs stay inside the page', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await openApp(page);
  const dir = path.join(FIX, 'zip');
  await page.locator('#zipInput').setInputFiles([path.join(dir, 'Message_ID_100000001.zip'), path.join(dir, 'utf16-pair.zip')]);
  await expect(page.locator('#compareStatus')).toContainText('Comparison ready');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const tabHeights = await page.evaluate(() => [...document.querySelectorAll('.tab')].map(t => t.getBoundingClientRect().height));
  tabHeights.forEach(h => expect(h).toBeLessThan(48)); // one line each
  await page.locator('#tabSideBtn').click();
  await expect(page.locator('#tabSideBtn')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tabCompareBtn')).toHaveAttribute('aria-selected', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.close();
});

// With a Quick check result on screen the import block steps back (slim
// drop zone, short text box) so the answer starts higher; it still works.
// Far down a long result, a round button brings the top back.
test('Quick check: the import block steps back for the result; back-to-top appears when scrolled', async ({ page }) => {
  await openApp(page);
  await page.locator('#tabQuickBtn').click();
  const before = (await page.locator('#quickImport').boundingBox()).height;
  await page.locator('#quickFileInput').setInputFiles(path.join(FIX, 'ordrsp', 'backorder-rules.edi'));
  await expect(page.locator('#quickOverview')).toBeVisible();
  await expect(page.locator('#quickImport')).toHaveClass(/has-result/);
  await expect(page.locator('#quickDrop')).toBeVisible();
  await expect(page.locator('#quickDrop .t')).toHaveText('Drop another message here');
  expect((await page.locator('#quickImport').boundingBox()).height).toBeLessThan(before);

  await expect(page.locator('#toTop')).not.toHaveClass(/on/);
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect(page.locator('#toTop')).toHaveClass(/on/);
  await page.locator('#toTop').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50);

  await page.locator('#quickClearBtn').click();
  await expect(page.locator('#quickImport')).not.toHaveClass(/has-result/);
  await expect(page.locator('#quickDrop .t')).toHaveText('Drop a message here');
});

// A label around a switch is a sentence, not a field caption: no capitals.
test('switch labels are in normal case', async ({ page }) => {
  await openApp(page);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('label.switch')).textTransform)).toBe('none');
});

// ECHO reports, it does not rule: every outcome says so, in both modes.
test('every outcome carries the line that ECHO does not decide', async ({ page }) => {
  const path = require('path');
  const { runCompareFixtures, runQuickFixture } = require('../helpers');
  const O = f => path.join(__dirname, '..', 'fixtures', 'ordrsp', f);
  await openApp(page);
  await runCompareFixtures(page, O('tab-dialect.sup.txt'), O('tab-dialect.bol.edi'));
  await expect(page.locator('#results .verdict .vnote').first()).toHaveText('ECHO shows what it sees. Whether a message is right is for you to decide.');
  await runQuickFixture(page, O('tab-dialect.bol.edi'));
  await expect(page.locator('#quickOverview .quick-summary .vnote')).toBeVisible();
});

// Switching tabs swipes the new view in from the side the tab is on.
test('switching tabs swipes in the direction of the tab', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { showTab('compare'); showTab('side'); });
  expect(await page.evaluate(() => document.getElementById('viewSide').className)).toContain('swipe-r');
  await page.evaluate(() => showTab('quick'));
  expect(await page.evaluate(() => document.getElementById('viewQuick').className)).toContain('swipe-l');
  // The class goes when the swipe is over, so nothing stays shifted.
  await expect(page.locator('#viewQuick')).not.toHaveClass(/swipe-/);
});

// The marker behind the active tab is one pseudo-element that slides to
// the tab that was picked; it must sit exactly on that tab, also after a
// narrower window, and nothing moves under reduced motion.
test('the tab marker sits on the active tab and follows it', async ({ page }) => {
  await openApp(page);
  const box = () => page.evaluate(() => {
    const bar = document.querySelector('.tabs'), a = bar.querySelector('.tab.active');
    return { on: bar.classList.contains('ind'), x: bar.style.getPropertyValue('--ind-x'), w: bar.style.getPropertyValue('--ind-w'), left: a.offsetLeft + 'px', width: a.offsetWidth + 'px', id: a.id };
  });
  let b = await box();
  expect(b.on).toBe(true);
  expect([b.x, b.w]).toEqual([b.left, b.width]);
  await page.locator('#tabQuickBtn').click();
  await expect.poll(async () => (await box()).x === (await box()).left && (await box()).id === 'tabQuickBtn').toBe(true);
  await page.setViewportSize({ width: 520, height: 800 });
  await expect.poll(async () => { const v = await box(); return v.x === v.left && v.w === v.width; }).toBe(true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dur = await page.evaluate(() => getComputedStyle(document.querySelector('.tabs'), '::before').transitionDuration);
  expect(dur).toBe('0s');
});

// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');
const { openApp, runQuickFixture, runCompareFixtures } = require('../helpers');

const FIX = path.join(__dirname, '..', 'fixtures');
const CHG = path.join(FIX, 'orders', 'order-change.edi');

// bol's order change (ORDCHG, spec V5.0), used by very few suppliers. It is
// read as an order with the new quantities (QTY+21). Synthetic fixture:
// one line unchanged, one cancelled, one whose quantities don't add up.
test('an order change is readable in Quick check, with its own arithmetic check', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, CHG);
  const ov = page.locator('#quickOverview');
  await expect(ov.locator('.ov-type')).toHaveText('ORDCHG');
  await expect(ov).toContainText('Order change');
  await expect(ov).toContainText('2 of 3 lines changed');
  await expect(ov).toContainText('Backorder allowed');
  await expect(ov).toContainText('Original quantity is not the new plus the cancelled quantity');
  await expect(ov).toContainText('8712345670030 · 5 = 3 + 1?');
  await expect(ov).not.toContainText('8712345670023 · 10');
});

test('an order change as the order: the new quantities count', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'ordrsp', 'against-order.edi'));
  await page.locator('#orderInputQuick').setInputFiles(CHG);
  const ov = page.locator('#quickOverview');
  await expect(page.locator('#orderNameQuick')).toContainText('Order change 8123458');
  await expect(ov).toContainText('More than ordered');
  await expect(ov).toContainText('8712345670023 · 15 confirmed, 0 ordered');
});

test('an order change in Compare gets the same arithmetic check', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, CHG, CHG);
  const txt = await page.locator('#results').innerText();
  expect(txt).toContain('Original quantity is not the new plus the cancelled quantity');
});

const { test, expect } = require('@playwright/test');
const path = require('path');
const { openApp } = require('../helpers');

const dir = path.join(__dirname, '..', 'fixtures', 'zip');

// Side by side is a way of looking, not a check: the messages in columns,
// from packages (either side), pasted or opened as files.
test('side by side: the pair from Compare, more packages, either side, and a value marked in all', async ({ page }) => {
  await openApp(page);
  await page.locator('#tabSideBtn').click();
  await expect(page.locator('#viewSide')).toHaveClass(/active/);
  await expect(page.locator('#sxCols .sx-empty')).toBeVisible();
  await expect(page.locator('#sxPkgWrap')).toBeHidden();

  await page.locator('#tabCompareBtn').click();
  await page.locator('#zipInput').setInputFiles([path.join(dir, 'Message_ID_100000001.zip'), path.join(dir, 'utf16-pair.zip')]);
  await expect(page.locator('#compareStatus')).toContainText('Comparison ready');

  // Coming from an open comparison: its two messages, supplier left, bol right.
  await page.locator('#tabSideBtn').click();
  const cols = page.locator('#sxCols .sx-col');
  await expect(cols).toHaveCount(2);
  await expect(cols.nth(0)).toHaveClass(/sup/);
  await expect(cols.nth(1)).toHaveClass(/bol/);
  await expect(cols.nth(0).locator('.sx-body .rl').first()).toBeVisible();
  await expect(page.locator('#sxChips .sx-chip')).toHaveCount(2);
  await expect(page.locator('#sxChips .sx-chip.on')).toHaveCount(1);
  // A package shown as its own pair is not what the "every package" switch is for.
  await expect(page.locator('#sxAllWrap')).toBeHidden();

  // A second package joins as one column; each column flips on its own.
  await page.locator('#sxChips .sx-chip').nth(1).click();
  await expect(cols).toHaveCount(3);
  await expect(cols.nth(2)).toHaveClass(/sup/);
  await cols.nth(2).locator('.sx-seg-btn[data-side="bol"]').click();
  await expect(cols.nth(2)).toHaveClass(/bol/);

  // Selecting or typing a value marks it in every message that has it.
  const firstLine = await cols.nth(0).locator('.sx-body .rl').nth(1).locator('> span').last().textContent();
  const token = (firstLine.match(/[A-Za-z0-9]{4,}/) || [''])[0];
  expect(token).not.toBe('');
  await page.locator('#sxFind').fill(token);
  await expect(cols.nth(0).locator('.rl.sx-hit').first()).toBeVisible();
  await expect(cols.nth(0).locator('.sx-count')).toContainText('with it');

  // Removing columns; four is the most.
  await cols.nth(1).locator('.sx-x').click();
  await expect(cols).toHaveCount(2);
  await expect(page.locator('#sxAllWrap')).toBeVisible();
  await page.locator('#sxAllBol').click();
  await expect(page.locator('#sxCols .sx-col.bol')).toHaveCount(2);
  await page.locator('#sxAllSup').click();
  await expect(page.locator('#sxCols .sx-col.sup')).toHaveCount(2);

  await page.locator('#sxPasteBtn').click();
  await page.locator('#sxPasteTxt').fill("UNH+1+ORDRSP:D:96A:UN:EAN005'BGM+231+ORSP0001+29'UNT+3+1'");
  await page.locator('#sxPasteAdd').click();
  await expect(cols).toHaveCount(3);
  await expect(cols.nth(2)).toHaveClass(/plain/);
  await expect(cols.nth(2).locator('.sx-kind')).toHaveText('ORDRSP');
  await expect(cols.nth(2).locator('.sx-seg-btn')).toHaveCount(0);
  await page.locator('#sxFileInput').setInputFiles([path.join(dir, 'lonely-message.edi'), path.join(dir, 'lonely-message.edi')]);
  await expect(cols).toHaveCount(4);
  await expect(page.locator('#sxStatus')).toContainText('most that fits');

  await page.locator('#sxClearBtn').click();
  await expect(cols).toHaveCount(0);
  await page.locator('#sxPairBtn').click();
  await expect(cols).toHaveCount(2);

  // Compare itself is untouched by all of this.
  await page.locator('#tabCompareBtn').click();
  await expect(page.locator('#viewCompare')).toHaveClass(/active/);
  await expect(page.locator('#results')).toBeVisible();
});

test('Side by side uses the whole width, and a wide screen takes more columns', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1000 });
  await openApp(page);
  await page.locator('#tabSideBtn').click();
  const w = await page.locator('.app').evaluate(e => e.getBoundingClientRect().width);
  expect(w).toBeGreaterThan(2400);
  const f = path.join(__dirname, '..', 'fixtures', 'zip', 'lonely-message.edi');
  await page.locator('#sxFileInput').setInputFiles([f, f, f, f, f, f, f]);
  await expect(page.locator('#sxCols .sx-col')).toHaveCount(6);
  await expect(page.locator('#sxStatus')).toContainText('6 messages is the most');
  // Back on Compare the page has its normal width again.
  await page.locator('#tabCompareBtn').click();
  expect(await page.locator('.app').evaluate(e => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1440);
});

// A mouse drag in small steps, to a spot just inside the target's left edge.
async function drag(page, src, dst) {
  await src.scrollIntoViewIfNeeded();
  const a = await src.boundingBox(), b = await dst.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 4, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
}

test('columns and tabs can be dragged into another order; the tab order is kept', async ({ page }) => {
  await openApp(page);
  await page.locator('#tabSideBtn').click();
  await page.locator('#sxPasteBtn').click();
  await page.locator('#sxPasteTxt').fill("UNH+1+ORDRSP:D:96A:UN:EAN005'BGM+231+ORSP0001+29'UNT+3+1'");
  await page.locator('#sxPasteAdd').click();
  await page.locator('#sxPasteBtn').click();
  await page.locator('#sxPasteTxt').fill("UNH+1+DESADV:D:96A:UN:EAN005'BGM+351+DES0002+9'UNT+3+1'");
  await page.locator('#sxPasteAdd').click();
  const kinds = page.locator('#sxCols .sx-kind');
  await expect(kinds).toHaveText(['ORDRSP', 'DESADV']);
  await drag(page, page.locator('#sxCols .sx-col').nth(1).locator('.sx-head .sx-kind'), page.locator('#sxCols .sx-col').nth(0).locator('.sx-head'));
  await expect(kinds).toHaveText(['DESADV', 'ORDRSP']);

  // Side by side dragged before Compare: kept after a reload.
  await drag(page, page.locator('#tabSideBtn'), page.locator('#tabCompareBtn'));
  // The drag doesn't count as a click on the tab.
  await expect(page.locator('#tabSideBtn')).toHaveClass(/active/);
  const ids = () => page.locator('.tabs > .tab').evaluateAll(els => els.map(e => e.id));
  expect(await ids()).toEqual(['tabSideBtn', 'tabCompareBtn', 'tabQuickBtn']);
  await page.reload();
  expect(await ids()).toEqual(['tabSideBtn', 'tabCompareBtn', 'tabQuickBtn']);
  await page.evaluate(() => localStorage.removeItem('echo.tabOrder'));
});

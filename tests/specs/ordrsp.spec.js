const { test, expect } = require('@playwright/test');
const path = require('path');
const { openApp, runCompareFixtures, runQuickFixture, openErr, pickErr } = require('../helpers');

const FIX = path.join(__dirname, '..', 'fixtures', 'ordrsp');

async function findingsByCategory(page) {
  const items = await page.locator('#findings li').evaluateAll(
    els => els.map(el => ({ isCat: el.classList.contains('findings-cat'), text: el.textContent })),
  );
  const buckets = { message: [], diff: [], info: [] };
  let current = null;
  const titleToKey = { 'Message checks': 'message', 'Transformation differences': 'diff', 'Good to know': 'info' };
  items.forEach(it => {
    if (it.isCat) { current = titleToKey[it.text.trim()] || null; return; }
    if (current) buckets[current].push(it.text);
  });
  return buckets;
}

// docs/testing.md: "ORDRSP: action-6-without-backorder findings grouped into
// one block, not repeated per line."
test('action-6-without-backorder findings are grouped, not repeated per line', async ({ page }) => {
  await openApp(page);
  const fixture = path.join(FIX, 'action6-no-backorder.edi');
  await runCompareFixtures(page, fixture, fixture);

  await expect(page.locator('#results')).toBeVisible();

  const findings = page.locator('#findings li');
  const texts = await findings.allInnerTexts();
  const groupedLines = texts.filter(t => t.includes('delivery-date-only amendment'));

  // One grouped block — never one per affected line (3 lines). Same file on
  // both sides, so it's reported once as passed on unchanged (it used to be
  // one block per side).
  expect(groupedLines).toHaveLength(1);
  expect(groupedLines[0]).toContain('Sent by the supplier, not changed by Transus —');
  groupedLines.forEach(t => expect(t).toContain('(3 lines)'));

  // The grouped block lists every affected line as its own clickable tag.
  const tagCount = await page.locator('#findings .wc-affected li').count();
  expect(tagCount).toBe(3);
});

// docs/testing.md: "ORDRSP: an item split across two lines with different
// actions can carry a net price (PRI+AAA) on one line and not the other —
// aggregating purely by EAN would hide exactly this, since one bucket's
// price would mask the other's gap."
test('a net price missing on only one of two split-action lines for the same item is flagged, not lost by EAN-level aggregation', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'split-item-price-gap.sup.edi'),
    path.join(FIX, 'split-item-price-gap.bol.edi'),
  );
  await expect(page.locator('#results')).toBeVisible();

  const buckets = await findingsByCategory(page);

  // The core bug: missing on bol, present on supplier — a Transformation
  // difference (reaches "Copy for Transus"), grouped into one block.
  const missing = buckets.diff.filter(t => /Net price is missing/i.test(t));
  expect(missing).toHaveLength(1);
  expect(missing[0]).toContain('missing on the bol side for 1 line');
  expect(missing[0]).toContain('present on the supplier side');
  expect(missing[0]).toContain('1111111111111');

  // A plain price mismatch (present both sides, different value) is a
  // separate finding, phrased as "differs" — not merged into the
  // "missing" wording above.
  const differs = buckets.diff.filter(t => /net price differs/i.test(t));
  expect(differs).toHaveLength(1);
  expect(differs[0]).toContain('3333333333333');
  expect(differs[0]).toContain('5.00');
  expect(differs[0]).toContain('6.00');

  // Nothing at all about the unrelated, non-split cancelled item
  // (2222222222222 matches on both sides).
  expect([...buckets.diff, ...buckets.message].some(t => t.includes('2222222222222'))).toBe(false);

  // Never (also) shows up as a Message check — it's a mapping question, not
  // a property of one message on its own.
  expect(buckets.message.some(t => /Net price is missing/i.test(t))).toBe(false);

  // Separate, standalone single-message observation (parity rule): bol's
  // own message shows the same item split across two actions with a price
  // on only one of them — supplier's own message doesn't have this issue.
  const splitNotice = buckets.message.filter(t => /appears on 2 lines/i.test(t));
  expect(splitNotice).toHaveLength(1);
  expect(splitNotice[0]).toContain('Bol —');
  expect(splitNotice.some(t => t.includes('Supplier —'))).toBe(false);
});

// Same message, read standalone — the split-item price gap is visible
// without a second message to compare against (CLAUDE.md's parity rule).
test('the split-item price gap is also flagged standalone in Quick check', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'split-item-price-gap.bol.edi'));
  await expect(page.locator('#quickOverview')).toContainText('appears on 2 lines');
});

// docs/formats-and-quirks.md: a DTM qualifier (67, 69) repeated within one
// LIN group with different dates can cause a downstream EDI processor to
// silently drop other line fields (the price, in the confirmed real case)
// instead of raising a clear error.
test('a DTM qualifier repeated with different dates within one line is flagged as a Message check, not sent to Transus', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'dtm-duplicate-qualifier.sup.edi'),
    path.join(FIX, 'dtm-duplicate-qualifier.bol.edi'),
  );
  await expect(page.locator('#results')).toBeVisible();

  const buckets = await findingsByCategory(page);

  const dtm67 = buckets.message.filter(t => /DTM\+67 appears more than once/i.test(t));
  const dtm69 = buckets.message.filter(t => /DTM\+69 appears more than once/i.test(t));
  expect(dtm67).toHaveLength(1);
  expect(dtm69).toHaveLength(1);
  expect(dtm67[0]).toContain('Supplier —');
  expect(dtm67[0]).toContain('20260908');
  expect(dtm67[0]).toContain('20260916');
  expect(dtm69[0]).toContain('Supplier —');

  // Bol's own output only ever carries a single DTM+67 for this line — the
  // duplication is a supplier-side message-generation defect, not
  // something bol's transformation introduced.
  expect(dtm67.some(t => t.includes('Bol —'))).toBe(false);
  expect(dtm69.some(t => t.includes('Bol —'))).toBe(false);

  // Never a Transformation difference: it's a property of the supplier's
  // own message, meant to be reported back to the supplier, not copied to
  // Transus.
  expect(buckets.diff.some(t => /DTM\+/i.test(t))).toBe(false);

  // The confirmed real-world consequence also surfaces independently, via
  // the existing price comparison: bol's output dropped the price on
  // exactly this line.
  const priceMissing = buckets.diff.filter(t => /Net price is missing/i.test(t));
  expect(priceMissing).toHaveLength(1);

  // No finding at all about the unrelated, unaffected control line.
  expect([...buckets.diff, ...buckets.message].some(t => t.includes('2222222222222'))).toBe(false);
});

// Same message, read standalone (CLAUDE.md's parity rule).
test('the DTM duplicate-qualifier finding is also flagged standalone in Quick check', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'dtm-duplicate-qualifier.sup.edi'));
  await expect(page.locator('#quickOverview')).toContainText('DTM+67 appears more than once');
  await expect(page.locator('#quickOverview')).toContainText('DTM+69 appears more than once');
});

// docs/formats-and-quirks.md: this TRANSUSXML ORDRSP dialect's <Article>
// element carries CancelledQuantity and RejectedQuantity as two distinct
// fields, not interchangeable dialect variants of the same concept — a
// real message had RejectedQuantity present as a literal "0" (masking the
// real CancelledQuantity value under a plain `||` fallback) and no branch
// deriving action 6 from a cancelled quantity alone, plus ArticleNetPrice
// wasn't read into netPrice at all. All three together made a message
// bol/Transus mapped correctly look like it had multiple mapping problems.
test('a cancelled quantity, its action-6 derivation, and its net price are all read correctly for this TRANSUSXML ORDRSP dialect', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'transusxml-cancelled-quantity.sup.xml'),
    path.join(FIX, 'transusxml-cancelled-quantity.bol.edi'),
  );
  await expect(page.locator('#results')).toBeVisible();

  const qtyStat = page.locator('.stat', { hasText: 'Quantities' }).first();
  await expect(qtyStat).toContainText('Match');
  const actionStat = page.locator('.stat', { hasText: 'Actions' }).first();
  await expect(actionStat).toContainText('Match');

  const buckets = await findingsByCategory(page);
  const allText = [...buckets.message, ...buckets.diff, ...buckets.info].join(' | ');
  expect(allText).not.toMatch(/nothing is backordered/i);
  expect(allText).not.toMatch(/net price is missing/i);
  expect(allText).not.toMatch(/action codes differ/i);
});

// docs/formats-and-quirks.md: a message where NONE of its accepted lines
// carry a net price is a confirmed real cause of a "Unit price is
// unknown" delivery failure — but quantities and actions matching
// perfectly on both sides meant ECHO read this as a clean "Loud and
// clear" match before this check existed, with nothing about the missing
// price surfaced anywhere.
test('a message with no net price on any accepted line is flagged, not read as a clean match', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'no-price-anywhere.sup.edi'),
    path.join(FIX, 'no-price-anywhere.bol.edi'),
  );
  await expect(page.locator('#results')).toBeVisible();

  const buckets = await findingsByCategory(page);
  // bol's output has the same gap: one finding, as passed on unchanged.
  const supFinding = buckets.message.filter(t => /none of the 3 accepted lines/i.test(t) && t.includes('Sent by the supplier, not changed by Transus —'));
  const bolFinding = buckets.message.filter(t => /none of the 3 accepted lines/i.test(t) && t.includes('Bol —'));
  expect(supFinding).toHaveLength(1);
  expect(bolFinding).toHaveLength(0);
  expect(supFinding[0]).toContain('Unit price is unknown');

  // Never a mapping question — it's a property of the message itself, not
  // something to send to Transus.
  expect(buckets.diff.some(t => /net price/i.test(t))).toBe(false);
});

// Same message, read standalone in Quick check (CLAUDE.md's parity rule).
test('the no-price-anywhere finding is also flagged standalone in Quick check', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'no-price-anywhere.sup.edi'));
  await expect(page.locator('#quickOverview')).toContainText('none of the 3 accepted lines');
});

// docs/ui-conventions.md: large lists collapse past a threshold, with a way
// to still see everything — Amendment details previously rendered every
// backorder/amendment line unconditionally and grew as long as the full
// Lines table on a message with many of them. Also covers the search box
// (moved down to sit just above the tables it filters, not at the very
// top of the results) now also filtering Amendment details, overriding
// its collapsed state for a match — same "search wins" rule as the pallet
// overview and line table already follow.
test('Amendment details collapses past 5 lines behind a "Show all" button, and the search box also filters it, overriding the collapse', async ({ page }) => {
  const fixture = path.join(FIX, 'amendment-details-collapse.edi');
  await openApp(page);
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toContainText('Amendment details (8)');

  // Search sits after the Actions grid, above Amendment details/Lines —
  // not at the very top of the Quick check output.
  const overviewHtml = await page.locator('#quickOverview').innerHTML();
  const actionsIdx = overviewHtml.indexOf('amx-grid');
  const searchIdx = overviewHtml.indexOf('id="quickSearchPanel"');
  const amendIdx = overviewHtml.indexOf('Amendment details');
  expect(actionsIdx).toBeGreaterThan(-1);
  expect(searchIdx).toBeGreaterThan(actionsIdx);
  expect(amendIdx).toBeGreaterThan(searchIdx);

  const rows = page.locator('#quickAmendTable tr[data-search]');
  const visibleRows = page.locator('#quickAmendTable tr[data-search]:not(.hidden)');
  await expect(rows).toHaveCount(8);
  await expect(visibleRows).toHaveCount(5);

  const btn = page.locator('#quickAmendTableBtn');
  await expect(btn).toHaveText('Show all 8 amendment lines');
  await btn.click();
  await expect(visibleRows).toHaveCount(8);
  await expect(btn).toHaveText('Show fewer');
  await btn.click();
  await expect(visibleRows).toHaveCount(5);

  // A search match past the collapsed 5 is still found.
  await page.locator('#quickSearchInput').fill('ART008');
  await expect(visibleRows).toHaveCount(1);
  await expect(page.locator('#quickAmendTableNote')).toContainText('Showing 1 of 8 amendment lines matching "ART008"');

  await page.locator('#quickSearchInput').fill('');
  await expect(visibleRows).toHaveCount(5);
});

// Same fixture, Compare mode — the search box moved from the very top of
// #results to just above the panels it filters (Amendment details, Line
// comparison, pallet overview), and Amendment details there gets the same
// collapse-plus-search treatment as Quick check.
test('Amendment details collapses and is searchable in Compare too, with the search box positioned above it', async ({ page }) => {
  const fixture = path.join(FIX, 'amendment-details-collapse.edi');
  await openApp(page);
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();

  const resultsHtml = await page.locator('#results').innerHTML();
  const toggleIdx = resultsHtml.indexOf('id="togglePanel"');
  const searchIdx = resultsHtml.indexOf('id="searchPanel"');
  const backorderIdx = resultsHtml.indexOf('id="backorderPanel"');
  expect(toggleIdx).toBeGreaterThan(-1);
  expect(searchIdx).toBeGreaterThan(toggleIdx);
  expect(backorderIdx).toBeGreaterThan(searchIdx);

  const rows = page.locator('#compareAmendTable tr[data-search]');
  const visibleRows = page.locator('#compareAmendTable tr[data-search]:not(.hidden)');
  await expect(rows).toHaveCount(8);
  await expect(visibleRows).toHaveCount(5);

  await page.locator('#resultSearchInput').fill('ART008');
  await expect(visibleRows).toHaveCount(1);

  await page.locator('#resultSearchInput').fill('');
  await expect(visibleRows).toHaveCount(5);
});

// docs/formats-and-quirks.md: one broken line (e.g. the duplicate-DTM case
// above, closing its own line early before the price is set) can shift
// every line after it in bol's output — each one ends up with the price
// that belonged to the line before it, all the way to the end of the
// message, with the very last line losing its own price entirely.
// Confirmed against a real 11-line cascade traced back to exactly one
// earlier broken line. Detected as one grouped finding (a run of ≥3
// consecutive shifted lines) instead of N independent "price differs"
// findings, the same grouping shape as groupUniformArithmeticGap for
// INVOIC.
test('a run of consecutive lines each showing the previous line\'s price is flagged as one shift, not N independent price differences', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'cascading-price-shift.sup.edi'),
    path.join(FIX, 'cascading-price-shift.bol.edi'),
  );
  await expect(page.locator('#results')).toBeVisible();

  const buckets = await findingsByCategory(page);

  // The origin line (its own price genuinely missing on bol) is still its
  // own separate, existing finding — the cascade is about what happens
  // to every line AFTER it, not the origin itself.
  const missing = buckets.diff.filter(t => /Net price is missing/i.test(t));
  expect(missing).toHaveLength(1);
  expect(missing[0]).toContain('2222222222222');

  const cascade = buckets.diff.filter(t => /Prices shifted one line down/i.test(t));
  expect(cascade).toHaveLength(1);
  expect(cascade[0]).toContain('3 consecutive lines');
  expect(cascade[0]).toContain('3333333333333');
  expect(cascade[0]).toContain('4444444444444');
  expect(cascade[0]).toContain('5555555555555');
  // The last line in the run loses its own price outright — called out
  // by name and value, since that's the most consequential part.
  expect(cascade[0]).toContain('5555555555555) loses its own price');
  expect(cascade[0]).toContain('40.00');

  // The fixture's origin line (2222222222222) also has a duplicate DTM+67
  // — a confirmed real trigger for this exact shift (per a real Transus
  // support ticket) — so the cascade finding should name that connection
  // explicitly instead of leaving the reader to notice it themselves.
  expect(cascade[0]).toContain('This starts right after');
  expect(cascade[0]).toContain('right after 2222222222222');
  expect(cascade[0]).toContain('duplicate DTM qualifier');

  // None of the three shifted lines also appear as an ordinary
  // "net price differs" finding — they're covered once, by the cascade
  // finding, not twice.
  const individual = buckets.diff.filter(t => /net price differs/i.test(t));
  expect(individual).toHaveLength(0);

  // Reaches "Copy for Transus" — this is exactly the kind of thing worth
  // reporting to Transus as a mapping question, not a supplier-message
  // quirk.
  expect(buckets.message.some(t => /Prices shifted one line down/i.test(t))).toBe(false);
});

// Same quoted-CSV family as the DESADV dialect in desadv.spec.js, but the
// ORDRSP variant — confirmed against a real Supplier Hotel order confirmation.
// Before this was recognized, ECHO routed every "ENV"-prefixed file to the
// DESADV parser regardless of actual type: the type badge showed "DESADV",
// every action code read as "(none)", and the EAN column showed the
// literal string "EAN" instead of the GTIN. Routed correctly now by the
// HDR record's own document-type field (231 vs 351, mirroring EDIFACT's
// own BGM codes for ORDRSP vs DESADV).
test('a flat quoted-CSV ORDRSP dialect is read, not routed to the DESADV parser', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(
    page,
    path.join(FIX, 'csv-dialect.sup.ORD'),
    path.join(FIX, 'csv-dialect.bol.edi'),
  );
  await expect(page.locator('#results')).toBeVisible();

  const resultsText = await page.locator('#results').innerText();
  expect(resultsText).toContain('TYPE\nORDRSP');
  expect(resultsText).toContain('Quoted CSV');
  expect(resultsText).toContain('3/3'); // supplier / bol lines — all read
  expect(resultsText).not.toContain('(none)');
  expect(resultsText).toContain('4000000000011'); // the real GTIN, not the literal "EAN" qualifier string

  // The real example this is based on showed every supplier line sent as
  // action 6 (date-only amendment), remapped to action 5 in bol's own
  // output — an expected action-code difference, explained in one place:
  // the Good-to-know note (no longer also a Message check, Amendment
  // details rows and a badge suffix).
  const buckets = await findingsByCategory(page);
  expect(buckets.info.some(t => /date-only amendment carried as action 5/.test(t))).toBe(true);
  expect(buckets.message.some(t => /delivery-date-only amendment/.test(t))).toBe(false);
  await expect(page.locator('#backorderPanel')).toBeHidden();
  await expect(page.locator('#actionSummaryBadge')).toHaveText('Actions match (see Good to know)');
});

// Same fixture, Quick check on the supplier file alone — detectMsgType must
// also route this dialect to ORDRSP, not DESADV, or Quick check shows the
// wrong business overview entirely (or none at all).
test('the CSV ORDRSP dialect is also recognized in Quick check', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'csv-dialect.sup.ORD'));
  await expect(page.locator('#quickOverview')).toBeVisible();

  const overviewText = await page.locator('#quickOverview').innerText();
  expect(overviewText).toContain('ORDRSP');
  expect(overviewText).toContain('9000002'); // order number read from the CSV
});

// A third flat dialect: tab-separated records (ORSHDR / ORSPOS / ORSSUM).
// With no segment terminators the EDIFACT parser found nothing in it, so
// every item read as missing from the supplier. It has no action code ECHO
// can read: that must not become "no action code" or "action codes differ".
test('a tab-separated ORDRSP dialect is read and compared, without action noise', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'tab-dialect.sup.txt'), path.join(FIX, 'tab-dialect.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();

  const resultsText = await page.locator('#results').innerText();
  expect(resultsText).toContain('TYPE\nORDRSP');
  expect(resultsText).toContain('Tab-separated');
  expect(resultsText).toContain('2/2');
  expect(resultsText).toContain('9700001');
  expect(resultsText).toContain('8700000000025');
  expect(resultsText).not.toContain('missing');
  expect(resultsText).not.toContain('No action code');
  expect(resultsText).not.toContain('action codes differ');
  await expect(page.locator('#verdict')).toHaveClass(/ok/);
  await expect(page.locator('#strip')).not.toContainText('Actions');

  const buckets = await findingsByCategory(page);
  expect(buckets.info.some(t => /Actions are not compared/.test(t))).toBe(true);
  expect(buckets.diff.some(t => /All compared values match: the same items, quantities, order numbers/.test(t))).toBe(true);
});

test('the tab-separated ORDRSP dialect is also read in Quick check', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'tab-dialect.sup.txt'));
  await expect(page.locator('#quickOverview')).toBeVisible();
  const overviewText = await page.locator('#quickOverview').innerText();
  expect(overviewText).toContain('ORDRSP');
  expect(overviewText).toContain('9700001');
  expect(overviewText).toContain('ART-B2');
  expect(overviewText).not.toContain('No action code');
  await expect(page.locator('#quickLegend')).toContainText('Tab-separated');
  await expect(page.locator('#quickOutput .edi-row')).toHaveCount(5);
});

// Message values (article codes, quantities, actions, order numbers) were
// inserted into the Compare findings as raw HTML. A value like "ART<b>1"
// must show as text, not become markup.
test('message values in Compare findings are escaped, not rendered as HTML', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'html-in-values.sup.edi'), path.join(FIX, 'html-in-values.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  expect(await page.locator('#findings b, #findings i').count()).toBe(0);
  const text = await page.locator('#findings').innerText();
  expect(text).toContain('Item ART<b>1: confirmed quantity (QTY+12) differs');
  expect(text).toContain('action codes differ');
  expect(text).toContain('supplier [PO<i>1] vs bol [PO<i>2]');
});

// Each ORDRSP action rule used to inherit the worst level of its line, so
// "no DTM+67" showed as an error only because the same line also had a
// backorder on action 5. Each rule now has its own level; the action-6
// date-only amendment (a recognised pattern) is info. Message checks only,
// so the verdict stays calm.
test('each ORDRSP action rule keeps its own level, in Compare and Quick check', async ({ page }) => {
  await openApp(page);
  const fixture = path.join(FIX, 'rule-levels.edi');
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();
  const levelOf = async (root, re) => page.locator(`${root} li`, { hasText: re }).first().getAttribute('class');
  expect(await levelOf('#findings', /Sent by the supplier, not changed by Transus — Action 5 without a delivery date \(DTM\+67\)/)).toBe('f-warn');
  expect(await levelOf('#findings', /Sent by the supplier, not changed by Transus — Action 5 with a backorder quantity/)).toBe('f-err');
  expect(await levelOf('#findings', /Sent by the supplier, not changed by Transus — Action 6 used as a delivery-date-only amendment/)).toBe('f-info');
  // Short headline visible, the explanation behind "More info".
  const dateRule = page.locator('#findings li', { hasText: /Sent by the supplier, not changed by Transus — Action 5 without a delivery date/ }).first();
  await expect(dateRule.locator('details.f-more')).toContainText('normally states');
  const verdict = page.locator('#verdict');
  await expect(verdict.locator('.vplay')).toHaveText('Almost in sync.');
  await expect(verdict.locator('.vtitle')).toContainText('The mapping looks right');
  await expect(verdict.locator('.vwhere')).toContainText('Message checks');
  await expect(verdict).not.toContainText('lost in translation');

  await openApp(page);
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toBeVisible();
  expect(await levelOf('#quickOverview', /Action 5 without a delivery date/)).toBe('f-warn');
  expect(await levelOf('#quickOverview', /Action 5 with a backorder quantity/)).toBe('f-err');
  expect(await levelOf('#quickOverview', /delivery-date-only amendment/)).toBe('f-info');
});

// "Worth checking" only looked at QTY+12, so a cancelled line (action 2,
// QTY+182 only) showed as "Quantity missing on 1 of 5 lines".
test('a cancelled ORDRSP line with only QTY+182 is not reported as "Quantity missing"', async ({ page }) => {
  await openApp(page);
  const fixture = path.join(FIX, 'cancelled-line-quantity.edi');
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toBeVisible();
  await expect(page.locator('#quickOverview')).not.toContainText('Quantity missing');

  await openApp(page);
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();
  expect(await page.locator('#wcBody').innerHTML()).not.toContain('Quantity missing');
});

// Real Supplier Hotel ORDRSP: 66 lines of supplier action 6 used as a date-only
// amendment, carried as action 5 by bol's output with the same QTY+12 and
// DTM+67. ECHO reported 66 "action codes differ" errors while its own
// message check called the pattern recognised. Now one Good-to-know note;
// a line whose DTM+67 changed too is still an action difference.
test('a date-only action 6 carried as action 5 in bol\'s output is one Good-to-know note, not an action difference', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'action6-remapped-to-5.sup.edi'), path.join(FIX, 'action6-remapped-to-5.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const actionDiffs = buckets.diff.filter(t => /action codes differ/.test(t));
  expect(actionDiffs).toHaveLength(1);
  expect(actionDiffs[0]).toContain('8712345000042');
  const note = buckets.info.filter(t => /Action 6 date-only amendment carried as action 5/.test(t));
  expect(note).toHaveLength(1);
  expect(note[0]).toContain('on 3 items');
  expect(note[0]).not.toContain('8712345000042');
});

// Copy for Transus' "…and N more" counted left-out findings, so a capped
// "7 more item(s) also show …" summary counted as one. It counts items now.
test('Copy for Transus counts left-out items, not findings, in its "and N more" line', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'transus-more-count.sup.edi'), path.join(FIX, 'transus-more-count.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const text = await page.evaluate(() => lastTransusTextEn);
  // Shown: 5 quantity differences + the "7 more" quantity summary. Left
  // out: 5 action differences + a "7 more" action summary = 12 items.
  expect(text).toContain('7 more item(s) also show a quantity difference');
  expect(text).toContain('…and 12 more difference(s)');
});

// ORDRSP's confirmed delivery date (DTM+67) was never compared: a changed
// date still gave "Loud and clear". Compared per (item, action) like the
// net price; Quick check's Lines table shows date and price per line.
test('a changed ORDRSP delivery date (DTM+67) is a Transformation difference; Quick check shows date and price', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'delivery-date-differs.sup.edi'), path.join(FIX, 'delivery-date-differs.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const d = buckets.diff.filter(t => /Delivery date \(DTM\+67\) differs/.test(t));
  expect(d).toHaveLength(1);
  expect(d[0]).toContain('on 1 line');
  expect(d[0]).toContain('8712345000028');
  expect(d[0]).toContain('22-01-2026 → 29-01-2026');
  expect(d[0]).not.toContain('8712345000011');
  await expect(page.locator('#verdict')).not.toContainText('Loud and clear');

  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'delivery-date-differs.bol.edi'));
  const table = page.locator('#quickLinesTable');
  await expect(table).toContainText('Delivery date');
  await expect(table).toContainText('Net price');
  await expect(table).toContainText('29-01-2026');
  await expect(table).toContainText('6.50');
});

// Only the supplier message has no order number (RFF+ON) anywhere, bol's
// output has one. The only signal used to be per-item "supplier [—] vs bol
// [PO]" Transformation differences, which went to Copy for Transus as if
// the transformation had lost something. It's the supplier's own Message
// check now (the same one Quick check runs), naming bol's order number;
// no order-number difference, and the line rows are not Differences.
test('an order number only in bol\'s output is the supplier\'s Message check, not a difference for Transus', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'order-only-on-bol.sup.edi'), path.join(FIX, 'order-only-on-bol.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const msg = buckets.message.filter(t => /No order number \(RFF\+ON\)/.test(t));
  expect(msg).toHaveLength(1);
  expect(msg[0]).toContain('Supplier —');
  expect(msg[0]).toContain('PO8301');
  expect(buckets.diff.some(t => /order number/i.test(t))).toBe(false);
  expect(buckets.diff.some(t => /All compared values match/.test(t))).toBe(true);
  const transus = await page.evaluate(() => lastTransusTextEn);
  expect(transus).not.toContain('PO8301');
  expect(transus).not.toMatch(/order number/i);
  // The line table still shows "— → PO8301", but not as a Difference.
  await expect(page.locator('#lineTable')).toContainText('PO8301');
  await expect(page.locator('#lineTable tr.row-diff')).toHaveCount(0);

  // Quick check on the supplier file: the same check.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'order-only-on-bol.sup.edi'));
  await expect(page.locator('#quickOverview')).toContainText('No order number (RFF+ON) in the header or on any line');
});

// The reverse: the supplier states an order number, bol's output has none.
// A real transformation question, so it stays a difference — one grouped
// finding, not one per item. bol's own "No order number" Message check
// would say the same thing twice, so it stays out.
test('an order number missing from bol\'s output is one grouped difference, without a second Message check', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'order-lost-in-bol.sup.edi'), path.join(FIX, 'order-lost-in-bol.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const diff = buckets.diff.filter(t => /No order number in bol's output/.test(t));
  expect(diff).toHaveLength(1);
  expect(diff[0]).toContain('3 items');
  expect(diff[0]).toContain('PO8302');
  expect(buckets.diff.some(t => /order numbers differ/.test(t))).toBe(false);
  const msg = buckets.message.filter(t => /No order number \(RFF\+ON\)/.test(t));
  expect(msg).toHaveLength(0);
  const transus = await page.evaluate(() => lastTransusTextEn);
  expect(transus).toContain("No order number in bol's output");
  await expect(page.locator('#lineTable tr.row-diff')).toHaveCount(3);
});

// bol's ORDRSP guidelines pair the header's message function with the line
// actions: BGM+29 (accepted without amendment) with action 5 only, BGM+27
// (not accepted) with action 2 only. A cancelled line under BGM+29 is a
// grouped Message check (never for Transus); a date-only action 6 under
// BGM+29 stays the existing info rule (Transus converts it to 5), with the
// header named in More info, not a second finding.
test('BGM+29 with a cancelled line is one grouped Message check; a date-only action 6 under it stays info', async ({ page }) => {
  const fixture = path.join(FIX, 'bgm-accepted-with-cancelled-line.edi');
  await openApp(page);
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const hdr = buckets.message.filter(t => /Header says 'accepted' but some lines are cancelled/.test(t));
  expect(hdr).toHaveLength(1);
  expect(hdr[0]).toContain('Sent by the supplier, not changed by Transus —');
  expect(hdr[0]).toContain('(1 line)');
  expect(hdr[0]).toContain('8712345610029');
  expect(hdr[0]).not.toContain('8712345610012');
  const levelOf = async (root, re) => page.locator(`${root} li`, { hasText: re }).first().getAttribute('class');
  expect(await levelOf('#findings', /Header says 'accepted'/)).toBe('f-warn');
  const dateOnly = buckets.message.filter(t => /delivery-date-only amendment/.test(t));
  expect(dateOnly).toHaveLength(1);
  expect(dateOnly[0]).toContain('8712345610036');
  expect(dateOnly[0]).toContain('Transus converts these lines to action 5');
  expect(await levelOf('#findings', /delivery-date-only amendment/)).toBe('f-info');
  // One finding per line fact: the date-only line isn't also a header finding.
  expect(hdr[0]).not.toContain('8712345610036');
  expect(buckets.diff.some(t => /Header says/.test(t))).toBe(false);
  const transus = await page.evaluate(() => lastTransusTextEn);
  expect(transus).not.toContain('Header says');

  await openApp(page);
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toContainText("Header says 'accepted' but some lines are cancelled");
  expect(await levelOf('#quickOverview', /Header says 'accepted'/)).toBe('f-warn');
  expect(await levelOf('#quickOverview', /delivery-date-only amendment/)).toBe('f-info');
});

test('BGM+27 (not accepted) with an accepted line is flagged in Compare and Quick check', async ({ page }) => {
  const fixture = path.join(FIX, 'bgm-not-accepted-with-accepted-line.edi');
  await openApp(page);
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const hdr = buckets.message.filter(t => /Header says 'not accepted' but some lines are accepted/.test(t));
  expect(hdr).toHaveLength(1);
  expect(hdr[0]).toContain('8712345610050');
  expect(hdr[0]).not.toContain('8712345610043');

  await openApp(page);
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toContainText("Header says 'not accepted' but some lines are accepted");
});

// A date-only action 6 under BGM+29 that bol's output carries as 5 is still
// only the Good-to-know note in Compare; its More info names the header.
test('the date-only remap note names the supplier\'s BGM+29 header', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'action6-remapped-to-5.sup.edi'), path.join(FIX, 'action6-remapped-to-5.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const note = buckets.info.filter(t => /Action 6 date-only amendment carried as action 5/.test(t));
  expect(note).toHaveLength(1);
  expect(note[0]).toContain('BGM+29');
  expect(buckets.message.some(t => /Header says/.test(t))).toBe(false);
});

// QTY+83 on action 6 without DTM+506 → warn; with DTM+506 → nothing.
// QTY+83 above 0 on a cancelled line (action 2) → warn; QTY+83:0 → nothing.
test('backorder quantity without a backorder date, and a backorder on a cancelled line, are Message checks', async ({ page }) => {
  const fixture = path.join(FIX, 'backorder-rules.edi');
  await openApp(page);
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const noDate = buckets.message.filter(t => /Backorder quantity \(QTY\+83\) without a backorder date \(DTM\+506\)/.test(t));
  expect(noDate).toHaveLength(1);
  expect(noDate[0]).toContain('8712345610067');
  expect(noDate[0]).not.toContain('8712345610074');
  const cancelled = buckets.message.filter(t => /Action 2 with a backorder quantity \(QTY\+83\)/.test(t));
  expect(cancelled).toHaveLength(1);
  expect(cancelled[0]).toContain('8712345610081');
  expect(cancelled[0]).not.toContain('8712345610098');
  expect(buckets.diff.some(t => /QTY\+83|DTM\+506/.test(t))).toBe(false);

  await openApp(page);
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toContainText('without a backorder date (DTM+506)');
  await expect(page.locator('#quickOverview')).toContainText('Action 2 with a backorder quantity (QTY+83)');
});

// Some accepted lines without PRI+AAA while the rest carry one; and an
// accepted line without DTM+67 when the header has no delivery date either.
test('a net price missing on only some accepted lines, and a missing delivery date, are Message checks in both modes', async ({ page }) => {
  const fixture = path.join(FIX, 'partial-price-and-date.edi');
  await openApp(page);
  await runCompareFixtures(page, fixture, fixture);
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const price = buckets.message.filter(t => /Net price \(PRI\+AAA\) missing on some accepted lines/.test(t));
  expect(price).toHaveLength(1);
  expect(price[0]).toContain('(1 of 4)');
  expect(price[0]).toContain('8712345610029');
  // The cancelled line (action 2) isn't an accepted line.
  expect(price[0]).not.toContain('8712345610050');
  // Not also the all-lines finding.
  expect(buckets.message.some(t => /none of the .* accepted lines carry a net price/.test(t))).toBe(false);
  const date = buckets.message.filter(t => /Action 5 without a delivery date \(DTM\+67\)/.test(t));
  expect(date).toHaveLength(1);
  expect(date[0]).toContain('8712345610043');
  expect(date[0]).not.toContain('8712345610012');

  await openApp(page);
  await runQuickFixture(page, fixture);
  await expect(page.locator('#quickOverview')).toContainText('Net price (PRI+AAA) missing on some accepted lines');
  await expect(page.locator('#quickOverview')).toContainText('Action 5 without a delivery date (DTM+67)');
});

// The no-price-anywhere case keeps its own finding and never also gets the
// partial one; a bol line whose price the supplier did send stays only the
// "Net price is missing on the bol side" Transformation difference.
test('the partial-price check does not double up with the all-lines or cross-side price findings', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'no-price-anywhere.sup.edi'), path.join(FIX, 'no-price-anywhere.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  let buckets = await findingsByCategory(page);
  expect(buckets.message.some(t => /missing on some accepted lines/.test(t))).toBe(false);

  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'cascading-price-shift.sup.edi'), path.join(FIX, 'cascading-price-shift.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  buckets = await findingsByCategory(page);
  expect(buckets.diff.filter(t => /Net price is missing on the bol side/.test(t))).toHaveLength(1);
  expect(buckets.message.some(t => /missing on some accepted lines/.test(t))).toBe(false);

  // Quick check on bol's output alone has no supplier side to compare with,
  // so there it is the Message check.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'cascading-price-shift.bol.edi'));
  await expect(page.locator('#quickOverview')).toContainText('Net price (PRI+AAA) missing on some accepted lines');
});

// Negative cases: a normal BGM+29 / action 5 message with prices and dates,
// lines dated only by a header DTM+2, and an XML dialect whose
// <HeaderStatus> isn't a confirmed BGM code and whose lines carry no dates
// at all get none of the new findings.
test('a normal ORDRSP, a header-only delivery date and an XML dialect without these fields stay quiet', async ({ page }) => {
  const NEW = /Header says|without a delivery date|without a backorder date|with a backorder quantity|missing on some accepted lines/;
  const cases = [['normal-accepted.edi', 3], ['header-delivery-date.edi', 2], ['xml-headerstatus-not-bgm.xml', 3]];
  for (const [f, lines] of cases) {
    await openApp(page);
    await runCompareFixtures(page, path.join(FIX, f), path.join(FIX, f));
    await expect(page.locator('#results')).toBeVisible();
    const buckets = await findingsByCategory(page);
    expect([...buckets.message, ...buckets.diff, ...buckets.info].some(t => NEW.test(t)), f).toBe(false);
    expect(buckets.message, f).toHaveLength(0);

    await openApp(page);
    await runQuickFixture(page, path.join(FIX, f));
    await expect(page.locator('#quickOverview')).toBeVisible();
    await expect(page.locator('#quickOverview')).toContainText('Nothing unusual found');
    await expect(page.locator('#quickOverview')).toContainText(`${lines} lines`);
  }
});

// The quoted-CSV dialect carries a BGM function (HDR field 3) and line
// delivery dates, so its date-only action 6 under 29 gets the BGM+29 More
// info, and its HDR dates keep the delivery-date rule quiet.
test('the CSV ORDRSP dialect gets the BGM+29 explanation and no new noise', async ({ page }) => {
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'csv-dialect.sup.ORD'));
  await expect(page.locator('#quickOverview')).toBeVisible();
  const li = page.locator('#quickOverview li', { hasText: /delivery-date-only amendment/ }).first();
  await expect(li.locator('details.f-more')).toContainText('BGM+29');
  await expect(page.locator('#quickOverview')).not.toContainText('Header says');
  await expect(page.locator('#quickOverview')).not.toContainText('without a delivery date');
});

// Real ORDRSP: RFF+ON carried the bol order number plus the supplier's own
// references ("<order> <ref> <ref>") on every line; Transus passed it on
// unchanged and bol rejected it with "Cannot parse purchase order number …
// is not numeric". Compare used to show a clean match.
test('an order number with extra text next to the digits is a Message check in both modes', async ({ page }) => {
  const f = path.join(FIX, 'order-number-extra-text.edi');
  await openApp(page);
  await runCompareFixtures(page, f, f);
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  const hits = buckets.message.filter(t => t.includes('Order number contains more than digits'));
  expect(hits).toHaveLength(1);
  expect(hits[0]).toContain('Sent by the supplier, not changed by Transus');
  expect(hits[0]).toContain('8123456 REF27 ABCDEF');
  expect(hits[0]).toContain('3 lines');
  expect(buckets.diff.some(t => t.includes('Order number contains'))).toBe(false);

  // The pasted delivery error links to it.
  await openErr(page, 'compare');
  await page.locator('#errPickTxt-compare').fill("Delivery error: Could not parse file: Cannot parse purchase order number for line 8712345610104: '8123456 REF27 ABCDEF' is not numeric");
  await expect(page.locator('#errPick-compare')).toHaveAttribute('data-err', 'po-not-numeric');
  await expect(page.locator('#errPickCard-compare .err-related a')).toHaveCount(1);

  await openApp(page);
  await runQuickFixture(page, f);
  await expect(page.locator('#quickOverview')).toContainText('Order number contains more than digits');

  // Plain numeric order numbers and short placeholders stay quiet.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('Order number contains more than digits');
});

// Real TRANSUSXML ORDRSP with upper-case containers (<ORDERRESPONSES>,
// <ARTICLE>): ECHO read zero lines without any error, and Compare showed
// every item as "missing from the supplier message". The same message put
// the line total in <ArticleNetPrice> (quantity × <PurchasePrice>).
test('upper-case TRANSUSXML ORDRSP is read, and a net price that is the line total is flagged', async ({ page }) => {
  const sup = path.join(FIX, 'upper-transusxml-line-total.sup.xml');
  await openApp(page);
  await runCompareFixtures(page, sup, path.join(FIX, 'upper-transusxml-line-total.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  expect(buckets.diff.some(t => /missing from the supplier/.test(t))).toBe(false);
  const hit = buckets.message.filter(t => t.includes('Net price looks like the line total'));
  expect(hit).toHaveLength(1);
  expect(hit[0]).toContain('2 of 2 lines');

  await openApp(page);
  await runQuickFixture(page, sup);
  await expect(page.locator('#quickOverview')).toContainText('Net price looks like the line total');

  // A normal ORDRSP stays quiet.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('Net price looks like the line total');
});

// A readable XML file whose structure ECHO doesn't know: no comparison
// (which would call every item missing), but a clear note instead.
test('a file ECHO reads no lines from stops Compare with a clear note', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'unknown-xml-format.sup.xml'), path.join(FIX, 'upper-transusxml-line-total.bol.edi'));
  await expect(page.locator('#compareBanner')).toContainText("ECHO couldn't read any lines from the supplier file");
  await expect(page.locator('#results')).toBeHidden();
});

// Real test ORDRSP: empty control references in UNB/UNH/UNT/UNZ, bol's GLN
// in NAD+SU, and a confirmed delivery date before the message date.
test('empty envelope references, a supplier GLN equal to the buyer and a past confirmed date are Message checks', async ({ page }) => {
  const f = path.join(FIX, 'envelope-su-past-date.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('Reference number empty in the envelope');
  await expect(ov).toContainText('UNB, UNH, UNT, UNZ');
  await expect(ov).toContainText("Supplier GLN is the buyer's GLN");
  await expect(ov).toContainText('Confirmed delivery date is before the message date');
  await expect(ov).toContainText('(1 line)');

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes('Reference number empty in the envelope'))).toHaveLength(1);
  expect(buckets.message.filter(t => t.includes("Supplier GLN is the buyer's GLN"))).toHaveLength(1);
  expect(buckets.message.filter(t => t.includes('Confirmed delivery date is before'))).toHaveLength(1);
  expect(buckets.diff.some(t => /envelope|Supplier GLN is|Confirmed delivery date is before/.test(t))).toBe(false);

  // A normal ORDRSP stays quiet.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('Reference number empty');
  await expect(page.locator('#quickOverview')).not.toContainText("Supplier GLN is the buyer's GLN");
  await expect(page.locator('#quickOverview')).not.toContainText('Confirmed delivery date is before');
});

// Action 3 (EDIFACT "changed") isn't in bol's guidelines, but Transus
// carries it as action 6 with the same quantities and DTM+67 (real ORDRSP,
// 78 lines). That's structural: one Good-to-know note, no per-line action
// difference. A line whose quantity also changed still counts.
test('action 3 carried as action 6 is Good to know, not an action difference', async ({ page }) => {
  await openApp(page);
  await runCompareFixtures(page, path.join(FIX, 'action3-remapped-to-6.sup.edi'), path.join(FIX, 'action3-remapped-to-6.bol.edi'));
  await expect(page.locator('#results')).toBeVisible();
  const buckets = await findingsByCategory(page);
  expect(buckets.info.some(t => /Action 3 \(changed\) carried as action 6 in bol's output on 2 items/.test(t))).toBe(true);
  const diffs = buckets.diff.join('\n');
  expect(diffs).not.toContain('8712345000059: action codes differ');
  expect(diffs).toContain('8712345000073: action codes differ');
  expect(buckets.message.some(t => /isn't one bol\/Transus maps/.test(t))).toBe(false);

  // Quick check on the supplier file: an info note, not a warning.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'action3-remapped-to-6.sup.edi'));
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('Action code 3 (changed)');
  await expect(ov).not.toContainText("isn't one bol/Transus maps");
});

// A GLN field holding text (a placeholder like UNKNOWN): a Message check in
// both modes, once when both sides carry it.
test('a GLN that is not a number is a Message check in both modes', async ({ page }) => {
  const f = path.join(FIX, 'gln-not-numeric.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  await expect(page.locator('#quickOverview')).toContainText('GLN is not a number');
  await expect(page.locator('#quickOverview')).toContainText('Delivery address UNKNOWN');

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes('GLN is not a number'))).toHaveLength(1);
  expect(buckets.diff.some(t => t.includes('GLN is not a number'))).toBe(false);

  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('GLN is not a number');
});

// Real ORDRSP: no action code on any LIN, and every EAN repeated on a
// second line with quantity 0.
test('lines without an action code and an item repeated with quantity 0 are Message checks in both modes', async ({ page }) => {
  const f = path.join(FIX, 'repeated-item-zero-no-action.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('No action code on the line');
  await expect(ov).not.toContainText("(none) isn't one");
  await expect(ov).toContainText('Same item on more than one line, once with quantity 0');
  await expect(ov).toContainText('(2 items)');

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes('Same item on more than one line'))).toHaveLength(1);
  expect(buckets.diff.some(t => t.includes('Same item on more than one line'))).toBe(false);

  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('Same item on more than one line');
  await expect(page.locator('#quickOverview')).not.toContainText('No action code');
});

// A confirmed delivery date more than a year after the message date, and
// placeholder-looking references.
test('a confirmed date over a year ahead and a test-looking order number are Message checks in both modes', async ({ page }) => {
  const f = path.join(FIX, 'far-date-test-value.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('Confirmed delivery date is more than 365 days after the message date');
  await expect(ov).toContainText('(1 line)');
  await expect(ov).toContainText('Looks like a placeholder or test value');
  await expect(ov).toContainText('Order 012345');

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes('more than 365 days after'))).toHaveLength(1);
  expect(buckets.message.filter(t => t.includes('Looks like a placeholder or test value'))).toHaveLength(1);
  expect(buckets.diff.some(t => /365 days|placeholder/.test(t))).toBe(false);

  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('placeholder');
  await expect(page.locator('#quickOverview')).not.toContainText('365 days');
});

// A message marked as a test (UNB test indicator) that repeats every item
// on a second line with action 2 and all quantities 0: the summary says it
// is a test, the placeholder order number is a note, and the 0 lines are
// one finding (the repeated item), not also "action 2 with cancelled 0".
test('a test message reads calmer: test tag, placeholder as a note, one finding for the repeated 0 lines', async ({ page }) => {
  const f = path.join(FIX, 'test-message-repeated-zero.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  const summary = ov.locator('.quick-summary');
  await expect(summary.locator('.test-tag')).toHaveText('Test message');
  await expect(summary).toContainText('Some of it may simply come from testing.');
  await expect(ov).toContainText('Same item on more than one line, once with quantity 0');
  await expect(ov).not.toContainText('Action 2 with cancelled quantity 0');
  await expect(ov.locator('li.f-info', { hasText: 'Looks like a placeholder or test value' })).toHaveCount(1);
  await expect(ov.locator('li.f-warn', { hasText: 'Looks like a placeholder or test value' })).toHaveCount(0);

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes('Same item on more than one line'))).toHaveLength(1);
  expect(buckets.message.some(t => t.includes('Action 2 with cancelled quantity 0'))).toBe(false);

  // Not a test message: the placeholder stays a "!" and there is no tag.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'far-date-test-value.edi'));
  await expect(page.locator('#quickOverview li.f-warn', { hasText: 'Looks like a placeholder or test value' })).toHaveCount(1);
  await expect(page.locator('#quickOverview .test-tag')).toHaveCount(0);
});

test('ORDRSP: no header order number and one line without RFF+ON is one Message check, in both modes', async ({ page }) => {
  const f = path.join(FIX, 'order-some-lines.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('No order number on some lines');
  await expect(ov).toContainText('(1 of 3)');
  await expect(ov.locator('li', { hasText: 'No order number on some lines' }).locator('.clickable-val')).toHaveText(['8712345610128']);
  await openApp(page);
  await runCompareFixtures(page, f, f);
  const b = await findingsByCategory(page);
  expect(b.message.filter(t => t.includes('No order number on some lines'))).toHaveLength(1);
  // A header order number covers every line: nothing to say.
  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('No order number on some lines');
});

test('Worth checking: the same observation on both sides (passed on unchanged) is shown once', async ({ page }) => {
  const f = path.join(FIX, 'cancelled-line-quantity.edi');
  await openApp(page);
  await runCompareFixtures(page, f, f);
  const wc = page.locator('#wcBody');
  const titles = await wc.locator('.wc-title').allTextContents();
  expect(titles.filter(t => t.includes('from the rest'))).toHaveLength(1);
  expect(titles[0]).toContain('Sent by the supplier, not changed by Transus');
});

// A GLN whose GS1 check digit doesn't match, one digit away from the UNB
// sender (which does match): a Message check in both modes that names the
// likely intended GLN, and no separate "sent from a different GLN" note.
test('a GLN with a check digit that does not match is a Message check in both modes', async ({ page }) => {
  const f = path.join(FIX, 'gln-check-digit.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText("GLN check digit doesn't match");
  await expect(ov).toContainText('Supplier 8709000001237');
  await expect(ov).toContainText('one digit different from 8700000001237');
  await expect(ov).not.toContainText('Sent from a different GLN');

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes("GLN check digit doesn't match"))).toHaveLength(1);
  expect(buckets.diff.some(t => t.includes('GLN check digit'))).toBe(false);

  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('GLN check digit');
});

// ANSI X12 855 (Purchase Order Acknowledgment), read as an ORDRSP. One
// interchange with two 855s for two orders; bol's ORDRSP is for the second.
test('an X12 855 is read as an ORDRSP and paired with bol output on the order', async ({ page }) => {
  const sup = path.join(FIX, 'x12-855.sup.x12');
  await openApp(page);
  await runCompareFixtures(page, sup, path.join(FIX, 'x12-855.bol.edi'));
  await expect(page.locator('#compareStatus')).toContainText('Comparison ready');
  const buckets = await findingsByCategory(page);
  expect(buckets.diff.join(' ')).not.toMatch(/differ|missing/i);
  await expect(page.locator('#results')).toContainText('X12');
  await expect(page.locator('#results')).toContainText('8712345620059');
  await expect(page.locator('.hdr-fields .src', { hasText: 'BAK' }).first()).toBeAttached();

  await openApp(page);
  await runQuickFixture(page, sup);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('2 separate messages');
  await expect(ov).toContainText('PO47101');
  await expect(ov).toContainText('X12');
  await expect(page.locator('#quickOutput')).toContainText('BAK*00*AC*PO47101');
});

// A partial cancellation sent with a minus sign (QTY+182:-3). Transus
// rejects it as "Quantity is negative"; ECHO names it in both modes and
// links it from that error.
test('a negative quantity is a Message check in both modes and explains the Transus error', async ({ page }) => {
  const f = path.join(FIX, 'negative-cancelled-qty.edi');
  await openApp(page);
  await runQuickFixture(page, f);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('Negative quantity on a line');
  await expect(ov).toContainText('QTY+182');
  await expect(ov).toContainText('(1 line)');

  await openApp(page);
  await runCompareFixtures(page, f, f);
  const buckets = await findingsByCategory(page);
  expect(buckets.message.filter(t => t.includes('Negative quantity on a line'))).toHaveLength(1);
  expect(buckets.diff.some(t => t.includes('Negative quantity'))).toBe(false);

  await openApp(page);
  await runQuickFixture(page, path.join(FIX, 'normal-accepted.edi'));
  await expect(page.locator('#quickOverview')).not.toContainText('Negative quantity');
});

// Synthetic: BGM without a number, LIN 2 used twice, one line in KGM.
// Message checks about the message itself, so in both modes.
test('repeated LIN number, BGM without a number and a quantity in KGM', async ({ page }) => {
  const F = path.join(__dirname, '..', 'fixtures', 'ordrsp', 'lin-bgm-unit.edi');
  await openApp(page);
  await runQuickFixture(page, F);
  const ov = page.locator('#quickOverview');
  await expect(ov).toContainText('Same line number on more than one line');
  await expect(ov).toContainText('Line 2 · 2×');
  await expect(ov).toContainText('No document number');
  await expect(ov).toContainText('Quantity in KGM (kilogram)');
  await expect(ov).toContainText('QTY+12:100:KGM');
  await expect(ov).not.toContainText('PCE');

  await openApp(page);
  await runCompareFixtures(page, F, F);
  const txt = await page.locator('#results').innerText();
  expect(txt).toContain('Same line number on more than one line');
  expect(txt).toContain('No document number');
  expect(txt).toContain('Quantity in KGM (kilogram)');
});

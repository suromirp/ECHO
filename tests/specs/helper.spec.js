const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { openApp } = require('../helpers');

// The Transus helper (echo-transus.user.js) is a Tampermonkey script, so
// it cannot run here as it does in a browser. These tests load the same
// file into a made-up portal page and into ECHO, with a small stand-in
// for Tampermonkey's storage that passes values between the two tabs.
// The portal pages below are invented: only the ids the helper looks for.
const HELPER = path.join(__dirname, '..', '..', 'echo-transus.user.js');
const ZIP = path.join(__dirname, '..', 'fixtures', 'zip', 'Message_ID_100000001.zip');
const PORTAL = 'https://online.transus.com/Messages/';

const MESSAGE_PAGE = `<!doctype html><html><body><form action="MessageDetails.aspx?mid=1" method="post">
<input type="hidden" name="__VIEWSTATE" value="x"><span id="lblTitle">Message 100000001</span>
<table><tr><td id="cphSubMenu_colMenu"></td><td><a id="cphSubMenu_btnDownloadMessage" href="#">Download message</a></td></tr></table>
<div id="cphContent"><input id="cphContent_DataObjectLayer1_fldStatus_txtValue2" value="Delivery error">
<span id="cphContent_tipStatus_lblText1">Not delivered: 'Unit price is unknown'</span></div></form></body></html>`;

const row = (i, type, nr, who, icon = 'Check_green_20.png') => `<tr><td onclick="javascript:__doPostBack('ctl00$cphContent$GridView1','${i}')">${i}</td><td>${type}</td><td>${nr}</td><td>${who}</td><td><img src="${icon}"></td></tr>`;
const LIST_PAGE = `<!doctype html><html><body><form action="Inbox.aspx" method="post"><div id="cphContent">
<table id="cphContent_GridView1"><tr><th></th><th>Message type</th><th>Document number</th><th>Sender</th></tr>
${row(0, 'Invoice', 'INV7001', 'Supplier Alfa')}${row(1, 'Despatch advice', 'DES7002', 'Supplier Bravo', 'Cross_red_20.png')}${row(2, 'Order response', 'ORS7003', 'Supplier Alfa')}
</table></div></form></body></html>`;

// Tampermonkey's value store, per tab, with the change listeners the
// helper relies on. A change in one tab reaches the others as "remote".
function gmShim() {
  // Backed by the page's own localStorage, so a new tab or frame on the
  // same site starts with what is already stored, as in Tampermonkey.
  const vals = new Proxy({}, {
    get: (o, k) => { try { const v = localStorage.getItem('gm:' + String(k)); return v === null ? undefined : v; } catch (e) { return o[k]; } },
    has: (o, k) => { try { return localStorage.getItem('gm:' + String(k)) !== null; } catch (e) { return k in o; } },
    set: (o, k, v) => { try { localStorage.setItem('gm:' + String(k), v); } catch (e) { o[k] = v; } return true; },
    deleteProperty: (o, k) => { try { localStorage.removeItem('gm:' + String(k)); } catch (e) { delete o[k]; } return true; },
  });
  const subs = {};
  const get = (k, d) => (k in vals ? JSON.parse(vals[k]) : d);
  const fire = (k, old, now, remote) => (subs[k] || []).forEach(f => f(k, old, now, remote));
  const put = (k, json, remote) => {
    const old = get(k);
    if (json === null) delete vals[k]; else vals[k] = json;
    if (!remote) window.__gmPush(k, json);
    fire(k, old, json === null ? undefined : JSON.parse(json), remote);
  };
  window.GM_getValue = get;
  window.GM_setValue = (k, v) => put(k, JSON.stringify(v), false);
  window.GM_deleteValue = k => put(k, null, false);
  window.GM_addValueChangeListener = (k, f) => { (subs[k] = subs[k] || []).push(f); };
  window.GM_setClipboard = t => { window.__clip = t; };
  window.GM_info = { script: { version: '9.9' } };
  window.__gmRemote = (k, json) => put(k, json, true);
}

const REPORT = path.join(__dirname, '..', 'fixtures', 'transus', 'validation-report.pdf');
const VALIDATION_PAGE = MESSAGE_PAGE
  .replace("Not delivered: 'Unit price is unknown'", 'The message could not be delivered due to validation errors. For more information, view the process.')
  .replace('<td id="cphSubMenu_colMenu"></td>', '<td id="cphSubMenu_colMenu"></td><td><input type="button" id="cphSubMenu_btnValidationReport" value="Download validation report"><input type="button" id="cphSubMenu_btnReprocessMessage" value="Reprocess"></td>');

async function setup(context, opts = {}) {
  await context.addInitScript(gmShim);
  await context.exposeBinding('__gmPush', async ({ frame }, k, json) => {
    for (const p of context.pages()) for (const f of p.frames()) {
      if (f !== frame) await f.evaluate(([a, b]) => window.__gmRemote && window.__gmRemote(a, b), [k, json]).catch(() => {});
    }
  });
  await context.route(PORTAL + '**', route => {
    const req = route.request();
    if (req.method() === 'POST' && opts.posts) opts.posts.push(new URLSearchParams(req.postData() || '').get('__EVENTTARGET'));
    if (/ReportFile\.axd/.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/pdf', body: fs.readFileSync(REPORT) });
    if (req.method() === 'POST' && /btnValidationReport/.test(req.postData() || '')) {
      if (opts.report === 'page') return route.fulfill({ status: 200, contentType: 'text/html', body: `<html><script>window.open('/Messages/ReportFile.axd?id=1')</script></html>` });
      if (opts.report === 'nothing') return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Nothing to see</body></html>' });
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: fs.readFileSync(REPORT) });
    }
    if (req.method() === 'POST' && /btnViewProcess/.test(req.postData() || '')) {
      // The portal answers with the data source page (a browser follows its redirect).
      return opts.process ? route.fulfill({ status: 200, contentType: 'text/html', body: opts.process })
        : route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Nothing here</body></html>' });
    }
    if (req.method() === 'POST') { const z = opts.zip || ZIP; return route.fulfill({ status: 200, contentType: 'application/zip', headers: { 'content-disposition': `attachment; filename="${path.basename(z)}"` }, body: fs.readFileSync(z) }); }
    return route.fulfill({ status: 200, contentType: 'text/html', body: /Inbox\.aspx/.test(req.url()) ? LIST_PAGE : opts.page || MESSAGE_PAGE });
  });
}
const withHelper = page => page.addScriptTag({ path: HELPER });

test('helper: "To ECHO" on a message page opens the package in the open ECHO tab', async ({ context }) => {
  await setup(context);
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  // ECHO sees the helper and its version.
  await echo.locator('#zipMore > summary').click();
  await expect(echo.locator('#pkgState')).toHaveText('Active · version 9.9');
  // Its own switches sit inside the helper block, not loose at the bottom.
  await expect(echo.locator('#pkgHelp #pkgHelpSlot #echoPortalSettings input')).toHaveCount(3);
  // What changes something in Transus sits apart, closed, and asks before it goes on.
  await expect(echo.locator('#expSet')).not.toHaveAttribute('open', '');
  const exp = echo.locator('#expSet #pkgExpSlot #echoPortalExp input');
  await expect(exp).toHaveCount(1);
  await echo.locator('#expSet > summary .set-title').click();
  let askedOn = '';
  echo.once('dialog', d => { askedOn = d.message(); d.dismiss(); });
  await exp.click();
  expect(askedOn).toContain('Switch on Reprocess from the list?');
  await expect(exp).not.toBeChecked();
  expect(await echo.evaluate(() => window.GM_getValue('echoReprocess', false))).toBe(false);
  echo.once('dialog', d => d.accept());
  await exp.click();
  await expect(exp).toBeChecked();
  expect(await echo.evaluate(() => window.GM_getValue('echoReprocess', false))).toBe(true);
  await exp.click();
  expect(await echo.evaluate(() => window.GM_getValue('echoReprocess', false))).toBe(false);

  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  const btn = portal.locator('#echoDownloadCell .echo-send');
  await expect(btn).toHaveText('➜ To ECHO');
  await btn.click();
  await expect(btn).toHaveText('✓ In ECHO');

  // The package is compared, with what the portal page said about it.
  await expect(echo.locator('#compareStatus')).toContainText('Comparison ready');
  await expect(echo.locator('#txNote .tx-note-status')).toHaveText('Delivery error');
  await expect(echo.locator('#txNote .tx-note-reason')).toHaveText('Unit price is unknown');
  await expect(echo.locator('#txNote .pkg-link')).toHaveAttribute('href', PORTAL + 'MessageDetails.aspx?mid=1');
  // Nothing of the package stays behind in the shared storage.
  expect(await portal.evaluate(() => window.GM_getValue('echoPkg', null))).toBeNull();
});

test('helper: with ECHO closed the package is downloaded, without the long wait', async ({ context }) => {
  await setup(context);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  const btn = portal.locator('#echoDownloadCell .echo-send');
  const t0 = Date.now();
  const [download] = await Promise.all([portal.waitForEvent('download'), btn.click()]);
  expect(download.suggestedFilename()).toBe('Message_ID_100000001.zip');
  await expect(btn).toHaveText('ECHO not open, downloaded');
  // One short question to ECHO (1.5 s), asked while the file downloads.
  expect(Date.now() - t0).toBeLessThan(2400);
});

test('helper: the Inbox gets tick boxes and a send bar; a BigQuery button only with a query, on invoices only', async ({ context }) => {
  await setup(context);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'Inbox.aspx');
  await withHelper(portal);
  await expect(portal.locator('.echo-pick')).toHaveCount(3);
  // No query set in ECHO: no BigQuery button anywhere.
  await expect(portal.locator('.echo-bq')).toHaveCount(0);
  // Nothing ticked yet: only the button for the rows Transus marks with an error.
  await expect(portal.locator('#echoBulkBar button').first()).toBeHidden();
  await expect(portal.locator('#echoBulkBar .echo-bulk-failed')).toHaveText('☑ Tick the 1 with an error');
  await portal.locator('#echoBulkBar .echo-bulk-failed').click();
  await expect(portal.locator('.echo-pick').nth(1)).toBeChecked();
  await expect(portal.locator('#echoBulkBar .echo-bulk-failed')).toBeHidden();
  await expect(portal.locator('#echoBulkBar button').first()).toHaveText('➜ Send 1 to ECHO');
  await expect(portal.locator('#echoBulkBar .echo-bulk-side')).toHaveText('⇉ Side by side');
  await portal.locator('.echo-pick').nth(1).click();
  await portal.locator('.echo-pick').nth(0).click();
  await portal.locator('.echo-pick').nth(2).click();
  await expect(portal.locator('#echoBulkBar button').first()).toHaveText('➜ Send 2 to ECHO');
  await expect(portal.locator('#echoBulkBar .echo-bulk-dl')).toHaveText('↓ Download 2');
  // With a query the invoice row gets its button, with the number filled in.
  await portal.evaluate(() => window.GM_setValue('echoBqTpl', "SELECT 1 WHERE nr = '{invoice}'"));
  await expect(portal.locator('.echo-bq')).toHaveCount(1);
  await expect(portal.locator('#cphContent_GridView1 tr').nth(1).locator('.echo-bq')).toBeVisible();
  await portal.locator('.echo-bq').click();
  expect(await portal.evaluate(() => window.__clip)).toBe("SELECT 1 WHERE nr = 'INV7001'");
  // Query cleared again: the button goes.
  await portal.evaluate(() => window.GM_deleteValue('echoBqTpl'));
  await expect(portal.locator('.echo-bq')).toHaveCount(0);
});

// The helper file the install button points at: Tampermonkey needs the
// version and the two update addresses, and the file may only ever talk to
// the page it runs on.
test('the helper file carries its version and update address, and no way out', async () => {
  const fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'echo-transus.user.js'), 'utf8');
  const head = src.slice(0, src.indexOf('==/UserScript=='));
  expect(head).toMatch(/@version\s+\d+\.\d+/);
  expect(head).toMatch(/@updateURL\s+https:\/\/suromirp\.github\.io\/ECHO\/echo-transus\.user\.js/);
  expect(head).toMatch(/@downloadURL\s+https:\/\/suromirp\.github\.io\/ECHO\/echo-transus\.user\.js/);
  expect(head).not.toMatch(/@connect|GM_xmlhttpRequest|@require|@resource/);
  expect(src).not.toMatch(/GM_xmlhttpRequest|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
  // Two requests only: the portal's own download, to the form's own
  // address, and a download link that page names, only on the portal itself.
  expect(src.match(/\bfetch\(/g)).toHaveLength(2);
  expect(src).toContain("fetch(form.action, { method: 'POST', body: body, credentials: 'same-origin' })");
  expect(src).toContain("fetch(link, { credentials: 'same-origin' })");
  expect(src).toContain('if (u.origin === location.origin) return u.href;');
});


// A delivery error "due to validation errors": the helper fetches the
// portal's validation report (a PDF) with the package, and ECHO shows its
// errors under the Transus status. Only the two download buttons are used.
test('helper: a validation-error message brings its validation report along', async ({ context }) => {
  const posts = [];
  await setup(context, { page: VALIDATION_PAGE, posts });
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  await portal.locator('#echoDownloadCell .echo-send').click();
  await expect(echo.locator('#compareStatus')).toContainText('Comparison ready');
  const val = echo.locator('#txNote .tx-val');
  await expect(val).toContainText('2 errors in the validation report');
  await expect(val.locator('li')).toHaveCount(2);
  await expect(val.locator('li').first()).toContainText("is not a valid GTIN. The value must have a length of 8, 12, 13 of 14 digits.");
  await expect(val.locator('li').first()).toContainText('line number 41 of the file');
  // Only a value that is in the message jumps to it (not 'GTIN', not the bad value here).
  await expect(val.locator('li').first().locator('.clickable-val')).toHaveCount(0);
  await expect(val.locator('li').nth(1).locator('.clickable-val')).toHaveText('9600001');
  expect(posts.sort()).toEqual(['ctl00$cphSubMenu$btnDownloadMessage', 'ctl00$cphSubMenu$btnValidationReport']);
});

test('a validation report dropped next to an open package is shown with it', async ({ page }) => {
  await openApp(page);
  await page.locator('#zipInput').setInputFiles(ZIP);
  await expect(page.locator('#compareStatus')).toContainText('Comparison ready');
  await page.locator('#zipInput').setInputFiles(REPORT);
  await expect(page.locator('#compareStatus')).toContainText('Validation report added: 2 errors');
  await expect(page.locator('.tx-val li')).toHaveCount(2);
});

// A message stopped at Transus's validation has no bol version: the package
// holds only the supplier's file. It opens in Quick check, which says why
// and shows the validation errors there too.
test('helper: a message stopped at validation opens in Quick check with its errors', async ({ context }) => {
  const ONLY_SUP = path.join(__dirname, '..', 'fixtures', 'zip', 'Message_ID_100000002.zip');
  await setup(context, { page: VALIDATION_PAGE, zip: ONLY_SUP });
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  await portal.locator('#echoDownloadCell .echo-send').click();
  await expect(echo.locator('#quickOverview')).toContainText("Stopped at Transus's validation");
  await expect(echo.locator('#txNoteQuick .tx-note-status')).toHaveText('Delivery error');
  await expect(echo.locator('#txNoteQuick .tx-val li')).toHaveCount(2);
  await expect(echo.locator('#txNoteQuick .tx-val li').nth(1).locator('.clickable-val')).toHaveText('9600001');
  // The first validation error ECHO knows goes into the error bar by itself.
  await expect(echo.locator('#errPickTxt-quick')).toHaveValue(/is not a valid GTIN/);
});

// Transus names validation errors but no report came along (an older
// helper): ECHO says where the errors are instead of staying silent.
test('without the report ECHO says where the validation errors are', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    document.documentElement.dataset.pkgBridgeVersion = '3.9';
    pkgMeta['Message_ID_100000002.zip'] = { status: 'Delivery error', reason: 'The message could not be delivered due to validation errors. For more information, view the process.' };
  });
  await page.locator('#zipInput').setInputFiles(path.join(__dirname, '..', 'fixtures', 'zip', 'Message_ID_100000002.zip'));
  const val = page.locator('#txNoteQuick .tx-val');
  await expect(val).toContainText("didn't come with this package");
  await expect(val).toContainText('Your helper is version 3.9');
  await page.locator('#quickFileInput').setInputFiles(REPORT);
  await expect(val.locator('li')).toHaveCount(2);
});

// A file with Windows line endings (CR LF): the Quick check box keeps
// only LF, so ECHO lost track of which package was on screen and showed
// no Transus status at all. The status shows with such a file too.
test('a package with CR LF line endings keeps its Transus status in Quick check', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    pkgMeta['Message_ID_100000004.zip'] = { status: 'Delivery error', reason: 'The message could not be delivered due to validation errors. For more information, view the process.' };
  });
  await page.locator('#zipInput').setInputFiles(path.join(__dirname, '..', 'fixtures', 'zip', 'Message_ID_100000004.zip'));
  await expect(page.locator('#quickOverview')).toContainText("Stopped at Transus's validation");
  await expect(page.locator('#txNoteQuick .tx-note-status')).toHaveText('Delivery error');
  await expect(page.locator('#txNoteQuick .tx-val')).toContainText("didn't come with this package");
});

// The report button may answer with a page that starts the download
// itself: the helper follows that link (portal only). When nothing works,
// ECHO says what came back, without message data.
for (const [mode, expectText] of [['page', '2 errors in the validation report'], ['nothing', "Fetching it didn't work: answer 200, text/html"]]) {
  test(`helper: validation report answered with ${mode === 'page' ? 'a page that links the file' : 'a page without it'}`, async ({ context }) => {
    await setup(context, { page: VALIDATION_PAGE, report: mode });
    const echo = await context.newPage();
    await openApp(echo);
    await withHelper(echo);
    const portal = await context.newPage();
    await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
    await withHelper(portal);
    await portal.locator('#echoDownloadCell .echo-send').click();
    await expect(echo.locator('#txNote .tx-val')).toContainText(expectText);
  });
}

test('helper: "Side by side" on a message page opens both messages as columns in ECHO', async ({ context }) => {
  await setup(context);
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  await portal.locator('#echoDownloadCell .echo-side').click();
  await expect(portal.locator('#echoDownloadCell .echo-send')).toHaveText('✓ In ECHO');
  await expect(echo.locator('#tabSideBtn')).toHaveClass(/active/);
  await expect(echo.locator('#sxCols .sx-col.sup')).toHaveCount(1);
  await expect(echo.locator('#sxCols .sx-col.bol')).toHaveCount(1);
  // The package is in the list too, but Compare didn't run.
  await expect(echo.locator('#compareStatus')).not.toContainText('Comparison ready');
  // Sent again: no second pair.
  await portal.locator('#echoDownloadCell .echo-side').click();
  await expect(portal.locator('#echoDownloadCell .echo-send')).toHaveText('✓ In ECHO');
  await expect(echo.locator('#sxCols .sx-col')).toHaveCount(2);
});

test('a Transus reason repeated per item reads as one line with the items, and is not repeated in the error bar', async ({ context }) => {
  const reason = 'Unit price is unknown; item EAN: 8700000000018,Unit price is unknown; item EAN: 8700000000025,Unit price is unknown; item EAN: 8700000000099';
  await setup(context, { page: MESSAGE_PAGE.replace("Not delivered: 'Unit price is unknown'", `Not delivered: '${reason}'`) });
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  await portal.locator('#echoDownloadCell .echo-send').click();
  const r = echo.locator('#txNote .tx-note-reason');
  await expect(r).toContainText('Unit price is unknown (3 EANs)');
  await expect(r.locator('.clickable-val')).toHaveText(['8700000000018', '8700000000025']);
  await expect(r.locator('code')).toHaveText(['8700000000099']);
  // The bar is filled in by ECHO: it says where from, without listing the items again.
  const card = echo.locator('#errPickCard-compare');
  await expect(card).toContainText('from the Transus status');
  await expect(card).not.toContainText('From your error text');
});

// A support ticket names its message only by ID. The helper looks that ID
// up in the Outbox and Inbox (the one the subject points to first) and
// either opens the message in a new tab or sends it to ECHO from a hidden
// frame, without leaving the ticket.
const TICKET_PAGE = mid => `<!doctype html><html><body><form action="TicketDetails.aspx?id=1" method="post">
<span id="lblTitle">Support ticket 900001 - Order-message with ID ${mid} sent to Supplier Alfa</span>
<table><tr><td><div id="cphSubMenu_btnBack_UpdatePanel1"><span>Back</span></div></td></tr></table>
<div id="cphContent">Question about the message.</div></form></body></html>`;
const boxPage = (box, rows) => `<!doctype html><html><body><form action="${box}.aspx" method="post"><div id="cphContent">
<input id="cphContent_fldSearch_txtSearch"><input type="button" id="cphContent_fldSearch_btnSearch" onclick="location.search='?q='+encodeURIComponent(document.getElementById('cphContent_fldSearch_txtSearch').value)">
<table id="cphContent_GridView1"><tr><th></th><th>Message type</th><th>Document number</th><th>Message ID</th></tr>
${rows.map(([i, type, nr, mid]) => `<tr><td onclick="javascript:__doPostBack('ctl00$cphContent$GridView1','${i}')">${i}</td><td>${type}</td><td>${nr}</td><td>${mid}</td></tr>`).join('')}
</table></div></form><script>function __doPostBack(t, a){ location.href = 'MessageDetails.aspx?mid=' + a; }</script></body></html>`;

async function ticketSetup(context, where) {
  await setup(context);
  await context.route('https://online.transus.com/SupportTickets/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: TICKET_PAGE('100000001') }));
  await context.route(/\/Messages\/(Inbox|Outbox)\.aspx/, route => {
    const u = new URL(route.request().url());
    const box = /Inbox/.test(u.pathname) ? 'Inbox' : 'Outbox';
    // Only a search shows rows: the searched ID, when it is in this list.
    const rows = u.searchParams.get('q') === '100000001' && box === where ? [[0, 'Order', 'ORD7001', '100000099'], [4, 'Order', 'ORD7002', '100000001']] : [];
    return route.fulfill({ status: 200, contentType: 'text/html', body: boxPage(box, rows) });
  });
  // The helper runs on every page a tab or frame loads, as Tampermonkey does.
  context.on('page', p => p.on('load', () => withHelper(p).catch(() => {})));
}

test('helper: a support ticket opens its message in a new tab, found by its message ID', async ({ context }) => {
  await ticketSetup(context, 'Outbox');
  const ticket = await context.newPage();
  ticket.on('frameattached', f => f.waitForLoadState().then(() => f.addScriptTag({ path: HELPER })).catch(() => {}));
  await ticket.goto('https://online.transus.com/SupportTickets/TicketDetails.aspx?id=1');
  await expect(ticket.locator('#echoTicketCell .echo-ticket-open')).toHaveText('↩ Open message 100000001');
  const [tab] = await Promise.all([context.waitForEvent('page'), ticket.locator('.echo-ticket-open').click()]);
  // The tab searches the Outbox, picks the row with that exact Message ID and opens it.
  await expect(tab).toHaveURL(/MessageDetails\.aspx\?mid=4$/, { timeout: 15000 });
  await expect(tab.locator('#echoDownloadCell .echo-send')).toHaveText('➜ To ECHO');
  await expect(ticket.locator('.echo-ticket-open')).toHaveText('✓ Opened in the other tab');
  expect(await tab.evaluate(() => window.name)).toBe('');
});

test('helper: "To ECHO" on a support ticket sends its message, also when it is in the other list', async ({ context }) => {
  test.setTimeout(60000);
  await ticketSetup(context, 'Inbox');
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  const ticket = await context.newPage();
  // The hidden frame gets the helper on every page it loads.
  ticket.on('framenavigated', f => { if (f !== ticket.mainFrame()) f.waitForLoadState('domcontentloaded').then(() => f.addScriptTag({ path: HELPER })).catch(() => {}); });
  await ticket.goto('https://online.transus.com/SupportTickets/TicketDetails.aspx?id=1');
  const btn = ticket.locator('#echoTicketCell .echo-ticket-send');
  await expect(btn).toHaveText('➜ To ECHO');
  await btn.click();
  // While it looks: a spinner, the step and the seconds so far.
  await expect(btn).toHaveText(/^Searching the Outbox for message 100000001… \d+ s$/, { timeout: 10000 });
  await expect(btn.locator('.echo-spin')).toHaveCount(1);
  // "sent to": the Outbox first; not there, so the Inbox, without a click on the ticket.
  await expect(btn).toHaveText('✓ In ECHO', { timeout: 40000 });
  await expect(echo.locator('#compareStatus')).toContainText('Comparison ready');
  await expect(echo.locator('#txNote .pkg-link')).toHaveAttribute('href', PORTAL + 'MessageDetails.aspx?mid=4');
  expect(await ticket.evaluate(() => window.GM_getValue('echoOrderJob', null))).toBeNull();
});

// Reprocess is a strong action, so it is off unless someone switches it
// on in ECHO's Settings. Then: only ticked Inbox rows with an error, a
// confirmation with the list first, and in the hidden frame the portal's
// own Reprocess button and its own "receive again?" question, once each.
const REPROC_PAGE = popup => `<!doctype html><html><body><form action="MessageDetails.aspx?mid=1" method="post">
<input type="hidden" name="__EVENTTARGET" id="__EVENTTARGET"><input type="hidden" name="__EVENTARGUMENT" id="__EVENTARGUMENT">
<span id="lblTitle">Message 100000001</span>
<table><tr><td id="cphSubMenu_colMenu"></td><td><a id="cphSubMenu_btnDownloadMessage" href="#">Download message</a>
<input type="button" id="cphSubMenu_btnReprocessMessage" value="Reprocess" onclick="__doPostBack('ctl00$cphSubMenu$btnReprocessMessage','')"></td></tr></table>
<div id="cphContent"><input id="cphContent_DataObjectLayer1_fldStatus_txtValue2" value="Delivery error">
${popup ? `<span id="cphContent_Popup_Question1_lblQuestion">${popup}</span><input type="submit" name="ctl00$cphContent$Popup_Question1$btnYes" value="Yes" id="cphContent_Popup_Question1_btnYes">` : ''}</div></form>
<script>function __doPostBack(t, a){ document.getElementById('__EVENTTARGET').value = t; document.forms[0].submit(); }</script></body></html>`;

for (const question of ['Are you sure you want to receive this message again?', 'Are you sure you want to delete this message?']) {
  test(`helper: Reprocess needs the setting, a confirmation and the portal's own question (${/receive/.test(question) ? 'receive again' : 'another question'})`, async ({ context }) => {
    test.setTimeout(90000);
    await setup(context);
    const posts = [];
    await context.route(PORTAL + '**', route => {
      const req = route.request();
      if (req.method() !== 'POST') return route.fallback();
      const params = new URLSearchParams(req.postData() || ''), target = params.get('__EVENTTARGET');
      const page = body => route.fulfill({ status: 200, contentType: 'text/html', body });
      if (params.has('ctl00$cphContent$Popup_Question1$btnYes')) { posts.push('yes'); return page(REPROC_PAGE('')); }
      if (target === 'ctl00$cphSubMenu$btnReprocessMessage') { posts.push('reprocess'); return page(REPROC_PAGE(question)); }
      if (target === 'ctl00$cphContent$GridView1') { posts.push('row ' + params.get('__EVENTARGUMENT')); return page(REPROC_PAGE('')); }
      return route.fallback();
    });
    const list = await context.newPage();
    list.on('framenavigated', f => { if (f !== list.mainFrame()) f.waitForLoadState('domcontentloaded').then(() => f.addScriptTag({ path: HELPER })).catch(() => {}); });
    await list.goto(PORTAL + 'Inbox.aspx');
    await withHelper(list);
    const picks = list.locator('.echo-pick'), btn = list.locator('#echoBulkBar .echo-bulk-reproc');
    await picks.nth(0).check();
    await picks.nth(1).check();
    // Off by default: no Reprocess button at all.
    await expect(list.locator('#echoBulkBar .echo-bulk-dl')).toBeVisible();
    await expect(btn).toBeHidden();
    await list.evaluate(() => window.GM_setValue('echoReprocess', true));
    // Two ticked, one with an error: only that one counts.
    await expect(btn).toHaveText('\u21bb Reprocess 1');

    // "Cancel" on the confirmation: nothing is asked of the portal.
    let asked = '';
    list.once('dialog', d => { asked = d.message(); d.dismiss(); });
    await btn.click();
    expect(asked).toContain('Reprocess 1 message in Transus?');
    expect(asked).toContain('Despatch advice \u00b7 DES7002 \u00b7 Supplier Bravo');
    expect(asked).not.toContain('INV7001');
    await list.waitForTimeout(500);
    expect(posts).toEqual([]);

    // The number typed wrong, or just Enter: nothing happens either.
    list.once('dialog', d => d.accept('2'));
    await btn.click();
    await expect(list.locator('#echoBulkBar button').first()).toHaveText('\u2715 Nothing reprocessed: the number did not match');
    await list.waitForTimeout(500);
    expect(posts).toEqual([]);
    await expect(btn).toHaveText('\u21bb Reprocess 1', { timeout: 10000 });

    list.once('dialog', d => { asked = d.message(); d.accept('1'); });
    await btn.click();
    expect(asked).toContain('Type 1 to go ahead.');
    if (/receive/.test(question)) {
      await expect(list.locator('#echoBulkBar button').first()).toHaveText('\u2713 1 asked to reprocess', { timeout: 20000 });
      expect(posts).toEqual(['row 1', 'reprocess', 'yes']);
      await expect(picks.nth(1)).not.toBeChecked();
    } else {
      // Not the question about receiving again: Yes is never clicked.
      await expect(list.locator('#echoBulkBar button').first()).toHaveText('\u2715 0 asked to reprocess, 1 failed', { timeout: 20000 });
      expect(posts).toEqual(['row 1', 'reprocess']);
    }
    // The message without an error stays ticked and untouched.
    await expect(picks.nth(0)).toBeChecked();
  });
}

// ECHO knows the newest helper and says so when the running one is older:
// Tampermonkey only looks for updates about once a day.
test('ECHO knows the newest helper version, and shows a bar when the running helper is older', async ({ page }) => {
  const file = fs.readFileSync(HELPER, 'utf8');
  const ver = /@version\s+(\S+)/.exec(file)[1];
  await openApp(page);
  expect(await page.evaluate(() => HELPER_LATEST)).toBe(ver);
  const bar = page.locator('#helperUpd');
  await expect(bar).toBeHidden();
  await page.evaluate(() => { document.documentElement.dataset.pkgBridge = '1'; document.documentElement.dataset.pkgBridgeVersion = '3.9'; });
  await expect(bar).toBeVisible();
  await expect(page.locator('#helperUpdText')).toContainText(`ready: ${ver} (you have 3.9)`);
  await expect(page.locator('#helperUpdGo')).toHaveAttribute('href', 'https://suromirp.github.io/ECHO/echo-transus.user.js');
  await expect(page.locator('#pkgState')).toHaveText(`Update available · 3.9 → ${ver}`);
  await expect(page.locator('#pkgState')).toHaveClass(/\bupd\b/);
  // The Settings line itself carries the update link: no need to open the block.
  await page.locator('#zipMore > summary').click();
  await expect(page.locator('#pkgHelp > summary #pkgUpdQuick')).toBeVisible();
  await expect(page.locator('#pkgUpdQuick')).toHaveAttribute('href', 'https://suromirp.github.io/ECHO/echo-transus.user.js');
  // Back from Tampermonkey with work on screen: the bar offers the reload itself.
  await page.evaluate(() => { document.getElementById('quickInput').value = 'UNH+1+ORDRSP:D:96A:UN'; pkgInstallClicked = true; document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('#helperUpdText')).toContainText('The new version starts when ECHO reloads');
  await expect(page.locator('#helperUpdReload')).toBeVisible();
  await expect(page.locator('#helperUpdGo')).toBeHidden();
  await page.evaluate(() => { document.getElementById('quickInput').value = ''; });
  // "Later" hides it for this version only.
  await page.locator('#helperUpdLater').click();
  await expect(bar).toBeHidden();
  await page.reload();
  await page.evaluate(() => { document.documentElement.dataset.pkgBridge = '1'; document.documentElement.dataset.pkgBridgeVersion = '3.9'; });
  await expect(page.locator('#pkgState')).toHaveText(`Update available · 3.9 → ${ver}`);
  await expect(bar).toBeHidden();
  // Up to date (or newer): no bar, plain "Active".
  await page.evaluate(v => { localStorage.removeItem('echo.helperUpdLater'); document.documentElement.dataset.pkgBridgeVersion = v; }, ver);
  await expect(page.locator('#pkgState')).toHaveText('Active · version ' + ver);
  await expect(bar).toBeHidden();
});

// "Get the order from Transus" never looks stuck: a spinner, the seconds
// so far and the step Transus is on. With no Transus tab to take the
// request it says so within seconds instead of after the long wait.
test('helper: "Get the order from Transus" shows its progress, and says at once when no Transus tab answers', async ({ context }) => {
  test.setTimeout(40000);
  await setup(context);
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  await echo.locator('#zipInput').setInputFiles(ZIP);
  await expect(echo.locator('#compareStatus')).toContainText('Comparison ready');
  const btn = echo.locator('#orderFetchBtn');
  await expect(btn).toBeVisible();
  const t0 = Date.now();
  await btn.click();
  await expect(btn).toHaveClass(/\bbusy\b/);
  await expect(btn).toHaveText(/^Looking in Transus… \d+ s$/);
  await expect(btn).toHaveText('✕ No Transus tab answered. Open Transus in a tab and try again', { timeout: 8000 });
  expect(Date.now() - t0).toBeLessThan(8000);
  await expect(btn).toHaveClass(/\bfetch-fail\b/);
  await expect(btn).toBeEnabled();

  // A Transus tab takes it: the button follows its steps and keeps waiting.
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  await btn.click();
  await expect(btn).toHaveText(/^Opening the Outbox… \d+ s$/);
  await echo.waitForTimeout(6000);
  await expect(btn).toHaveClass(/\bbusy\b/);
  await expect(btn).toHaveText(/^Opening the Outbox… [6-9] s$/);
});

// View process: the helper reads the field tree with the button's own
// request and sends the fields along; ECHO shows them in Transus's words
// and next to a finding about one of those fields. Invented page: only
// the ids, the postback arguments and the circle icons the helper reads.
const treeNode = (n, path, label, colour) => `<tr><td><a href="javascript:__doPostBack('ctl00$cphContent$TreeView1','s${path};False;X;n${n};0')" id="cphContent_TreeView1n${n}i"><img src="./Transus Online_files/Circle_${colour}_10.png"></a></td>
<td><a href="javascript:__doPostBack('ctl00$cphContent$TreeView1','s${path};False;X;n${n};0')" id="cphContent_TreeView1n${n}">${label}</a></td></tr>`;
const DATASOURCE_PAGE = `<!doctype html><html><body><form action="DataSource.aspx?act=1" method="post"><span id="lblTitle">Supplier Alfa</span>
<div id="cphContent_TreeView1"><table>
<tr><td><span id="cphContent_TreeView1n0">Header data</span></td></tr>
${treeNode(1, 'Header;;;;n0\\\\Header;SenderGLN', 'Sender GLN', 'green_white')}
${treeNode(2, 'Header;;;;n0\\\\Header;DeliveryDate', 'Delivery date', 'grey')}
${treeNode(3, 'Header;;;;n0\\\\Article;;;;n3;\\\\Article;GTIN', 'GTIN', 'green')}
${treeNode(4, 'Header;;;;n0\\\\Article;;;;n3;\\\\Article;ArticleNetPrice', 'Article net price', 'grey')}
</table></div>
<p>Usage On the left are the data used in the Order response process with Supplier Alfa.</p>
<input type="button" id="Popup_SelectMessage1" value="Test"></form></body></html>`;

test('helper: View process field settings come along and are shown in Transus\'s words, also next to a finding', async ({ context }) => {
  const posts = [];
  await setup(context, { process: DATASOURCE_PAGE, posts, zip: path.join(__dirname, '..', 'fixtures', 'zip', 'Message_ID_100000003.zip'),
    page: MESSAGE_PAGE.replace('<td id="cphSubMenu_colMenu"></td>', '<td id="cphSubMenu_colMenu"></td><td><input type="button" id="cphSubMenu_btnViewProcess" value="View process"></td>') });
  const echo = await context.newPage();
  await openApp(echo);
  await withHelper(echo);
  const portal = await context.newPage();
  await portal.goto(PORTAL + 'MessageDetails.aspx?mid=1');
  await withHelper(portal);
  await portal.locator('#echoDownloadCell .echo-send').click();
  await expect(portal.locator('#echoDownloadCell .echo-send')).toHaveText('✓ In ECHO', { timeout: 15000 });
  // Only the two buttons' own requests: Download message and View process.
  expect(posts).toEqual(['ctl00$cphSubMenu$btnDownloadMessage', 'ctl00$cphSubMenu$btnViewProcess']);

  await expect(echo.locator('#compareStatus')).toContainText('Comparison ready');
  const box = echo.locator('#txNote .tx-fields');
  await expect(box.locator('summary').first()).toContainText('Field settings in Transus');
  await expect(box.locator('summary').first()).toContainText('Order response process');
  await box.locator('summary').first().click();
  await expect(box.locator('.txf-group')).toHaveCount(3);
  await expect(box.locator('.txf-group').first()).toContainText('“This data is supported by your trading partner” (1)');
  await expect(box).toContainText('from the page for Supplier Alfa');
  // The finding about the missing net price names that field's setting.
  const note = echo.locator('ul.findings .txf-note');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveText('Transus\'s View process for this message: Article net price (Article data) “This data is not supported by your trading partner”.');
});

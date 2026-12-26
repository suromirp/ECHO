// ==UserScript==
// @name         ECHO: send a Transus message straight to ECHO
// @namespace    echo-edi-inspector
// @version      3.18
// @description  "To ECHO" and "Side by side" buttons on a Transus message page, and tick boxes in the Inbox and Outbox to send several at once (one click ticks all with an error). If ECHO is not open the package is downloaded, into your own folder if you set one. Its settings are in ECHO, under Settings. On a support ticket: open its message, or send it to ECHO. Shortcuts in Transus: Alt+E sends, Alt+Shift+F picks the folder.
// @match        https://online.transus.com/Messages/MessageDetails.aspx*
// @match        https://online.transus.com/Messages/Inbox.aspx*
// @match        https://online.transus.com/Messages/Outbox.aspx*
// @match        https://online.transus.com/SupportTickets/TicketDetails.aspx*
// @match        https://suromirp.github.io/ECHO/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_setClipboard
// @run-at       document-idle
// @homepageURL  https://suromirp.github.io/ECHO/
// @updateURL    https://suromirp.github.io/ECHO/echo-transus.user.js
// @downloadURL  https://suromirp.github.io/ECHO/echo-transus.user.js
// ==/UserScript==

// The package travels from the Transus tab to the ECHO tab through
// Tampermonkey's own storage in this browser. Nothing goes onto the internet,
// and the package is wiped from that storage as soon as ECHO has it.
(function () {
  'use strict';

  var KEY_PKG = 'echoPkg', KEY_ACK = 'echoAck', KEY_PING = 'echoPing';
  var KEY_BQ = 'echoBqTpl';
  function newId() { return Date.now() + '-' + Math.random().toString(36).slice(2); }
  var KEY_ROW = 'echoRowMeta', KEY_OREQ = 'echoOrderReq', KEY_OJOB = 'echoOrderJob', KEY_ORES = 'echoOrderRes', KEY_OCLAIM = 'echoOrderClaim', KEY_OPROG = 'echoOrderProgress';

  // ---------- ECHO side: accept a package and open it ----------
  if (location.hostname !== 'online.transus.com') {
    GM_addValueChangeListener(KEY_PING, function (name, oldVal, id, remote) {
      if (remote && id && document.getElementById('zipInput')) GM_setValue(KEY_ACK, id);
    });
    GM_addValueChangeListener(KEY_PKG, function (name, oldVal, pkg, remote) {
      if (!remote || !pkg || !pkg.data) return;
      var isOrder = pkg.role === 'order';
      var input = document.getElementById(isOrder ? 'orderInputCompare' : 'zipInput');
      if (!input) return;
      // Supplier, status and the link back travel with the file.
      if (!isOrder && pkg.meta) { var mm = {}; mm[pkg.name] = pkg.meta; input.dataset.pkgMeta = JSON.stringify(mm); }
      var bin = atob(pkg.data), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var dt = new DataTransfer();
      dt.items.add(new File([bytes], pkg.name, { type: 'application/zip' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      GM_setValue(KEY_ACK, pkg.id);
      GM_deleteValue(KEY_PKG);
      var title = document.title;
      document.title = '● ' + pkg.name;
      window.addEventListener('focus', function () { document.title = title; }, { once: true });
    });

    // The BigQuery query for invoices is set in ECHO (Settings); keep a
    // copy so the button in Transus can use it too.
    var bqSync = function () {
      var t = ''; try { t = localStorage.getItem('echo.bqInvoiceQuery') || ''; } catch (e) { t = ''; }
      if (t) GM_setValue(KEY_BQ, t); else GM_deleteValue(KEY_BQ);
    };
    if (document.getElementById('bqQuery')) { bqSync(); document.addEventListener('echo-bq-query', bqSync); }

    // "Get the order from Transus": ECHO shows the button and keeps the
    // order number on it; an open Transus tab looks the order up.
    document.documentElement.dataset.pkgBridge = '1';
    // ECHO shows this version in its Settings, next to "Active".
    try { document.documentElement.dataset.pkgBridgeVersion = GM_info.script.version; } catch (e) { /* no version shown */ }
    var obtn = document.getElementById('orderFetchBtn');
    if (obtn) {
      // While it looks: a spinner, the seconds so far and the step Transus
      // is on, so a slow lookup never looks stuck. No Transus tab taking
      // the request within a few seconds is said straight away.
      var oLabel = obtn.textContent, oId = null, oTimers = [], oStep = '', oStart = 0, oClaimed = false;
      var oShow = function () {
        var sec = Math.floor((Date.now() - oStart) / 1000);
        obtn.textContent = (oStep || 'Looking in Transus') + '… ' + sec + ' s';
      };
      var oDone = function (text, ok) {
        oTimers.forEach(clearTimeout); oTimers = []; clearInterval(oTick); oId = null;
        obtn.classList.remove('busy'); obtn.classList.add(ok ? 'fetch-ok' : 'fetch-fail');
        obtn.textContent = text; obtn.disabled = false;
        obtn.title = ok ? '' : text + ' (click to try again)';
        oTimers.push(setTimeout(function () {
          obtn.textContent = oLabel; obtn.title = ''; obtn.classList.remove('fetch-ok', 'fetch-fail');
        }, ok ? 6000 : 20000));
      };
      var oTick = null;
      obtn.addEventListener('click', function () {
        var order = obtn.dataset.order;
        if (!order || oId) return;
        oTimers.forEach(clearTimeout); oTimers = [];
        oId = newId(); oStep = ''; oStart = Date.now(); oClaimed = false;
        obtn.classList.remove('fetch-ok', 'fetch-fail'); obtn.classList.add('busy');
        obtn.disabled = true; oShow();
        oTick = setInterval(oShow, 1000);
        oTimers.push(setTimeout(function () {
          if (!oClaimed) oDone('✕ No Transus tab answered. Open Transus in a tab and try again', false);
        }, 5000));
        oTimers.push(setTimeout(function () { oDone('✕ No answer from Transus after 70 s', false); }, 70000));
        GM_setValue(KEY_OREQ, { id: oId, order: order });
      });
      GM_addValueChangeListener(KEY_OCLAIM, function (name, oldVal, id) {
        if (id && id === oId && !oClaimed) { oClaimed = true; if (!oStep) { oStep = 'Transus tab found'; oShow(); } }
      });
      GM_addValueChangeListener(KEY_OPROG, function (name, oldVal, prog) {
        if (!prog || prog.id !== oId) return;
        oStep = prog.text; oShow();
      });
      GM_addValueChangeListener(KEY_ORES, function (name, oldVal, res) {
        if (!res || res.id !== oId) return;
        oDone(res.ok ? '✓ Order added' : '✕ ' + (res.msg || 'Order not found in Transus'), res.ok);
      });
    }

    // The script's settings live in ECHO's own Settings line, so nothing
    // extra has to be on screen in the portal.
    var more = document.getElementById('zipMore');
    if (more && !document.getElementById('echoPortalSettings')) {
      var wrap = document.createElement('div');
      wrap.id = 'echoPortalSettings';
      wrap.className = 'zip-tools';
      // Things only someone who knows about them should switch on get their
      // own, closed block in ECHO, and a question before they go on.
      var expSlot = document.getElementById('pkgExpSlot'), exp = wrap;
      if (expSlot) { exp = document.createElement('div'); exp.id = 'echoPortalExp'; exp.className = 'zip-tools'; }
      var addSetting = function (key, text, title, invert, into, ask) {
        var label = document.createElement('label');
        label.className = 'watch-auto';
        label.title = title;
        var box = document.createElement('input');
        box.type = 'checkbox';
        var read = function () { box.checked = !!GM_getValue(key, false) !== !!invert; };
        read();
        box.addEventListener('change', function () {
          if (ask && box.checked && !window.confirm(ask)) { box.checked = false; return; }
          GM_setValue(key, box.checked !== !!invert);
        });
        GM_addValueChangeListener(key, read);
        label.appendChild(box);
        label.appendChild(document.createTextNode(' ' + text));
        (into || wrap).appendChild(label);
      };
      addSetting('echoAuto', 'Send every message I open in Transus to ECHO by itself',
        'Needs ECHO open in a tab. Each message is sent once.', false);
      addSetting('echoHidden', 'Show the "To ECHO" button on a message in Transus',
        'Off: no button on the message page. Alt+E still sends the open message.', true);
      addSetting('echoHideTicks', 'Show tick boxes in the Transus Inbox and Outbox, to send several at once',
        'Tick several messages in the list and send them to ECHO in one go.', true);
      addSetting('echoReprocess', 'Reprocess ticked messages from the Transus Inbox',
        'Adds a Reprocess button for ticked Inbox messages that have an error. Transus processes and receives each of them again. You see the list and type the number of messages before anything happens.', false, exp,
        'Switch on Reprocess from the list?\n\nThis is the one thing the helper changes in Transus: it asks Transus to process and receive ticked Inbox messages again, the same as the Reprocess button on a message.\n\nOnly switch it on if you know what Reprocess does. It stays on, in this browser only, until you switch it off here.');
      // Newer ECHO keeps a place for these in its own helper block.
      (document.getElementById('pkgHelpSlot') || more).appendChild(wrap);
      if (expSlot) { expSlot.appendChild(exp); var expRow = document.getElementById('expSet'); if (expRow) expRow.classList.remove('hidden'); }
      more.classList.remove('hidden');
    }
    return;
  }

  // ---------- Transus side ----------
  var PORTAL_BTN = 'cphSubMenu_btnDownloadMessage';
  var EVENT_TARGET = 'ctl00$cphSubMenu$btnDownloadMessage';
  var MENU_CELL = 'cphSubMenu_colMenu';
  var OUR_CELL = 'echoDownloadCell';
  var LABEL = '➜ To ECHO';
  var BULK_FRAME = 'echoBulkFrame';
  // True inside the hidden frame the list page uses to fetch one message.
  var inBulkFrame = window.top !== window && window.name === BULK_FRAME;
  var ORDER_FRAME = 'echoOrderFrame';
  var inOrderFrame = window.top !== window && window.name === ORDER_FRAME;
  // The tab a support ticket opens to show its message in.
  var FIND_TAB = 'echoFindTab';
  var inFindTab = window.top === window && window.name === FIND_TAB;
  var isList = /\/(Inbox|Outbox)\.aspx$/i.test(location.pathname);
  var isTicket = /\/SupportTickets\/TicketDetails\.aspx$/i.test(location.pathname);
  var busy = false;

  function setLabel(text) {
    var b = document.querySelector('#' + OUR_CELL + ' .echo-send');
    if (b) b.textContent = text;
  }

  // While a button waits on something: a spinner, the seconds so far and
  // the step it is on, so a slow lookup never looks stuck. Only a text
  // node changes each second, so the page watcher below is not woken.
  function busyOn(btn, text) {
    if (!document.getElementById('echoSpinStyle')) {
      var st = document.createElement('style');
      st.id = 'echoSpinStyle';
      st.textContent = '@keyframes echoSpin{to{transform:rotate(360deg)}}' +
        '.echo-spin{display:inline-block;width:9px;height:9px;margin-right:6px;vertical-align:-1px;border:2px solid currentColor;' +
        'border-right-color:transparent;border-radius:50%;animation:echoSpin .8s linear infinite}';
      (document.head || document.documentElement).appendChild(st);
    }
    var t0 = Date.now(), step = text, label = document.createTextNode(''), spin = document.createElement('span');
    spin.className = 'echo-spin';
    btn.textContent = ''; btn.appendChild(spin); btn.appendChild(label);
    btn.disabled = true; btn.style.cursor = 'progress';
    var draw = function () { label.data = step + '\u2026 ' + Math.floor((Date.now() - t0) / 1000) + ' s'; };
    draw();
    var tick = setInterval(draw, 1000);
    return {
      step: function (t) { if (t) { step = t; draw(); } },
      off: function (t) { clearInterval(tick); btn.disabled = false; btn.style.cursor = 'pointer'; btn.textContent = t; }
    };
  }

  function normalDownload() {
    var btn = document.getElementById(PORTAL_BTN);
    if (btn) btn.click();
  }

  // Makes the same request as the portal's "Download message" button, but
  // catches the file instead of letting it go to the Downloads folder.
  // The request a portal download button makes, answered to this script.
  function postBack(target) {
    var form = document.forms[0];
    var body = new URLSearchParams();
    new FormData(form).forEach(function (v, k) { if (typeof v === 'string') body.append(k, v); });
    body.set('__EVENTTARGET', target);
    body.set('__EVENTARGUMENT', '');
    body.delete('__ASYNCPOST');
    return fetch(form.action, { method: 'POST', body: body, credentials: 'same-origin' });
  }
  async function fetchPackage() {
    var res = await postBack(EVENT_TARGET);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var blob = await res.blob();
    var head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x50 || head[1] !== 0x4B) throw new Error('not a zip');
    var cd = res.headers.get('content-disposition') || '';
    var m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
    var name = m ? decodeURIComponent(m[1]) : null;
    if (!name) {
      var id = /\d{4,}/.exec((document.getElementById('lblTitle') || {}).textContent || '');
      name = 'Message_ID_' + (id ? id[0] : 'unknown') + '.zip';
    }
    return { blob: blob, name: name };
  }

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1]); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  function saveLocally(pkg) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(pkg.blob);
    a.download = pkg.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
  }

  // ---------- own folder for downloads (Chrome and Edge only) ----------
  var canPick = typeof window.showDirectoryPicker === 'function';
  var saveDir = null;

  function db() {
    return new Promise(function (resolve, reject) {
      var r = indexedDB.open('echo-userscript', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  async function dirStore(value) {
    var d = await db();
    return new Promise(function (resolve, reject) {
      var write = value !== undefined;
      var st = d.transaction('kv', write ? 'readwrite' : 'readonly').objectStore('kv');
      var r = write ? (value ? st.put(value, 'dir') : st.delete('dir')) : st.get('dir');
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  // Alt+Shift+F. The browser refuses Documents and Downloads themselves; a
  // subfolder is fine.
  async function pickDir() {
    if (!canPick) return;
    try {
      saveDir = await window.showDirectoryPicker({ id: 'echo-save', mode: 'readwrite', startIn: 'documents' });
      await dirStore(saveDir);
      setLabel('Folder: ' + saveDir.name);
      setTimeout(function () { setLabel(LABEL); }, 4000);
    } catch (err) { /* cancelled */ }
  }
  // Has to happen right after the click: the browser only asks for permission then.
  async function dirReady() {
    if (!saveDir) return false;
    try {
      var opt = { mode: 'readwrite' };
      if (await saveDir.queryPermission(opt) === 'granted') return true;
      return await saveDir.requestPermission(opt) === 'granted';
    } catch (err) { return false; }
  }
  async function saveInDir(pkg) {
    var fh = await saveDir.getFileHandle(pkg.name, { create: true });
    var w = await fh.createWritable();
    await w.write(pkg.blob);
    await w.close();
  }
  if (canPick) dirStore().then(function (h) { saveDir = h || null; }).catch(function () {});

  // Questions to ECHO that still wait for an answer, by their id.
  var waiting = {};
  GM_addValueChangeListener(KEY_ACK, function (name, oldVal, id, remote) {
    if (remote && waiting[id]) waiting[id](true);
  });

  function ask(ms, post) {
    return new Promise(function (resolve) {
      var id = newId();
      var timer = setTimeout(function () { waiting[id](false); }, ms);
      waiting[id] = function (ok) { clearTimeout(timer); delete waiting[id]; resolve(ok); };
      post(id);
    });
  }
  // A delivery error "due to validation errors": the portal's own
  // "Download validation report" (a PDF) goes along, so ECHO can show the
  // errors without View process. Only that download; nothing else is clicked.
  var REPORT_BTN = 'cphSubMenu_btnValidationReport';
  var REPORT_TARGET = 'ctl00$cphSubMenu$btnValidationReport';
  async function asPdf(res) {
    var blob = await res.blob();
    if (!blob.size || blob.size > 3000000) return { blob: blob, ok: false };
    var head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
    var txt = String.fromCharCode.apply(null, head);
    return { blob: blob, ok: txt.indexOf('%PDF') >= 0 && txt.indexOf('%PDF') < 1024, text: txt };
  }
  // What came back instead of a PDF, in a few words: its type, its size and
  // which known download signs it holds. Nothing of the message itself.
  function describe(res, blob, extra) {
    var t = (res.headers.get('content-type') || 'no type').split(';')[0];
    return 'answer ' + res.status + ', ' + t + ', ' + Math.round(blob.size / 1024) + ' KB' + (extra ? ', ' + extra : '');
  }
  // The answer was a page: a download that the page starts itself (a
  // redirect, a frame, window.open) is followed, on the portal only.
  function linkInPage(html) {
    var pats = [/pageRedirect\|\|([^|]+)\|/, /window\.open\(\s*['"]([^'"]+)['"]/, /location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/,
      /<iframe[^>]+src=["']([^"']+)["']/i, /href=["']([^"']*(?:\.pdf|Download|Report|\.axd)[^"']*)["']/i];
    for (var i = 0; i < pats.length; i++) {
      var m = pats[i].exec(html);
      if (!m) continue;
      try {
        var u = new URL(decodeURIComponent(m[1]).replace(/&amp;/g, '&'), location.href);
        if (u.origin === location.origin) return u.href;
      } catch (err) { /* not a link */ }
    }
    return null;
  }
  // A page on the portal itself, read like the portal's own links do.
  function getSame(link) {
    return fetch(link, { credentials: 'same-origin' });
  }
  // The field settings behind this message: the tree Transus shows under
  // View process, each field with its coloured circle. Read with the same
  // request the View process button makes; the answer is only parsed as
  // text (DOMParser runs no script), the page is never shown, and nothing
  // on it is clicked: no tab, no Test, no Impact analysis.
  var PROCESS_BTN = 'cphSubMenu_btnViewProcess';
  var PROCESS_TARGET = 'ctl00$cphSubMenu$btnViewProcess';
  function readTree(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var tree = doc.getElementById('cphContent_TreeView1');
    if (!tree) return null;
    var fields = [];
    Array.prototype.forEach.call(tree.querySelectorAll('a[id^="cphContent_TreeView1n"]'), function (a) {
      if (/i$/.test(a.id) || fields.length >= 400) return;
      var arg = /TreeView1',\s*'s([^']*)'/.exec(a.getAttribute('href') || '');
      if (!arg) return;
      var last = arg[1].split('\\').filter(Boolean).pop().split(';');
      var icon = doc.getElementById(a.id + 'i');
      var img = icon && icon.querySelector('img');
      var c = img && /Circle_([a-z_]+?)_10\./i.exec(img.getAttribute('src') || '');
      if (!last[1] || !c) return;
      fields.push({ g: last[0], k: last[1], l: a.textContent.replace(/\s+/g, ' ').trim().slice(0, 80), c: c[1].toLowerCase() });
    });
    if (!fields.length) return null;
    var who = doc.getElementById('lblTitle');
    var usage = /used in the ([A-Za-z ]{3,40}?) process/i.exec(doc.body ? doc.body.textContent : '');
    return { fields: fields, partner: who ? who.textContent.trim().slice(0, 120) : '', process: usage ? usage[1] : '' };
  }
  async function fieldSettings() {
    if (!document.getElementById(PROCESS_BTN)) return null;
    try {
      var res = await postBack(PROCESS_TARGET);
      var html = await res.text();
      if (html.indexOf('cphContent_TreeView1') < 0) {
        // Answered with a page that sends on to the data source page: follow it, on the portal only.
        var link = linkInPage(html);
        if (!link || !/\/DataSource\.aspx/i.test(link)) return null;
        html = await (await getSame(link)).text();
      }
      return readTree(html);
    } catch (err) { return null; }
  }
  async function validationReport(meta) {
    if (!meta || !/validation error/i.test(meta.reason || '')) return null;
    if (!document.getElementById(REPORT_BTN)) return { note: 'no "Download validation report" button on this page' };
    try {
      var res = await postBack(REPORT_TARGET);
      var got = await asPdf(res);
      if (got.ok) return { pdf: await toBase64(got.blob) };
      var html = await got.blob.text();
      var signs = ['pageRedirect', 'window.open', '.axd', 'iframe', 'Report'].filter(function (k) { return html.indexOf(k) >= 0; });
      var link = /html|text/i.test(res.headers.get('content-type') || '') ? linkInPage(html) : null;
      if (link) {
        var res2 = await getSame(link);
        var got2 = await asPdf(res2);
        if (got2.ok) return { pdf: await toBase64(got2.blob) };
        return { note: describe(res, got.blob, 'followed a link: ' + describe(res2, got2.blob)) };
      }
      return { note: describe(res, got.blob, signs.length ? 'holds ' + signs.join(', ') : 'no download link found') };
    } catch (err) { return { note: 'request failed: ' + String(err && err.message || err).slice(0, 80) }; }
  }
  async function offerToEcho(pkg, data, role, view) {
    var meta = role === 'order' ? null : pageMeta();
    if (meta && view === 'side') meta.view = 'side';
    // One after the other, as someone clicking the two buttons would.
    var rep = await validationReport(meta);
    var tree = meta ? await fieldSettings() : null;
    if (tree) { meta.fields = tree.fields; meta.fieldsPartner = tree.partner; meta.fieldsProcess = tree.process; }
    if (rep && rep.pdf) meta.validationPdf = rep.pdf;
    if (rep && rep.note) meta.validationNote = rep.note;
    return ask(2500, function (id) { GM_setValue(KEY_PKG, { id: id, name: pkg.name, data: data, meta: meta, role: role || '' }); });
  }
  // What this page says about the message: status, the link back, and (when
  // it was ticked in the list) the supplier's name from its row.
  function pageMeta() {
    var m = {};
    if (/\/MessageDetails\.aspx$/i.test(location.pathname)) m.url = location.href;
    var st = document.getElementById('cphContent_DataObjectLayer1_fldStatus_txtValue2');
    var txt = st ? String(st.value || st.textContent || '').trim() : '';
    if (txt) m.status = txt;
    // The text Transus shows with the status (the reason of a delivery
    // error). The part between quotes when there is one, else the sentence.
    var tip = document.getElementById('cphContent_tipStatus_lblText1');
    var why = tip ? String(tip.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (why) {
      var q = why.match(/['\u2018"\u201c](.+)['\u2019"\u201d]/);
      m.reason = (q ? q[1] : why).slice(0, 400);
    }
    var row = inBulkFrame ? GM_getValue(KEY_ROW, null) : null;
    if (row && row.supplier) m.supplier = row.supplier;
    return m;
  }
  // The status field is drawn a moment after the page; give it a little time.
  function statusReady() {
    return new Promise(function (resolve) {
      var n = 0;
      (function look() {
        if (document.getElementById('cphContent_DataObjectLayer1_fldStatus_txtValue2') || ++n > 12) return resolve();
        setTimeout(look, 250);
      })();
    });
  }
  function echoOpen() {
    return ask(1500, function (id) { GM_setValue(KEY_PING, id); });
  }

  // Automatic: an opened message goes to ECHO by itself. Only while ECHO is
  // open, and each message only once per tab. Nothing is downloaded or put
  // in the folder in that case.
  var autoTried = false;
  async function autoSend() {
    if (autoTried || !GM_getValue('echoAuto', false)) return;
    autoTried = true;
    var mid = new URLSearchParams(location.search).get('mid') || location.search;
    var seen = 'echoSent:' + mid;
    if (busy || sessionStorage.getItem(seen)) return;
    if (!(await echoOpen())) return;
    busy = true;
    var ab = document.querySelector('#' + OUR_CELL + ' .echo-send');
    var bz = ab ? busyOn(ab, 'Downloading the message') : null;
    try {
      var pkg = await fetchPackage();
      if (bz) bz.step('Handing it to ECHO');
      var ok = await offerToEcho(pkg, await toBase64(pkg.blob));
      if (ok) sessionStorage.setItem(seen, '1');
      if (bz) bz.off(LABEL);
      setLabel(ok ? '✓ In ECHO' : LABEL);
    } catch (e) { if (bz) bz.off(LABEL); setLabel(LABEL); }
    GM_deleteValue(KEY_PKG);
    busy = false;
    setTimeout(function () { setLabel(LABEL); }, 4000);
  }
  // Inside the list page's hidden frame: send this one message, then tell
  // the list page so it can go on to the next.
  var bulkDone = false;
  // ---------- Reprocess, only with the setting on ----------
  // Inside the list page's hidden frame, for one ticked message: the
  // portal's own Reprocess button, then Yes on the portal's own question,
  // and only when that question is the one about receiving the message
  // again. Each step is taken once; the frame may reload in between.
  var REPROC_BTN = 'cphSubMenu_btnReprocessMessage';
  var Q_YES = 'cphContent_Popup_Question1_btnYes', Q_TEXT = 'cphContent_Popup_Question1_lblQuestion';
  function reprocDone(ok, msg) {
    GM_setValue(KEY_ROW, { mode: 'reprocess', step: 'over' });
    window.parent.postMessage({ echoBulk: 'done', ok: ok, msg: msg || '' }, location.origin);
  }
  function reprocTick() {
    if (!inBulkFrame) return;
    var row = GM_getValue(KEY_ROW, null);
    if (!row || row.mode !== 'reprocess' || row.step === 'over') return;
    if (!GM_getValue('echoReprocess', false)) { reprocDone(false, 'Reprocess is switched off'); return; }
    var yes = document.getElementById(Q_YES);
    if (!row.step) {
      var btn = document.getElementById(REPROC_BTN);
      if (!btn) { if (document.getElementById(PORTAL_BTN)) reprocDone(false, 'no Reprocess button on the message'); return; }
      row.step = 'asked'; GM_setValue(KEY_ROW, row);
      btn.click();
      return;
    }
    if (row.step === 'asked') {
      if (!yes) return;
      var q = (document.getElementById(Q_TEXT) || {}).textContent || '';
      if (!/receive this message again/i.test(q)) { reprocDone(false, 'the portal asked something else'); return; }
      row.step = 'confirmed'; GM_setValue(KEY_ROW, row);
      yes.click();
      return;
    }
    if (row.step === 'confirmed' && !yes) reprocDone(true);
  }

  async function bulkSend() {
    if (bulkDone) return;
    var mode = GM_getValue(KEY_ROW, null);
    if (mode && mode.mode === 'reprocess') return;
    bulkDone = true;
    var ok = false;
    try {
      await statusReady();
      var pkg = await fetchPackage();
      var row = GM_getValue(KEY_ROW, null);
      if (row && row.mode === 'download') {
        // Hand the file to the list page: it saves it, this frame is gone in a moment.
        window.parent.postMessage({ echoBulk: 'done', ok: true, name: pkg.name, bytes: await pkg.blob.arrayBuffer() }, location.origin);
        return;
      }
      ok = await offerToEcho(pkg, await toBase64(pkg.blob), '', row && row.mode === 'side' ? 'side' : '');
    } catch (e) { /* reported as not ok */ }
    GM_deleteValue(KEY_PKG);
    window.parent.postMessage({ echoBulk: 'done', ok: ok }, location.origin);
  }

  // ---------- the order that belongs to a message, looked up in the Outbox ----------
  // ECHO asks with an order number. One open Transus tab answers: in a
  // hidden frame it searches the Outbox for that number, opens the order
  // and sends its package to ECHO's "Add the order".
  // What the lookup is doing, for the button in ECHO.
  function orderProgress(job, text) { GM_setValue(KEY_OPROG, { id: job.id, text: text }); }
  function orderAnswer(job, ok, msg) {
    GM_deleteValue(KEY_OPROG);
    GM_deleteValue(KEY_OJOB);
    GM_setValue(KEY_ORES, { id: job.id, ok: ok, msg: msg || '' });
    try { window.parent.postMessage({ echoOrder: 'done' }, location.origin); } catch (e) { /* frame already gone */ }
  }
  function colIndex(re) {
    var ths = document.querySelectorAll('#' + GRID + ' th');
    for (var i = 0; i < ths.length; i++) if (re.test(ths[i].textContent.trim())) return i;
    return -1;
  }
  function cellText(tr, i) {
    return i >= 0 && tr.cells[i] ? tr.cells[i].textContent.trim() : '';
  }
  var orderTimer = null;
  function orderTick() {
    var job = GM_getValue(KEY_OJOB, null);
    // Only the frame or tab the job was started in acts on it.
    if (!job || (job.where === 'tab' ? !inFindTab || window.name !== FIND_TAB : !inOrderFrame)) return;
    var what = job.mid ? 'message' : 'order';
    if (!isList) {
      // The message's own page: send its package, once.
      if (job.step !== 'fetch' || !document.getElementById(PORTAL_BTN)) return;
      // Only asked to open it: it is on screen now, this tab is a normal tab again.
      if (job.open) { window.name = ''; orderAnswer(job, true, ''); return; }
      job.step = 'sending'; GM_setValue(KEY_OJOB, job);
      orderProgress(job, 'Downloading the ' + what);
      fetchPackage().then(function (pkg) {
        return toBase64(pkg.blob).then(function (data) { return offerToEcho(pkg, data, job.role === '' ? '' : 'order'); });
      }).then(function (ok) {
        GM_deleteValue(KEY_PKG);
        orderAnswer(job, ok, ok ? '' : 'ECHO did not take the ' + what);
      }).catch(function () { GM_deleteValue(KEY_PKG); orderAnswer(job, false, 'Could not download the ' + what); });
      return;
    }
    if (job.step === 'search') {
      var box = document.getElementById('cphContent_fldSearch_txtSearch');
      var go = document.getElementById('cphContent_fldSearch_btnSearch');
      if (!box || !go) return;
      job.step = 'pick'; job.since = Date.now(); GM_setValue(KEY_OJOB, job);
      orderProgress(job, 'Searching the ' + ((job.boxes || [])[0] || 'list') + ' for ' + (job.mid ? 'message ' + job.mid : 'order ' + job.order));
      box.value = job.mid || job.order;
      go.click();
      return;
    }
    if (job.step === 'pick') {
      var iDoc = colIndex(/^Document ?(number|nummer)/i), iType = colIndex(/^(Message type|Berichttype|Type)/i);
      var iMid = colIndex(/^(Message ?ID|Bericht ?ID)/i);
      var rows = document.querySelectorAll('#' + GRID + ' tr'), hit = null;
      for (var i = 0; i < rows.length && !hit; i++) {
        if (rowIndex(rows[i]) === null) continue;
        if (job.mid) {
          // A message ID: the row whose Message ID is exactly that number.
          var cells = iMid >= 0 ? [rows[i].cells[iMid]] : Array.prototype.slice.call(rows[i].cells);
          if (cells.some(function (c) { return c && c.textContent.trim() === job.mid; })) hit = rows[i];
          continue;
        }
        if (cellText(rows[i], iDoc) !== job.order) continue;
        var type = cellText(rows[i], iType);
        if (/order/i.test(type) && !/resp|confirm|bevest|antwoord/i.test(type)) hit = rows[i];
      }
      if (hit) {
        job.step = 'fetch'; GM_setValue(KEY_OJOB, job);
        orderProgress(job, 'Opening the ' + what);
        hit.querySelector('td[onclick*="GridView1"]').click();
        return;
      }
      // Not there (yet): the list may still be loading the search result.
      clearTimeout(orderTimer);
      if (Date.now() - job.since > 12000) {
        // Not in this list: try the next one (a ticket does not always say which).
        if (job.boxes && job.boxes.length > 1) {
          job.boxes.shift(); job.step = 'search'; GM_setValue(KEY_OJOB, job);
          location.href = '/Messages/' + job.boxes[0] + '.aspx';
          return;
        }
        var miss = job.mid ? 'Message ' + job.mid + ' is not in the Inbox or Outbox (Transus keeps messages 90 days)'
          : 'No order ' + job.order + ' in the Outbox';
        orderAnswer(job, false, miss);
        if (job.where === 'tab') { window.name = ''; findNote(miss); }
      } else orderTimer = setTimeout(orderTick, 1000);
    }
  }
  function orderLookup(req) {
    var old = document.getElementById(ORDER_FRAME);
    if (old) old.remove();
    var boxes = req.boxes || ['Outbox'];
    GM_setValue(KEY_OJOB, { id: req.id, order: req.order ? String(req.order) : '', mid: req.mid || '', boxes: boxes,
      role: req.mid ? '' : 'order', step: 'search', where: 'frame' });
    var frame = document.createElement('iframe');
    frame.id = ORDER_FRAME; frame.name = ORDER_FRAME;
    frame.style.cssText = 'position:fixed;left:-9999px;width:1200px;height:700px;border:0;';
    frame.src = '/Messages/' + boxes[0] + '.aspx';
    orderProgress({ id: req.id }, 'Opening the ' + boxes[0]);
    function finish() { clearTimeout(timer); window.removeEventListener('message', onMessage); frame.remove(); }
    function onMessage(e) {
      if (e.origin === location.origin && e.source === frame.contentWindow && e.data && e.data.echoOrder === 'done') finish();
    }
    var timer = setTimeout(function () {
      var job = GM_getValue(KEY_OJOB, null);
      if (job && job.id === req.id) { GM_deleteValue(KEY_OJOB); GM_deleteValue(KEY_OPROG); GM_setValue(KEY_ORES, { id: req.id, ok: false, msg: 'Transus did not answer in time' }); }
      finish();
    }, 60000);
    window.addEventListener('message', onMessage);
    document.body.appendChild(frame);
  }
  if (window.top === window) {
    GM_addValueChangeListener(KEY_OREQ, function (name, oldVal, req, remote) {
      if (!remote || !req || !req.id || !req.order) return;
      // Several Transus tabs may be open: the first one to claim it answers.
      setTimeout(function () {
        if (GM_getValue(KEY_OCLAIM, '') === req.id) return;
        GM_setValue(KEY_OCLAIM, req.id);
        orderLookup(req);
      }, Math.floor(Math.random() * 400));
    });
  }

  // A short note at the top of the tab a ticket opened, when its message is not found.
  function findNote(text) {
    var n = document.createElement('div');
    n.id = 'echoFindNote';
    n.textContent = text;
    n.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:9999;padding:8px 14px;' +
      'font:11pt Calibri;color:#3C3C3E;background:#FFF4D6;border:1px solid #E0B84C;border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,.2);';
    document.body.appendChild(n);
  }

  // ---------- a support ticket: back to its message, or the message to ECHO ----------
  // The ticket only names the message ID ("Order-message with ID … sent to
  // …"), so the message is looked up by that ID in the Outbox and Inbox,
  // the one the subject points to first. Nothing on the ticket is touched.
  var TICKET_CELL = 'echoTicketCell';
  function ticketMessage() {
    var t = ((document.getElementById('lblTitle') || {}).textContent || '').replace(/\s+/g, ' ');
    var m = /\bID:?\s+(\d{5,12})\b/i.exec(t);
    if (!m) return null;
    return { mid: m[1], boxes: /\bsent to\b/i.test(t) ? ['Outbox', 'Inbox'] : ['Inbox', 'Outbox'] };
  }
  function ticketWait(id, btn, label, okText, bz) {
    var timer = setTimeout(function () { done(false, 'No answer from Transus after 70 s'); }, 70000), over = false;
    function done(ok, msg) {
      if (over) return;
      over = true; clearTimeout(timer);
      bz.off(ok ? okText : '\u2715 ' + msg);
      setTimeout(function () { btn.textContent = label; }, ok ? 4000 : 15000);
    }
    GM_addValueChangeListener(KEY_OPROG, function (name, oldVal, prog) {
      if (prog && prog.id === id && !over) bz.step(prog.text);
    });
    GM_addValueChangeListener(KEY_ORES, function (name, oldVal, res) {
      if (res && res.id === id) done(res.ok, res.msg || 'Not found');
    });
  }
  function addTicketButtons() {
    if (document.getElementById(TICKET_CELL)) return;
    var back = document.getElementById('cphSubMenu_btnBack_UpdatePanel1');
    var info = ticketMessage();
    if (!back || !info || !back.closest('td')) return;
    var cell = document.createElement('td');
    cell.id = TICKET_CELL;
    cell.style.cssText = 'padding-left:6px;vertical-align:middle;white-space:nowrap;';
    var mk = function (cls, text, title, primary) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.textContent = text; b.title = title;
      b.style.cssText = 'margin-right:5px;font-family:Calibri;font-size:11pt;line-height:18px;padding:2px 10px;border:1px solid #0668AF;' +
        'border-radius:4px;cursor:pointer;' + (primary ? 'color:#fff;background:#0668AF;' : 'color:#0668AF;background:#fff;');
      cell.appendChild(b);
      return b;
    };
    var OPEN = '↩ Open message ' + info.mid, SEND = LABEL;
    var open = mk('echo-ticket-open', OPEN, 'Opens message ' + info.mid + ' in a new tab: the helper finds it in the ' + info.boxes.join(' or ') + '.', false);
    var send = mk('echo-ticket-send', SEND, 'Sends message ' + info.mid + ' to the open ECHO tab, without leaving this ticket.', true);
    open.addEventListener('click', function () {
      if (open.disabled) return;
      var id = newId();
      GM_setValue(KEY_OJOB, { id: id, mid: info.mid, boxes: info.boxes.slice(), step: 'search', open: true, where: 'tab' });
      window.open('/Messages/' + info.boxes[0] + '.aspx', FIND_TAB);
      ticketWait(id, open, OPEN, '✓ Opened in the other tab', busyOn(open, 'Opening the ' + info.boxes[0]));
    });
    send.addEventListener('click', async function () {
      if (send.disabled) return;
      var bz = busyOn(send, 'Checking that ECHO is open');
      if (!(await echoOpen())) {
        bz.off('\u2715 Open ECHO in another tab first');
        setTimeout(function () { send.textContent = SEND; }, 6000);
        return;
      }
      var id = newId();
      ticketWait(id, send, SEND, '✓ In ECHO', bz);
      orderLookup({ id: id, mid: info.mid, boxes: info.boxes.slice() });
    });
    back.closest('td').parentNode.appendChild(cell);
  }

  async function send(view) {
    if (busy) return;
    view = view === 'side' ? 'side' : '';
    busy = true;
    var sbtn = document.querySelector('#' + OUR_CELL + (view ? ' .echo-side' : ' .echo-send'));
    var sLabel = sbtn ? sbtn.textContent : '';
    var bz = sbtn ? busyOn(sbtn, 'Downloading the message') : null;
    var stop = function () { if (bz) { bz.off(sLabel); bz = null; } };
    try {
      var dirOk = await dirReady();
      // Ask whether ECHO is open while the package downloads: with ECHO
      // closed the file is saved straight away, without a wait for an answer.
      var open = echoOpen();
      var pkg = await fetchPackage();
      if (bz) bz.step('Handing it to ECHO');
      var ok = (await open) && await offerToEcho(pkg, await toBase64(pkg.blob), '', view);
      GM_deleteValue(KEY_PKG);
      stop();
      if (ok) {
        setLabel('✓ In ECHO');
      } else {
        var inDir = false;
        if (dirOk) { try { await saveInDir(pkg); inDir = true; } catch (err) { /* fall back to a normal download */ } }
        if (!inDir) saveLocally(pkg);
        setLabel(inDir ? '✓ Saved in ' + saveDir.name : 'ECHO not open, downloaded');
      }
    } catch (e) {
      stop();
      GM_deleteValue(KEY_PKG);
      normalDownload();
      setLabel('Downloaded the normal way');
    }
    busy = false;
    setTimeout(function () { setLabel(LABEL); }, 4000);
  }

  // ---------- BigQuery query for an invoice ----------
  // Same rules as ECHO: {invoice} is the number, {invoices} a quoted list.
  function bqFill(tpl, nr) {
    var q = String(nr).replace(/[\\']/g, '\\$&');
    return tpl.replace(/\{invoices\}/g, "'" + q + "'").replace(/\{invoice\}/g, q);
  }
  function bqCopy(nr, btn) {
    var tpl = GM_getValue(KEY_BQ, '');
    var old = btn.textContent;
    if (!tpl) { btn.textContent = 'Set the query in ECHO, Settings'; setTimeout(function () { btn.textContent = old; }, 4000); return; }
    GM_setClipboard(bqFill(tpl, nr), 'text');
    btn.textContent = '✓ Copied'; setTimeout(function () { btn.textContent = old; }, 2500);
  }
  function isInvoiceType(t) { return /invoic|factuur|credit ?note|creditnota/i.test(t || ''); }
  // On a message page: the value next to a label, found by the label text,
  // since the field ids for these are not known.
  function fieldByLabel(re) {
    var els = document.querySelectorAll('#cphContent label, #cphContent span, #cphContent td');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.children.length || !re.test(el.textContent.trim())) continue;
      var row = el.closest('tr') || el.parentElement;
      var v = row && row.querySelector('input[type="text"], input:not([type]), textarea');
      var val = v ? String(v.value || '').trim() : '';
      if (!val && row) {
        var cells = row.querySelectorAll('td, span');
        for (var j = 0; j < cells.length; j++) {
          var t = cells[j].textContent.trim();
          if (cells[j] !== el && !cells[j].children.length && t && !re.test(t)) { val = t; break; }
        }
      }
      if (val) return val;
    }
    return '';
  }
  function addBqButton(cell) {
    if (document.getElementById('echoBqBtn') || !GM_getValue(KEY_BQ, '')) return;
    var type = fieldByLabel(/^(message ?type|berichttype|document ?type)\s*:?$/i) + ' ' + ((document.getElementById('lblTitle') || {}).textContent || '');
    if (!isInvoiceType(type)) return;
    var nr = fieldByLabel(/^(document ?number|documentnummer)\s*:?$/i);
    if (!nr) return;
    var b = document.createElement('button');
    b.id = 'echoBqBtn';
    b.type = 'button';
    b.textContent = 'BigQuery';
    b.title = 'Copies your BigQuery query with invoice number ' + nr + ' filled in. The query is set in ECHO, under Settings.';
    b.style.cssText = 'margin-left:6px;font-family:Calibri;font-size:11pt;line-height:20px;padding:5px 10px;' +
      'color:#0668AF;background:#fff;border:1px solid #0668AF;border-radius:4px;cursor:pointer;';
    b.addEventListener('click', function () { bqCopy(nr, b); });
    cell.appendChild(b);
  }

  function addButton() {
    var existing = document.getElementById(OUR_CELL);
    if (existing) { if (!inBulkFrame && !inOrderFrame) addBqButton(existing); return; }
    var menuCell = document.getElementById(MENU_CELL);
    if (!menuCell || !document.getElementById(PORTAL_BTN)) return;

    var cell = document.createElement('td');
    cell.id = OUR_CELL;
    cell.style.cssText = 'padding-right:5px;vertical-align:bottom;white-space:nowrap;';
    if (GM_getValue('echoHidden', false)) cell.style.display = 'none';
    var b = document.createElement('button');
    b.className = 'echo-send';
    b.type = 'button';
    b.textContent = LABEL;
    b.title = 'Opens this message in the open ECHO tab. If ECHO is not open, it is downloaded. (Alt+E). Alt+Shift+F: choose the folder for those downloads. More settings: in ECHO, under Settings.';
    b.style.cssText = 'font-family:Calibri;font-size:11pt;line-height:20px;padding:5px 10px;' +
      'color:#fff;background:#0668AF;border:1px solid #0668AF;border-radius:4px;cursor:pointer;';
    b.addEventListener('click', function () { send(); });

    cell.appendChild(b);
    // The same message, opened in ECHO's Side by side tab instead of Compare.
    var sb = b.cloneNode(false);
    sb.className = 'echo-side';
    sb.textContent = '⇉ Side by side';
    sb.title = 'Opens this message in ECHO\'s Side by side tab: the original and bol\'s output next to each other.';
    sb.style.marginLeft = '5px';
    sb.style.color = '#0668AF'; sb.style.background = '#fff';
    sb.addEventListener('click', function () { send('side'); });
    cell.appendChild(sb);
    menuCell.parentNode.insertBefore(cell, menuCell);
    if (!inBulkFrame && !inOrderFrame) addBqButton(cell);
    if (inBulkFrame) bulkSend(); else if (!inOrderFrame) autoSend();
  }

  // ---------- Inbox and Outbox: tick several messages, send them in one go ----------
  // The list has no download of its own, so each ticked row is opened in a
  // hidden frame (the same request as clicking the row) and sent from there,
  // one after the other.
  var GRID = 'cphContent_GridView1';
  var GRID_TARGET = 'ctl00$cphContent$GridView1';
  var BAR = 'echoBulkBar';
  var bulkRunning = false;

  function rowIndex(tr) {
    var td = tr.querySelector('td[onclick*="GridView1"]');
    var m = td && /GridView1','(\d+)'\)/.exec(td.getAttribute('onclick') || '');
    return m ? m[1] : null;
  }
  // A row Transus marks as failed: its red cross icon (as in the portal's
  // other message lists) or an error status written out.
  function rowFailed(tr) {
    var imgs = tr.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var t = (imgs[i].getAttribute('src') || '') + ' ' + (imgs[i].getAttribute('title') || '') + ' ' + (imgs[i].getAttribute('alt') || '');
      if (/cross|_red|error|fail/i.test(t)) return true;
    }
    for (var j = 0; j < tr.cells.length; j++) {
      if (/^(delivery error|error|failed|not delivered|afleverfout|fout|niet afgeleverd)$/i.test(tr.cells[j].textContent.trim())) return true;
    }
    return false;
  }
  function failedBoxes() {
    return Array.prototype.slice.call(document.querySelectorAll('#' + GRID + ' .echo-pick')).filter(function (b) {
      return !b.checked && rowFailed(b.closest('tr'));
    });
  }
  function picked() {
    return Array.prototype.slice.call(document.querySelectorAll('#' + GRID + ' .echo-pick:checked'));
  }
  function showBar(text) {
    // While a run is going its button shows the progress; a tick does not reset it.
    if (bulkRunning && !text) return;
    var bar = document.getElementById(BAR);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = BAR;
      bar.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:9999;font-family:Calibri;font-size:11pt;';
      var b = document.createElement('button');
      b.type = 'button';
      b.style.cssText = 'padding:7px 14px;color:#fff;background:#0668AF;border:1px solid #0668AF;border-radius:4px;' +
        'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);font:inherit;';
      b.addEventListener('click', function () { bulkRun('echo'); });
      bar.appendChild(b);
      var d = b.cloneNode(false);
      d.className = 'echo-bulk-dl';
      d.style.marginLeft = '8px';
      d.style.color = '#0668AF'; d.style.background = '#fff';
      d.addEventListener('click', function () { bulkRun('download'); });
      bar.appendChild(d);
      var fb = d.cloneNode(false);
      fb.className = 'echo-bulk-failed';
      fb.title = 'Ticks every message on this page that Transus marks with an error. Search for a supplier first to get all of theirs.';
      fb.addEventListener('click', function () { failedBoxes().forEach(function (x) { x.checked = true; }); showBar(); });
      bar.appendChild(fb);
      var sd = d.cloneNode(false);
      sd.className = 'echo-bulk-side';
      sd.title = 'Opens the ticked messages next to each other in ECHO\'s Side by side tab (four columns at most).';
      sd.addEventListener('click', function () { bulkRun('side'); });
      bar.appendChild(sd);
      var rp = d.cloneNode(false);
      rp.className = 'echo-bulk-reproc';
      rp.style.color = '#B45309'; rp.style.borderColor = '#B45309';
      rp.title = 'Asks Transus to process and receive the ticked messages with an error again. You confirm the list first. Switch it on or off in ECHO, under Settings.';
      rp.addEventListener('click', function () { bulkRun('reprocess'); });
      bar.appendChild(rp);
      document.body.appendChild(bar);
    }
    var n = picked().length, nf = text ? 0 : failedBoxes().length;
    bar.style.display = (n || nf || text) && !GM_getValue('echoHideTicks', false) ? '' : 'none';
    var fb = bar.querySelector('.echo-bulk-failed'), fbLabel = '☑ Tick the ' + nf + ' with an error';
    if (fb.textContent !== fbLabel) fb.textContent = fbLabel;
    var fbShow = nf ? '' : 'none';
    if (fb.style.display !== fbShow) fb.style.display = fbShow;
    // The send button only once something is ticked.
    var sendShow = n || text ? '' : 'none';
    if (bar.firstChild.style.display !== sendShow) bar.firstChild.style.display = sendShow;
    var label = text || ('➜ Send ' + n + ' to ECHO');
    // Only touch the page when the text changes: every change wakes the watcher below.
    if (bar.firstChild.textContent !== label) bar.firstChild.textContent = label;
    var dl = bar.querySelector('.echo-bulk-dl'), dlLabel = '↓ Download ' + n;
    if (dl.textContent !== dlLabel) dl.textContent = dlLabel;
    var dlShow = text || !n ? 'none' : '';
    if (dl.style.display !== dlShow) dl.style.display = dlShow;
    var sd = bar.querySelector('.echo-bulk-side'), sdLabel = '⇉ Side by side';
    if (sd.textContent !== sdLabel) sd.textContent = sdLabel;
    if (sd.style.display !== dlShow) sd.style.display = dlShow;
    // Reprocess: only with the setting on, in the Inbox, for ticked messages with an error.
    var rp = bar.querySelector('.echo-bulk-reproc'), ne = reprocRows().length, rpLabel = '\u21bb Reprocess ' + ne;
    if (rp.textContent !== rpLabel) rp.textContent = rpLabel;
    var rpShow = text || !ne ? 'none' : '';
    if (rp.style.display !== rpShow) rp.style.display = rpShow;
  }
  var REPROC_MAX = 25;
  function reprocRows() {
    if (!GM_getValue('echoReprocess', false) || !/\/Inbox\.aspx$/i.test(location.pathname)) return [];
    return picked().filter(function (b) { return rowFailed(b.closest('tr')); });
  }
  function decorateList() {
    var hidden = GM_getValue('echoHideTicks', false);
    var rows = document.querySelectorAll('#' + GRID + ' tr');
    // The BigQuery buttons are only for someone who set a query in ECHO.
    var bqOn = !!GM_getValue(KEY_BQ, '');
    var ti = colIndex(/^(message ?type|berichttype)$/i), di = colIndex(/^(document ?number|documentnummer)$/i);
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      if (rowIndex(tr) === null) continue;
      var box = tr.querySelector('.echo-pick');
      if (!box) {
        box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'echo-pick';
        box.title = 'Tick to send this message to ECHO or download it';
        box.style.cssText = 'margin:0 6px 0 2px;vertical-align:middle;cursor:pointer;';
        // The row itself opens the message on a click; the tick box must not.
        box.addEventListener('click', function (e) { e.stopPropagation(); showBar(); });
        tr.cells[0].insertBefore(box, tr.cells[0].firstChild);
      }
      box.style.display = hidden ? 'none' : '';
      // A small BigQuery button next to an invoice's document number.
      if (bqOn && di >= 0 && isInvoiceType(cellText(tr, ti)) && !tr.querySelector('.echo-bq')) {
        var nr = cellText(tr, di);
        if (nr) {
          var bq = document.createElement('button');
          bq.type = 'button';
          bq.className = 'echo-bq';
          bq.textContent = 'BQ';
          bq.title = 'Copy your BigQuery query for invoice ' + nr + ' (set in ECHO, under Settings)';
          bq.style.cssText = 'margin-left:6px;padding:0 5px;font:9pt Calibri;color:#0668AF;background:#fff;' +
            'border:1px solid #0668AF;border-radius:3px;cursor:pointer;vertical-align:middle;';
          bq.addEventListener('click', (function (n, btn) { return function (e) { e.stopPropagation(); bqCopy(n, btn); }; })(nr, bq));
          tr.cells[di].appendChild(bq);
        }
      }
    }
    if (!bulkRunning) showBar();
  }
  function fetchRowInFrame(index) {
    return new Promise(function (resolve) {
      var frame = document.createElement('iframe');
      frame.name = BULK_FRAME;
      frame.style.cssText = 'position:fixed;left:-9999px;width:900px;height:600px;border:0;';
      var form = document.createElement('form');
      form.method = 'post';
      form.action = document.forms[0].action;
      form.target = BULK_FRAME;
      form.style.display = 'none';
      var field = function (k, v) {
        var h = document.createElement('input');
        h.type = 'hidden'; h.name = k; h.value = v;
        form.appendChild(h);
      };
      new FormData(document.forms[0]).forEach(function (v, k) {
        if (typeof v === 'string' && k !== '__ASYNCPOST' && k !== '__EVENTTARGET' && k !== '__EVENTARGUMENT') field(k, v);
      });
      field('__EVENTTARGET', GRID_TARGET);
      field('__EVENTARGUMENT', index);
      function finish(ok) {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        frame.remove(); form.remove();
        resolve(ok);
      }
      function onMessage(e) {
        if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data || e.data.echoBulk !== 'done') return;
        if (e.data.bytes) saveLocally({ blob: new Blob([e.data.bytes], { type: 'application/zip' }), name: e.data.name });
        finish(!!e.data.ok);
      }
      var timer = setTimeout(function () { finish(false); }, 45000);
      window.addEventListener('message', onMessage);
      document.body.appendChild(frame);
      document.body.appendChild(form);
      form.submit();
    });
  }
  async function bulkRun(mode) {
    if (bulkRunning) return;
    var dl = mode === 'download', rp = mode === 'reprocess';
    var boxes = rp ? reprocRows() : picked();
    if (!boxes.length) return;
    if (rp) {
      // The person sees exactly what is asked of Transus, and says yes first.
      var iT = colIndex(/^(Message type|Berichttype|Type)/i), iD = colIndex(/^Document ?(number|nummer)/i), iS = colIndex(/^(Sender|Afzender)/i);
      var over = boxes.length - REPROC_MAX;
      if (over > 0) boxes = boxes.slice(0, REPROC_MAX);
      var lines = boxes.map(function (b) { var tr = b.closest('tr'); return '- ' + [cellText(tr, iT), cellText(tr, iD), cellText(tr, iS)].filter(Boolean).join(' \u00b7 '); });
      // Typing the number is the confirmation: a stray click or Enter cannot start it.
      var typed = window.prompt('Reprocess ' + boxes.length + ' message' + (boxes.length === 1 ? '' : 's') + ' in Transus?\n\n' + lines.join('\n') +
        '\n\nTransus processes and receives each of them again.' + (over > 0 ? '\n(' + REPROC_MAX + ' at most per run: ' + over + ' more stay ticked.)' : '') +
        '\n\nType ' + boxes.length + ' to go ahead.', '');
      if (typed === null) return;
      if (typed.trim() !== String(boxes.length)) {
        bulkRunning = true;
        showBar('\u2715 Nothing reprocessed: the number did not match');
        setTimeout(function () { bulkRunning = false; showBar(); }, 5000);
        return;
      }
    }
    bulkRunning = true;
    var sent = 0, failed = 0;
    showBar(' ');
    var bar = document.getElementById(BAR), bz = busyOn(bar.firstChild, dl || rp ? 'Starting' : 'Checking that ECHO is open');
    if (!dl && !rp && !(await echoOpen())) {
      bz.off('');
      showBar('\u2715 Open ECHO in another tab first');
    } else {
      // Row numbers are read up front: the portal may redraw the list meanwhile.
      var iSupplier = colIndex(/^(Sender|Recipient|Afzender|Ontvanger)/i);
      var rows = boxes.map(function (b) { var tr = b.closest('tr'); return { box: b, index: rowIndex(tr), supplier: cellText(tr, iSupplier) }; });
      for (var i = 0; i < rows.length; i++) {
        bz.step((rp ? 'Reprocessing ' : dl ? 'Downloading ' : 'Sending ') + (i + 1) + ' of ' + rows.length);
        GM_setValue(KEY_ROW, { supplier: rows[i].supplier, mode: rp ? 'reprocess' : dl ? 'download' : mode === 'side' ? 'side' : 'echo' });
        if (await fetchRowInFrame(rows[i].index)) { sent++; rows[i].box.checked = false; } else failed++;
      }
      GM_deleteValue(KEY_ROW);
      bz.off('');
      showBar((sent ? '✓ ' : '\u2715 ') + sent + (rp ? ' asked to reprocess' : dl ? ' downloaded' : ' in ECHO') + (failed ? ', ' + failed + ' failed' : ''));
    }
    setTimeout(function () { bulkRunning = false; showBar(); }, 5000);
  }

  // The portal draws its button bar and its list after load and sometimes
  // redraws them, so keep watching and put our parts back when they are gone.
  var refresh = isTicket ? addTicketButtons : inOrderFrame ? orderTick : (isList ? decorateList : addButton);
  if (inFindTab) { var normal = refresh; refresh = function () { orderTick(); normal(); }; }
  // A reprocess in the hidden frame may end on any portal page: follow it there too.
  if (inBulkFrame) { var plain = refresh; refresh = function () { reprocTick(); if (!isList) plain(); }; }
  if (isList && window.top !== window && !inOrderFrame && !inBulkFrame) return;
  new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true });
  refresh();

  function applyHidden() {
    var c = document.getElementById(OUR_CELL);
    if (c) c.style.display = GM_getValue('echoHidden', false) ? 'none' : '';
    if (isList) decorateList();
  }
  GM_addValueChangeListener('echoHidden', applyHidden);
  GM_addValueChangeListener('echoHideTicks', applyHidden);
  GM_addValueChangeListener('echoReprocess', applyHidden);
  // A query set or cleared in ECHO: the BigQuery buttons come or go.
  GM_addValueChangeListener(KEY_BQ, function () {
    if (!GM_getValue(KEY_BQ, '')) Array.prototype.forEach.call(document.querySelectorAll('.echo-bq, #echoBqBtn'), function (b) { b.remove(); });
    refresh();
  });

  document.addEventListener('keydown', function (e) {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    var k = (e.key || '').toLowerCase();
    if (k === 'e' && !e.shiftKey && !isList) { e.preventDefault(); send(); }
    if (k === 'f' && e.shiftKey && !isList) { e.preventDefault(); pickDir(); }
  });
})();

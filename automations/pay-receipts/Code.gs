/**
 * Regal Spritz PH · Gmail payment receipts → RS OS (step 4, Dec 21, 2026)
 *
 * Runs on the SHOP Gmail (regalspritz2024@gmail.com) every 10 minutes.
 * Finds new emails with a picture / PDF attached, reads any order number (RS10381) in the subject or text,
 * and sends each attachment to RS OS (Supabase pay_inbox through pay_inbox_add). RS OS then attaches it to the
 * order's Team activity, or puts it in Orders → Payment conf → "Needs matching". Nothing is ever marked paid.
 *
 * Setup (once): Project Settings → Script properties → add
 *   INBOX_KEY   = app_settings.payinbox_key from Supabase (keep it secret, never put it in this file)
 * (The public database key is read from os.regalspritz.com/api/config, so nothing else to paste.)
 * Then run setup() once and tap Allow.
 */
var SB_URL = 'https://juxtihdvwlyqusdtdokq.supabase.co';
var QUERY = 'in:inbox has:attachment newer_than:3d -from:me';
var LABEL = 'RS Receipt';
// Not buyers: our own replies (Gmail search works per thread, so -from:me is not enough), GCash statements, Airwallex news.
var SKIP = /^regalspritz2024@gmail\.com$|^noreply-transhistory@gcash\.com$|[@.]airwallex\.com$/;
var MIN_BYTES = 10 * 1024, MAX_BYTES = 6 * 1024 * 1024;

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'checkReceipts') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkReceipts').timeBased().everyMinutes(10).create();
  checkReceipts();
}

function checkReceipts() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('INBOX_KEY');
  if (!key) throw new Error('Add INBOX_KEY in Project Settings → Script properties first.');
  var anon = JSON.parse(UrlFetchApp.fetch('https://os.regalspritz.com/api/config').getContentText()).anonKey;
  var done = JSON.parse(props.getProperty('DONE') || '{}');
  var label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  var threads = GmailApp.search(QUERY, 0, 30);
  threads.forEach(function (th) {
    th.getMessages().forEach(function (m) {
      var mid = m.getId();
      if (done[mid]) return;
      var from = m.getFrom(), em = (from.match(/<([^>]+)>/) || [null, from])[1].trim().toLowerCase();
      if (SKIP.test(em)) { done[mid] = Date.now(); return; }
      var name = from.replace(/<[^>]+>/, '').replace(/"/g, '').trim();
      var subj = m.getSubject() || '', body = m.getPlainBody() || '';
      var refs = [], re = /RS\s*-?#?\s*(\d{4,6})/gi, x, txt = subj + '\n' + body.slice(0, 5000);
      while ((x = re.exec(txt))) { var r = 'RS' + x[1]; if (refs.indexOf(r) < 0) refs.push(r); }
      var items = [];
      m.getAttachments({ includeInlineImages: true, includeAttachments: true }).forEach(function (a, i) {
        var mime = a.getContentType() || '', size = a.getSize();
        if (!/^image\/|pdf/i.test(mime) || size < MIN_BYTES || size > MAX_BYTES) return;
        items.push({ id: mid + '-' + i, mail_at: m.getDate().toISOString(), from_email: em, from_name: name, subject: subj,
          snippet: body.replace(/\s+/g, ' ').slice(0, 300), refs: refs, fname: a.getName(), mime: mime,
          data: Utilities.base64Encode(a.getBytes()) });
      });
      for (var k = 0; k < items.length; k += 3) {
        var res = UrlFetchApp.fetch(SB_URL + '/rest/v1/rpc/pay_inbox_add', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          headers: { apikey: anon, Authorization: 'Bearer ' + anon },
          payload: JSON.stringify({ p_secret: key, p: { items: items.slice(k, k + 3) } }) });
        if (res.getResponseCode() >= 300) throw new Error('RS OS refused (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 200));
      }
      done[mid] = Date.now();
      if (items.length) th.addLabel(label);
    });
  });
  var cut = Date.now() - 5 * 864e5;   // forget ids older than the 3-day search window
  Object.keys(done).forEach(function (id) { if (done[id] < cut) delete done[id]; });
  props.setProperty('DONE', JSON.stringify(done));
}

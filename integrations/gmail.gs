/**
 * EduCRM email bridge. It runs inside one Gmail account, for free.
 * It touches only mail sent to youraddress+educrm@gmail.com. Your other mail is never sent anywhere.
 *
 * Use a separate Gmail account for the demo if you can.
 */
const APP_URL = 'https://educrm.tanmayrahangdale11.workers.dev';

function secret_() {
  const s = PropertiesService.getScriptProperties().getProperty('EMAIL_SCRIPT_SECRET');
  if (!s) throw new Error('Add EMAIL_SCRIPT_SECRET in Project Settings, Script properties');
  return s;
}
function sign_(text) {
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(text, secret_(), Utilities.Charset.UTF_8));
}
function alias_() {
  const me = Session.getEffectiveUser().getEmail().split('@');
  return me[0] + '+educrm@' + me[1];
}

/** EduCRM calls this to send an email. */
function doPost(e) {
  let ok = false;
  try {
    const d = JSON.parse(e.postData.contents);
    const fresh = Math.abs(Date.now() - Number(d.ts)) < 5 * 60 * 1000;
    if (fresh && d.sig === sign_(d.ts + '\n' + d.to + '\n' + d.body)) {
      GmailApp.sendEmail(d.to, 'Your college enquiry', d.body, { name: 'EduCRM Admissions', replyTo: alias_() });
      ok = true;
    }
  } catch (err) {
    console.error(err);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: ok })).setMimeType(ContentService.MimeType.JSON);
}

/** Runs every minute and passes new student emails to EduCRM. EduCRM ignores repeats. */
function checkMail() {
  const props = PropertiesService.getScriptProperties();
  const since = Number(props.getProperty('LAST') || Date.now() - 10 * 60 * 1000);
  const me = Session.getEffectiveUser().getEmail().toLowerCase();
  const started = Date.now();
  GmailApp.search('to:' + alias_() + ' newer_than:1d', 0, 20).forEach(function (thread) {
    thread.getMessages().forEach(function (m) {
      if (m.getDate().getTime() < since) return;
      if (m.getTo().toLowerCase().indexOf('+educrm@') < 0) return;
      const from = m.getFrom();
      const email = (from.match(/<([^>]+)>/) || [null, from])[1].trim().toLowerCase();
      if (email === me) return;
      const name = from.indexOf('<') > 0 ? from.split('<')[0].replace(/"/g, '').trim() : '';
      const text = m.getPlainBody().split(/\r?\nOn .{5,200}wrote:/s)[0].split(/\r?\n>/)[0].trim().slice(0, 3000);
      const raw = JSON.stringify({ id: m.getId(), email: email, name: name, body: text || m.getSubject() });
      const ts = String(Date.now());
      const r = UrlFetchApp.fetch(APP_URL + '/api/hooks/email', {
        method: 'post', contentType: 'application/json', payload: raw, muteHttpExceptions: true,
        headers: { 'x-gateway-ts': ts, 'x-gateway-signature': sign_('email\n' + ts + '\n' + raw) },
      });
      if (r.getResponseCode() !== 200) throw new Error('EduCRM answered ' + r.getResponseCode());
    });
  });
  // Look back two extra minutes next time, because mail can arrive late.
  props.setProperty('LAST', String(started - 2 * 60 * 1000));
}

/** Run this once by hand. It asks for permission and starts the one-minute check. */
function start() {
  secret_();
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkMail').timeBased().everyMinutes(1).create();
  checkMail();
  console.log('Ready. Students can write to ' + alias_());
}

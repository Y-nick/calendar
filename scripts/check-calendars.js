// Checks the calendar addresses in .env and reports what goes wrong, without
// printing the secret part of any address.
// Usage (from the repo folder): node scripts\check-calendars.js   or   npm run check
// Runs on Node.js 13.14: no ?. or ??, built-in modules plus ical.js.
'use strict';

var fs = require('fs');
var path = require('path');
var url = require('url');
var icalFeed = require('../lib/ical-feed');

var ENV_FILE = path.join(__dirname, '..', '.env');

function hostOf(address) {
  var u = url.parse(address);
  return (u.protocol || '?') + '//' + (u.hostname || '?') + '/...';
}

function hint(message) {
  var m = String(message);
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return 'The server name could not be found: check the address for typos, and that the laptop is online.';
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|timed out/.test(m)) return 'Could not connect: check the internet connection or a firewall/antivirus blocking Node.js.';
  if (/CERT|certificate|self signed|issuer/i.test(m)) return 'Secure connection failed: check the laptop\'s date and time are correct (Control Panel > Date and Time).';
  if (/HTTP 404/.test(m)) return 'The calendar link was not found: copy the share link again (iCloud: make sure Public Calendar is still on).';
  if (/HTTP 400/.test(m)) return 'The server rejected the address itself: usually a typo in the long code (capital I vs small l, O vs 0, a missing letter). Copy-paste the link instead of typing it.';
  if (/HTTP 40[13]/.test(m)) return 'Access refused: the link is not public/secret, or has been reset. Copy it again.';
  if (/must start with/.test(m)) return 'The address should start with https:// or webcal://. Check for stray characters or a line break inside it.';
  if (/VCALENDAR|parse|Unexpected|invalid/i.test(m)) return 'The link returned something that is not a calendar file (e.g. a web page). Copy the iCal/share link, not the calendar\'s web address.';
  return '';
}

console.log('Node.js ' + process.version + ', laptop time ' + new Date().toString());

var text;
try {
  text = fs.readFileSync(ENV_FILE, 'utf8');
} catch (e) {
  console.log('PROBLEM: no .env file in ' + path.dirname(ENV_FILE) + '. Create it: copy .env.example .env');
  process.exit(1);
}
if (text.charCodeAt(0) === 0xFEFF) {
  console.log('note: .env starts with a byte-order mark (Notepad "UTF-8"); that is handled.');
  text = text.slice(1);
}

var lines = text.split(/\r?\n/);
var urlLines = [];
var problems = 0;
lines.forEach(function (raw, i) {
  var line = raw.trim();
  if (!line || line.charAt(0) === '#') return;
  if (/^ICAL_URL\s*=/.test(line)) {
    urlLines.push({ n: i + 1, value: line.slice(line.indexOf('=') + 1).trim() });
  } else {
    problems++;
    console.log('PROBLEM: line ' + (i + 1) + ' is not a note (#) and does not start with ICAL_URL=.' +
      ' If it is the rest of an address, join it onto the ICAL_URL line (one line, no breaks).');
  }
  if (raw.indexOf('\r') !== -1) {
    problems++;
    console.log('PROBLEM: line ' + (i + 1) + ' contains a stray line-break character. Retype that line.');
  }
});

if (!urlLines.length) {
  console.log('PROBLEM: no ICAL_URL= line found, so the app shows sample events.');
  process.exit(1);
}
if (urlLines.length > 1) {
  problems++;
  console.log('PROBLEM: ' + urlLines.length + ' ICAL_URL= lines (lines ' +
    urlLines.map(function (u) { return u.n; }).join(', ') + '). Only the last one is used.' +
    ' Put every address on ONE ICAL_URL line, separated by commas.');
}

var value = urlLines[urlLines.length - 1].value;
if (value.length >= 2 && (value.charAt(0) === '"' || value.charAt(0) === "'") &&
    value.charAt(value.length - 1) === value.charAt(0)) {
  value = value.slice(1, -1);
}
var addresses = icalFeed.parseAddresses(value);
console.log('Found ' + addresses.length + ' calendar address(es) on line ' + urlLines[urlLines.length - 1].n + '.');
addresses.forEach(function (a, i) {
  var n = 'calendar ' + (i + 1);
  if (/\s/.test(a)) {
    problems++;
    console.log('PROBLEM: ' + n + ' contains a space. Remove spaces inside the address.');
  }
  if (/[^\x21-\x7e]/.test(a)) {
    problems++;
    console.log('PROBLEM: ' + n + ' contains a non-keyboard character (e.g. a curly quote or "..."). Copy-paste it again.');
  }
  // Describe the shape of the address without showing the secret code.
  var u = url.parse(a);
  var parts = String(u.pathname || '').split('/');
  var code = parts[parts.length - 1] || '';
  var shape = parts.slice(0, -1).join('/') + '/<code: ' + code.length + ' characters>';
  if (u.search) shape += ' plus "' + u.search.charAt(0) + '..." (' + u.search.length + ' characters)';
  console.log('  ' + n + ' path: ' + shape);
  if (/icloud\.com$/i.test(u.hostname || '')) {
    if (!/^\/published\/2\//.test(u.pathname || '')) {
      problems++;
      console.log('PROBLEM: ' + n + ' is iCloud but its path does not start with /published/2/. Copy the Public Calendar link again.');
    }
    if (/[^A-Za-z0-9_-]/.test(code)) {
      problems++;
      console.log('PROBLEM: ' + n + ' code contains characters iCloud codes never have (only letters, digits, - and _).');
    }
    if (u.search || u.hash) {
      problems++;
      console.log('PROBLEM: ' + n + ' has extra text after the code (? or #). Remove it.');
    }
  }
});

// Never print the secret code, even if the server echoes it back.
function redact(text, address) {
  var u = url.parse(address);
  var out = String(text || '');
  String(u.path || '').split(/[\/?&=]/).forEach(function (piece) {
    if (piece.length >= 12) out = out.split(piece).join('<code>');
  });
  return out;
}

var BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 6.2; Win64; x64; rv:115.0) Gecko/20100101 Firefox/115.0',
  'Accept': 'text/calendar,text/html,application/xhtml+xml,*/*;q=0.8'
};

var failed = 0;
function check(i) {
  if (i >= addresses.length) {
    console.log('');
    if (failed || problems) {
      console.log('Done: ' + failed + ' calendar(s) failed, ' + problems + ' problem(s) in .env.');
      process.exit(1);
    }
    console.log('Done: all calendars OK. Restart the app (close the server window, run scripts\\start-calendar.bat).');
    return;
  }
  var address = addresses[i];
  var label = 'Calendar ' + (i + 1) + ' (' + hostOf(address) + ')';
  var started = Date.now();
  console.log('');
  console.log(label + ': downloading...');
  icalFeed.fetchText(address, function (err, body) {
    var secs = ((Date.now() - started) / 1000).toFixed(1) + ' s';
    if (err) {
      console.log('  FAILED after ' + secs + ': ' + err.message);
      if (err.detail) console.log('  server said: ' + redact(err.detail, address));
      if (!/^HTTP /.test(err.message)) {
        failed++;
        var h0 = hint(err.message);
        if (h0) console.log('  -> ' + h0);
        return check(i + 1);
      }
      // Try once more the way a browser asks, in case the server dislikes our request.
      console.log('  trying again as a browser would...');
      return icalFeed.fetchText(address, function (err2, body2) {
        if (err2) {
          failed++;
          console.log('  FAILED again: ' + err2.message);
          if (err2.detail && err2.detail !== err.detail) console.log('  server said: ' + redact(err2.detail, address));
          var h = hint(err2.message);
          if (h) console.log('  -> ' + h);
          return check(i + 1);
        }
        console.log('  that worked (' + body2.length + ' characters): the app needs its request changed.' +
          ' Tell Claude "browser retry worked".');
        failed++;
        check(i + 1);
      }, undefined, { headers: BROWSER_HEADERS });
    }
    console.log('  downloaded ' + body.length + ' characters in ' + secs);
    if (body.indexOf('BEGIN:VCALENDAR') === -1) {
      failed++;
      console.log('  FAILED: this is not a calendar file (starts with: ' +
        JSON.stringify(body.slice(0, 40)) + ')');
      console.log('  -> ' + hint('VCALENDAR'));
      return check(i + 1);
    }
    try {
      var events = icalFeed.parseIcal(body);
      console.log('  OK: ' + events.length + ' events from this week through the next 12 months');
      if (!events.length) console.log('  (0 events: the calendar is empty, or all its events are in the past)');
    } catch (e) {
      failed++;
      console.log('  FAILED to read the calendar: ' + e.message);
    }
    check(i + 1);
  });
}
check(0);

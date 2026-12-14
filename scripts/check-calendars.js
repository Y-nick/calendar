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
  if (/\s/.test(a)) {
    problems++;
    console.log('PROBLEM: calendar ' + (i + 1) + ' contains a space. Remove spaces inside the address.');
  }
});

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
      failed++;
      console.log('  FAILED after ' + secs + ': ' + err.message);
      var h = hint(err.message);
      if (h) console.log('  -> ' + h);
      return check(i + 1);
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

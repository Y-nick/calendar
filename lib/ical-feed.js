// Google Calendar (iCal) feed: download and turn into the events.json shape.
// Runs on Node.js 13.14+ using built-in modules plus ical.js 1.x.
'use strict';

var http = require('http');
var https = require('https');
var url = require('url');
var ICAL = require('ical.js');

var MAX_REDIRECTS = 5;
var TIMEOUT_MS = 30000;
var MAX_BYTES = 20 * 1024 * 1024;
var MAX_OCCURRENCES = 50000; // per recurring event, guards against runaway rules

// ---- addresses ----

// ICAL_URL may hold several addresses separated by commas (spaces allowed).
// Returns them as a list in order; a leading webcal:// (iCloud share links)
// becomes https://.
function parseAddresses(value) {
  return String(value || '').split(',').map(function (s) {
    return s.trim().replace(/^webcal:\/\//i, 'https://');
  }).filter(function (s) {
    return s !== '';
  });
}

// ---- download ----

// Calls back with the response body as text. Error messages never contain the
// URL (it holds the secret calendar address).
// options.headers replaces the default request headers (used by the checker).
function fetchText(address, callback, redirectsLeft, options) {
  if (redirectsLeft === undefined) redirectsLeft = MAX_REDIRECTS;
  options = options || {};
  var done = false;
  function finish(err, text) {
    if (done) return;
    done = true;
    callback(err, text);
  }

  var opts = url.parse(String(address));
  var client = opts.protocol === 'https:' ? https : opts.protocol === 'http:' ? http : null;
  if (!client || !opts.hostname) return finish(new Error('ICAL_URL must start with https:// or http://'));

  // Some calendar servers refuse requests without a User-Agent.
  opts.headers = options.headers || {
    'User-Agent': 'wall-calendar/1.0 (Node.js)',
    'Accept': 'text/calendar, text/plain, */*'
  };
  var req = client.get(opts, function (res) {
    var status = res.statusCode;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (redirectsLeft <= 0) return finish(new Error('too many redirects'));
      return fetchText(url.resolve(address, res.headers.location), finish, redirectsLeft - 1, options);
    }
    if (status !== 200) {
      // Keep the start of the error page: servers often say what is wrong.
      var errChunks = [];
      var errSize = 0;
      res.on('data', function (chunk) {
        if (errSize < 2000) errChunks.push(chunk);
        errSize += chunk.length;
      });
      res.on('end', function () {
        var err = new Error('HTTP ' + status);
        err.detail = Buffer.concat(errChunks).toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 300);
        finish(err);
      });
      res.on('error', function () {
        finish(new Error('HTTP ' + status));
      });
      return;
    }
    var chunks = [];
    var size = 0;
    res.on('data', function (chunk) {
      size += chunk.length;
      if (size > MAX_BYTES) {
        req.abort();
        return finish(new Error('response too large'));
      }
      chunks.push(chunk);
    });
    res.on('end', function () {
      finish(null, Buffer.concat(chunks).toString('utf8'));
    });
    res.on('error', function (err) {
      finish(err);
    });
  });
  req.setTimeout(TIMEOUT_MS, function () {
    req.abort();
    finish(new Error('timed out after ' + TIMEOUT_MS / 1000 + ' s'));
  });
  req.on('error', function (err) {
    finish(err);
  });
}

// ---- date helpers (local time) ----

function pad(n) {
  return (n < 10 ? '0' : '') + n;
}

function formatDate(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function formatDateTime(d) {
  return formatDate(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

// Window shown by the page: Monday of this week (local midnight) up to the
// same day 12 months later.
function defaultWindow(now) {
  var dow = (now.getDay() + 6) % 7; // Mon=0 .. Sun=6
  var start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
  var end = new Date(start.getFullYear(), start.getMonth() + 12, start.getDate());
  return { start: start, end: end };
}

// ICAL.Time -> JS Date. All-day (DATE) values become local midnight of that
// calendar day; timed values are converted from their zone (TZID, UTC or
// floating) to an absolute instant.
function toDate(t) {
  if (t.isDate) return new Date(t.year, t.month - 1, t.day);
  return t.toJSDate();
}

// ---- parse ----

// Parses iCal text and returns events overlapping [win.start, win.end) as
// [{ title, start, end, allDay }], sorted by start. Times are local ISO
// strings without offset ("2026-12-15T09:30:00"); all-day values are dates
// ("2026-12-20") with an exclusive end, as in sample-events.json.
function parseIcal(text, win) {
  if (!win) win = defaultWindow(new Date());
  var root = new ICAL.Component(ICAL.parse(text));

  // Register the feed's own time zones before any date value is read, so
  // TZID times convert correctly.
  root.getAllSubcomponents('vtimezone').forEach(function (tz) {
    ICAL.TimezoneService.register(tz);
  });

  var vevents = root.getAllSubcomponents('vevent');
  var masters = {};
  var list = [];
  var exceptions = [];

  vevents.forEach(function (comp) {
    if (comp.hasProperty('recurrence-id')) {
      exceptions.push(comp);
    } else {
      var ev = new ICAL.Event(comp);
      masters[ev.uid] = ev;
      list.push(ev);
    }
  });
  exceptions.forEach(function (comp) {
    var ex = new ICAL.Event(comp);
    var master = masters[ex.uid];
    if (master && master.isRecurring()) {
      master.relateException(ex);
    } else {
      list.push(ex); // moved single instance without its series: show as is
    }
  });

  var out = [];

  function add(item, start, end) {
    if (!start) return;
    var status = item.component.getFirstPropertyValue('status');
    if (status && String(status).toUpperCase() === 'CANCELLED') return;

    var allDay = start.isDate;
    var startDate = toDate(start);
    var endDate = end ? toDate(end) : startDate;
    if (allDay && endDate <= startDate) {
      endDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1);
    }
    if (endDate < startDate) endDate = startDate;

    var overlaps = endDate > startDate
      ? startDate < win.end && endDate > win.start
      : startDate < win.end && startDate >= win.start;
    if (!overlaps) return;

    out.push({
      title: item.summary || '(no title)',
      start: allDay ? formatDate(startDate) : formatDateTime(startDate),
      end: allDay ? formatDate(endDate) : formatDateTime(endDate),
      allDay: allDay
    });
  }

  list.forEach(function (ev) {
    if (!ev.startDate) return;
    if (!ev.isRecurring()) {
      add(ev, ev.startDate, ev.endDate);
      return;
    }
    var it = ev.iterator();
    var next;
    var count = 0;
    while ((next = it.next())) {
      if (++count > MAX_OCCURRENCES) {
        console.error('Recurring event stopped after ' + MAX_OCCURRENCES + ' occurrences');
        break;
      }
      if (toDate(next) >= win.end) break;
      var details = ev.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate);
    }
  });

  out.sort(function (a, b) {
    if (a.start < b.start) return -1;
    if (a.start > b.start) return 1;
    return a.allDay === b.allDay ? 0 : a.allDay ? -1 : 1;
  });
  return out;
}

module.exports = {
  parseAddresses: parseAddresses,
  fetchText: fetchText,
  parseIcal: parseIcal,
  defaultWindow: defaultWindow
};

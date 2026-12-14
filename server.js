// Wall calendar server: serves public/, GET /events.json and GET /config.json.
// Runs on Node.js 13.14+ using built-in modules plus ical.js 1.x.
'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var icalFeed = require('./lib/ical-feed');

var PORT = parseInt(process.env.PORT, 10) || 8080;
var PUBLIC_DIR = path.join(__dirname, 'public');
var SAMPLE_FILE = path.join(__dirname, 'sample-events.json');
var CONFIG_FILE = path.join(__dirname, 'config.json');
var CONFIG_EXAMPLE_FILE = path.join(__dirname, 'config.example.json');
var ENV_FILE = path.join(__dirname, '.env');
var FEED_INTERVAL_MS = 10 * 60 * 1000;

// The sample file is written as if "today" were this date. When serving, every
// event is shifted so that this date lands on the real today. Events written
// inside the 4 weeks starting Monday of that week are then wrapped into the 4
// displayed weeks (Monday of this week + 28 days), so the sample always shows an
// event today and events in every displayed week. Later events (for the
// Upcoming view) keep their distance from today, so they stay far out.
var SAMPLE_TODAY = '2026-12-13';
var WINDOW_DAYS = 28;

var MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// ---- date helpers (local time, date-only arithmetic) ----

function pad(n) {
  return (n < 10 ? '0' : '') + n;
}

function parseDate(s) {
  // "YYYY-MM-DD" -> local Date at midnight
  var p = s.slice(0, 10).split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function formatDate(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function daysBetween(a, b) {
  // whole days from a to b (DST-safe via UTC)
  var ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  var ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86400000);
}

function startOfWeek(d) {
  // Monday of the week containing d
  var dow = (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
  return addDays(d, -dow);
}

function shiftValue(value, days) {
  // Shifts "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM:SS" by whole days, keeping time.
  return formatDate(addDays(parseDate(value), days)) + value.slice(10);
}

function shiftSampleEvents(events, now) {
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var windowStart = startOfWeek(today);
  var sampleToday = parseDate(SAMPLE_TODAY);
  var sampleWindowStart = startOfWeek(sampleToday);
  var shift = daysBetween(sampleToday, today);

  return events.map(function (ev) {
    var total = shift;
    var sampleOffset = daysBetween(sampleWindowStart, parseDate(ev.start));
    if (sampleOffset >= 0 && sampleOffset < WINDOW_DAYS) {
      var start = addDays(parseDate(ev.start), shift);
      var offset = daysBetween(windowStart, start);
      var wrapped = ((offset % WINDOW_DAYS) + WINDOW_DAYS) % WINDOW_DAYS;
      total = shift + (wrapped - offset);
    }
    return {
      title: ev.title,
      start: shiftValue(ev.start, total),
      end: shiftValue(ev.end, total),
      allDay: !!ev.allDay,
      calendar: ev.calendar || 1
    };
  });
}

// ---- .env ----
// Simple KEY=value lines; blank lines and # comments are ignored, optional
// surrounding quotes are removed. A variable already set in the environment wins.
function readEnvFile(file) {
  var env = {};
  var text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return env;
  }
  text = text.replace(/^\uFEFF/, ''); // Notepad may save a byte-order mark
  text.split(/\r?\n/).forEach(function (line) {
    line = line.trim();
    if (!line || line.charAt(0) === '#') return;
    var eq = line.indexOf('=');
    if (eq < 1) return;
    var key = line.slice(0, eq).trim();
    var value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value.charAt(0) === '"' || value.charAt(0) === "'") &&
        value.charAt(value.length - 1) === value.charAt(0)) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  });
  return env;
}

var ICAL_URL = process.env.ICAL_URL || readEnvFile(ENV_FILE).ICAL_URL || '';
var ADDRESSES = icalFeed.parseAddresses(ICAL_URL);

// ---- events source ----
// With ICAL_URL: one or more calendar feeds (comma-separated), each downloaded
// at startup and every 10 minutes and cached in memory. Every calendar keeps
// its own last good data, so one failing download doesn't hide the others.
// Without it: sample-events.json, so development works offline.
// Calendar N (1 = first address) has its events in feedEvents[N - 1], or null
// until its first successful download.
var feedEvents = ADDRESSES.map(function () { return null; });
// Last error per calendar (null when its last download worked), shown on
// screen until the first calendar has loaded.
var feedErrors = ADDRESSES.map(function () { return null; });

function refreshCalendar(index) {
  var number = index + 1;
  icalFeed.fetchText(ADDRESSES[index], function (err, text) {
    var events;
    if (!err) {
      try {
        events = icalFeed.parseIcal(text);
      } catch (e) {
        err = e;
      }
    }
    if (err) {
      feedErrors[index] = err.message;
      console.error('Calendar ' + number + ' fetch failed: ' + err.message);
      return;
    }
    feedErrors[index] = null;
    events.forEach(function (ev) { ev.calendar = number; });
    feedEvents[index] = events;
    console.log('Calendar ' + number + ' updated: ' + events.length + ' events');
  });
}

function refreshFeed() {
  ADDRESSES.forEach(function (address, index) {
    refreshCalendar(index);
  });
}

// All loaded calendars merged and sorted by start (all-day first on ties).
function mergedFeedEvents() {
  var all = [];
  var loaded = false;
  feedEvents.forEach(function (list) {
    if (!list) return;
    loaded = true;
    all = all.concat(list);
  });
  if (!loaded) return null;
  return all.sort(function (a, b) {
    if (a.start < b.start) return -1;
    if (a.start > b.start) return 1;
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.calendar - b.calendar;
  });
}

function loadEvents(callback) {
  if (ADDRESSES.length) {
    var merged = mergedFeedEvents();
    if (!merged) {
      var reasons = [];
      feedErrors.forEach(function (msg, i) {
        if (msg) reasons.push('Calendar ' + (i + 1) + ': ' + msg);
      });
      var notLoaded = new Error(reasons.length
        ? 'Calendar download failed. ' + reasons.join('; ')
        : 'Loading calendar...');
      notLoaded.status = 503;
      return callback(notLoaded);
    }
    return callback(null, merged);
  }
  fs.readFile(SAMPLE_FILE, 'utf8', function (err, text) {
    if (err) return callback(err);
    var events;
    try {
      events = JSON.parse(text);
    } catch (e) {
      return callback(e);
    }
    callback(null, shiftSampleEvents(events, new Date()));
  });
}

// ---- settings ----
// config.json (git-ignored, edited by hand) if present, else config.example.json.
// Invalid JSON is logged and the example is used instead, so a typo never
// breaks the display. The page merges whatever it gets over its own defaults.
function readJsonFile(file, callback) {
  fs.readFile(file, 'utf8', function (err, text) {
    if (err) return callback(err);
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return callback(e);
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return callback(new Error('expected a JSON object'));
    }
    callback(null, data);
  });
}

function loadConfig(callback) {
  readJsonFile(CONFIG_FILE, function (err, config) {
    if (!err) return callback(null, config);
    if (err.code !== 'ENOENT') {
      console.error('Ignoring config.json (' + err.message + '); using config.example.json');
    }
    readJsonFile(CONFIG_EXAMPLE_FILE, function (err2, example) {
      if (err2) {
        console.error('Could not read config.example.json (' + err2.message + '); using built-in defaults');
        return callback(null, {});
      }
      callback(null, example);
    });
  });
}

// ---- HTTP ----

function send(res, status, type, body) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-cache'
  });
  res.end(body);
}

function serveEvents(res) {
  loadEvents(function (err, events) {
    if (err) {
      if (err.status === 503) {
        // Calendar not loaded yet (or every download failed): the page shows
        // this message and retries soon.
        return send(res, 503, MIME_TYPES['.json'], JSON.stringify({ error: err.message }));
      }
      console.error('Failed to load events:', err.message);
      return send(res, 500, MIME_TYPES['.json'], JSON.stringify({ error: 'Failed to load events' }));
    }
    send(res, 200, MIME_TYPES['.json'], JSON.stringify(events));
  });
}

function serveConfig(res) {
  loadConfig(function (err, config) {
    send(res, 200, MIME_TYPES['.json'], JSON.stringify(config));
  });
}

function serveStatic(urlPath, res) {
  var rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch (e) {
    return send(res, 400, 'text/plain', 'Bad request');
  }
  if (rel === '/') rel = '/index.html';
  var filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (filePath.indexOf(PUBLIC_DIR + path.sep) !== 0) {
    return send(res, 403, 'text/plain', 'Forbidden');
  }
  fs.readFile(filePath, function (err, data) {
    if (err) return send(res, 404, 'text/plain', 'Not found');
    var type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    send(res, 200, type, data);
  });
}

var server = http.createServer(function (req, res) {
  var urlPath = req.url.split('?')[0];
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'text/plain', 'Method not allowed');
  }
  if (urlPath === '/events.json') return serveEvents(res);
  if (urlPath === '/config.json') return serveConfig(res);
  serveStatic(urlPath, res);
});

server.listen(PORT, function () {
  console.log('Wall calendar running at http://localhost:' + PORT);
  if (ADDRESSES.length) {
    console.log('Events: ' + ADDRESSES.length + (ADDRESSES.length === 1 ? ' calendar feed' : ' calendar feeds') +
      ' (ICAL_URL), refreshed every 10 minutes');
    refreshFeed();
    setInterval(refreshFeed, FEED_INTERVAL_MS);
  } else {
    console.log('Events: sample-events.json (set ICAL_URL in .env to use your calendar)');
  }
});

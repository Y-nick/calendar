// Parses test/fixture.ics and test/fixture2.ics with the same code the server
// uses and checks the result, and checks how ICAL_URL is split into addresses.
// Run with `npm test` (try different zones, e.g. TZ=Europe/London).
// Timed events are compared as absolute instants, so the check passes in any
// time zone; the printed output shows the local times the page would get.
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');
var icalFeed = require('../lib/ical-feed');

var text = fs.readFileSync(path.join(__dirname, 'fixture.ics'), 'utf8');

// Fixed window: Monday 2026-12-07 (local) through 12 months later.
var win = icalFeed.defaultWindow(new Date(2026, 11, 13, 12, 0, 0));
assert.strictEqual(win.start.getTime(), new Date(2026, 11, 7).getTime());
assert.strictEqual(win.end.getTime(), new Date(2027, 11, 7).getTime());

var events = icalFeed.parseIcal(text, win);

console.log('TZ=' + (process.env.TZ || '(system)') + '  ' + events.length + ' events');
events.forEach(function (ev) {
  console.log('  ' + ev.start + '  ' + ev.end + (ev.allDay ? '  all-day ' : '  ') + ev.title);
});

// All-day: exact date strings. Timed: UTC instant of the local start/end.
// Not listed: the past event, the one more than 12 months out, the cancelled one.
var expected = [
  { title: 'Football practice', start: '2026-12-08T22:00:00Z', end: '2026-12-08T23:30:00Z' },
  { title: 'Dentist', start: '2026-12-10T14:30:00Z', end: '2026-12-10T15:30:00Z' },
  { title: 'Bins day (no DTEND)', start: '2026-12-10', end: '2026-12-11', allDay: true },
  { title: "Grandma's birthday", start: '2026-12-13', end: '2026-12-14', allDay: true },
  { title: 'Football practice (moved)', start: '2026-12-16T23:00:00Z', end: '2026-12-17T00:30:00Z' },
  // 2026-12-22 is an EXDATE
  { title: 'Ski trip', start: '2026-12-28', end: '2027-01-02', allDay: true },
  { title: 'Football practice', start: '2026-12-29T22:00:00Z', end: '2026-12-29T23:30:00Z' },
  { title: 'Football practice', start: '2027-01-05T22:00:00Z', end: '2027-01-05T23:30:00Z' },
  { title: 'Football practice', start: '2027-01-12T22:00:00Z', end: '2027-01-12T23:30:00Z' },
  { title: 'Football practice', start: '2027-01-19T22:00:00Z', end: '2027-01-19T23:30:00Z' },
  { title: 'Football practice', start: '2027-01-26T22:00:00Z', end: '2027-01-26T23:30:00Z' },
  { title: 'Anniversary', start: '2027-03-04', end: '2027-03-05', allDay: true },
  { title: 'Concert', start: '2027-06-12T23:30:00Z', end: '2027-06-13T02:00:00Z' }, // EDT (-4)
  { title: 'Summer holiday', start: '2027-07-15', end: '2027-08-01', allDay: true }
];

function instant(local) {
  // "YYYY-MM-DDTHH:MM:SS" without offset is read as local time.
  return new Date(local).toISOString().replace('.000Z', 'Z');
}

var localPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;
var actual = events.map(function (ev) {
  if (ev.allDay) {
    return { title: ev.title, start: ev.start, end: ev.end, allDay: true };
  }
  assert.ok(localPattern.test(ev.start) && localPattern.test(ev.end), 'local time format: ' + ev.start);
  return { title: ev.title, start: instant(ev.start), end: instant(ev.end) };
});

// Compare as sets (the order of same-day events depends on the time zone).
function byKey(a, b) {
  var ka = a.start + a.title;
  var kb = b.start + b.title;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}
assert.deepStrictEqual(actual.slice().sort(byKey), expected.slice().sort(byKey));

// Output is sorted by start (string order of local values).
for (var i = 1; i < events.length; i++) {
  assert.ok(events[i - 1].start <= events[i].start, 'sorted');
}

console.log('OK: fixture parsed as expected');

// ICAL_URL with several addresses: commas, spaces, webcal://.
var parse = icalFeed.parseAddresses;
var g = 'https://calendar.google.com/calendar/ical/x%40group.calendar.google.com/private-y/basic.ics';
assert.deepStrictEqual(parse(g), [g]);
assert.deepStrictEqual(parse(''), []);
assert.deepStrictEqual(parse(undefined), []);
assert.deepStrictEqual(parse(' , ,'), []);
assert.deepStrictEqual(parse('http://a/1.ics,http://b/2.ics'), ['http://a/1.ics', 'http://b/2.ics']);
assert.deepStrictEqual(parse('  ' + g + ' ,  webcal://p01-caldav.icloud.com/published/2/abc ,, '),
  [g, 'https://p01-caldav.icloud.com/published/2/abc']);
assert.deepStrictEqual(parse('WebCal://example.com/a.ics'), ['https://example.com/a.ics']);
// Only a leading webcal:// is changed.
assert.deepStrictEqual(parse('https://example.com/webcal://x'), ['https://example.com/webcal://x']);
console.log('OK: ICAL_URL addresses parsed as expected');

// Second (iCloud-style) calendar, used for the two-calendar end-to-end check.
var second = icalFeed.parseIcal(fs.readFileSync(path.join(__dirname, 'fixture2.ics'), 'utf8'), win);
assert.deepStrictEqual(second.map(function (ev) {
  return ev.allDay ? [ev.title, ev.start, ev.end] : [ev.title, instant(ev.start), instant(ev.end)];
}), [
  ['Swimming lesson', '2026-12-14T16:00:00Z', '2026-12-14T17:00:00Z'],
  ['Scout camp', '2026-12-17', '2026-12-19'],
  ['Vet appointment', '2027-01-08T10:00:00Z', '2027-01-08T10:30:00Z']
]);
console.log('OK: fixture2 parsed as expected');

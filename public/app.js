// Wall calendar front end: rotating week views, a Today view and an Upcoming view.
// Plain JS for Chrome/Edge 109 and Firefox 115. No frameworks, no build step.
(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  // ?seconds=N overrides how long every view is shown (handy for testing).
  var SECONDS_OVERRIDE = Number(params.get('seconds')) > 0 ? Number(params.get('seconds')) : 0;
  var FADE_MS = 600; // keep in sync with .view transition in style.css
  var REFRESH_MS = 5 * 60 * 1000;
  var QUIET_CHECK_MS = 30 * 1000;
  var MAX_WEEKS = 12;

  // Built-in defaults; /config.json is merged over these so missing keys work.
  var DEFAULTS = {
    weeks: 4,
    secondsPerWeek: 20,
    secondsToday: 15,
    secondsUpcoming: 15,
    upcomingCount: 5,
    fontScale: 1.0,
    theme: 'dark',
    accentColor: '#4f9cf9',
    // Colour of calendar 1, 2, ... (order of the addresses in .env).
    calendarColors: ['#4f9cf9', '#f59e0b', '#3fb950', '#e5534b', '#a371f7', '#39c5cf'],
    quietHours: { start: '23:00', end: '06:00' }
  };

  var config = mergeConfig({});
  var events = [];
  var multiCalendar = false; // events come from 2+ calendars: colour by calendar
  var views = [];
  var viewIndex = 0;
  var rotateTimer = null;
  var paused = false;

  // ---- settings ----

  function num(value, fallback, min, max) {
    var n = Number(value);
    if (value === null || value === '' || isNaN(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function validColor(c) {
    return typeof c === 'string' && !!window.CSS && CSS.supports('color', c);
  }

  // Each entry is checked on its own; an invalid one falls back to the
  // default colour for that position.
  function mergeColors(list) {
    var defaults = DEFAULTS.calendarColors;
    if (!Array.isArray(list) || !list.length) return defaults.slice();
    return list.map(function (c, i) {
      return validColor(c) ? c : defaults[i % defaults.length];
    });
  }

  function mergeConfig(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var quiet = raw.quietHours && typeof raw.quietHours === 'object' ? raw.quietHours : {};
    var accent = String(raw.accentColor || DEFAULTS.accentColor);
    return {
      weeks: Math.round(num(raw.weeks, DEFAULTS.weeks, 1, MAX_WEEKS)),
      secondsPerWeek: num(raw.secondsPerWeek, DEFAULTS.secondsPerWeek, 1, 86400),
      secondsToday: num(raw.secondsToday, DEFAULTS.secondsToday, 0, 86400),
      secondsUpcoming: num(raw.secondsUpcoming, DEFAULTS.secondsUpcoming, 0, 86400),
      upcomingCount: Math.round(num(raw.upcomingCount, DEFAULTS.upcomingCount, 1, 20)),
      fontScale: num(raw.fontScale, DEFAULTS.fontScale, 0.5, 3),
      theme: raw.theme === 'light' ? 'light' : 'dark',
      accentColor: window.CSS && CSS.supports('color', accent) ? accent : DEFAULTS.accentColor,
      calendarColors: mergeColors(raw.calendarColors),
      quietHours: {
        start: quiet.start != null ? String(quiet.start) : DEFAULTS.quietHours.start,
        end: quiet.end != null ? String(quiet.end) : DEFAULTS.quietHours.end
      }
    };
  }

  function loadConfig() {
    return fetch('/config.json', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (raw) {
        config = mergeConfig(raw);
      })
      .catch(function () {
        // Keep the last good settings (or the defaults).
      })
      .then(applyConfig);
  }

  function applyConfig() {
    var root = document.documentElement;
    root.style.setProperty('--font-scale', String(config.fontScale));
    root.style.setProperty('--accent', config.accentColor);
    document.body.classList.toggle('theme-light', config.theme === 'light');
    colorCache = {};

    var current = views[viewIndex];
    views = buildViews();
    // Stay on the same view if it still exists, else go back to the start.
    viewIndex = 0;
    if (current) {
      for (var i = 0; i < views.length; i++) {
        if (views[i].key === current.key) viewIndex = i;
      }
    }
    updateQuiet();
  }

  function minutesOf(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
    if (!m || +m[1] > 24 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }

  // True when now is inside quietHours; ranges may cross midnight (23:00–06:00).
  function isQuiet(now) {
    var start = minutesOf(config.quietHours.start);
    var end = minutesOf(config.quietHours.end);
    if (start === null || end === null || start === end) return false;
    var t = now.getHours() * 60 + now.getMinutes();
    return start < end ? (t >= start && t < end) : (t >= start || t < end);
  }

  function updateQuiet() {
    document.getElementById('quiet').classList.toggle('on', isQuiet(new Date()));
  }

  // ---- views ----
  // The rotation cycles through this list: one view per week, then Today,
  // then Upcoming.
  // A view with seconds 0 is skipped by the rotation (but reachable by key).
  function weekTitle(i) {
    if (i === 0) return 'This week';
    if (i === 1) return 'Next week';
    return 'In ' + i + ' weeks';
  }

  function buildViews() {
    var list = [];
    for (var i = 0; i < config.weeks; i++) {
      (function (offset) {
        list.push({
          key: 'week' + offset,
          type: 'week',
          seconds: SECONDS_OVERRIDE || config.secondsPerWeek,
          render: function () { renderWeek(offset, weekTitle(offset)); }
        });
      })(i);
    }
    list.push({
      key: 'today',
      type: 'today',
      seconds: config.secondsToday > 0 ? (SECONDS_OVERRIDE || config.secondsToday) : 0,
      render: renderToday
    });
    list.push({
      key: 'upcoming',
      type: 'upcoming',
      seconds: config.secondsUpcoming > 0 ? (SECONDS_OVERRIDE || config.secondsUpcoming) : 0,
      render: renderUpcoming
    });
    return list;
  }

  function viewIndexOf(key) {
    for (var i = 0; i < views.length; i++) {
      if (views[i].key === key) return i;
    }
    return 0;
  }

  // ---- date helpers (local time) ----

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }

  function startOfWeek(d) {
    var dow = (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
    return addDays(startOfDay(d), -dow);
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
  }

  function parseLocal(s) {
    // "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM[:SS]" as local time
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (!m) return new Date(NaN);
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }

  function fmtTime(d) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function fmtDay(d, opts) {
    return d.toLocaleDateString([], opts);
  }

  // ---- events ----

  function normalize(list) {
    return list.map(function (ev) {
      return {
        title: ev.title,
        allDay: !!ev.allDay,
        start: parseLocal(ev.start),
        end: parseLocal(ev.end || ev.start),
        calendar: Math.max(1, Math.round(Number(ev.calendar)) || 1)
      };
    }).filter(function (ev) {
      return !isNaN(ev.start.getTime());
    });
  }

  // End used for overlap tests: a missing or empty all-day end means one day.
  function effectiveEnd(ev) {
    return ev.end > ev.start ? ev.end : (ev.allDay ? addDays(ev.start, 1) : ev.start);
  }

  // Events touching [dayStart, dayStart + 1 day). All-day end is exclusive.
  function eventsForDay(day) {
    var next = addDays(day, 1);
    return events.filter(function (ev) {
      var end = effectiveEnd(ev);
      if (end.getTime() === ev.start.getTime()) return ev.start >= day && ev.start < next;
      return ev.start < next && end > day;
    }).sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.start - b.start;
    });
  }

  // The next `count` events that haven't ended yet (ongoing ones included),
  // in start order, however far away they are.
  function upcomingEvents(now, count) {
    return events.filter(function (ev) {
      var end = effectiveEnd(ev);
      return end > now || (end.getTime() === ev.start.getTime() && ev.start >= now);
    }).sort(function (a, b) {
      if (a.start - b.start) return a.start - b.start;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return 0;
    }).slice(0, count);
  }

  // Until events have loaded once (e.g. the calendar is still downloading
  // right after start-up), retry every few seconds instead of waiting for the
  // regular refresh.
  var RETRY_MS = 10 * 1000;
  var eventsLoaded = false;
  var retryTimer = null;

  function loadEvents() {
    return fetch('/events.json', { cache: 'no-store' })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (body) {
          if (!res.ok) {
            throw new Error(body && body.error ? body.error : 'HTTP ' + res.status);
          }
          return body;
        });
      })
      .then(function (list) {
        events = normalize(list || []);
        multiCalendar = events.some(function (ev) { return ev.calendar !== events[0].calendar; });
        var first = !eventsLoaded;
        eventsLoaded = true;
        setStatus('');
        if (first) showCurrentView();
      })
      .catch(function (err) {
        // Keep showing the last good data.
        setStatus(eventsLoaded
          ? 'Could not update events (' + err.message + ')'
          : err.message);
        if (!eventsLoaded && !retryTimer) {
          retryTimer = setTimeout(function () {
            retryTimer = null;
            loadEvents();
          }, RETRY_MS);
        }
      });
  }

  function setStatus(text) {
    var el = document.getElementById('status');
    el.textContent = text;
    el.hidden = !text;
  }

  // ---- calendar colours ----
  // With 2+ calendars, each event gets class "by-calendar" and inline CSS
  // variables: --cal (the calendar's colour: timed events' left bar, all-day
  // background), plus text, time and bar colours for all-day events, chosen
  // from the colour's brightness so the text stays readable.

  var colorCanvas = document.createElement('canvas').getContext('2d');
  var colorCache = {};

  // Any CSS colour -> [r, g, b] (0-255), via the canvas colour parser.
  function rgbOf(color) {
    colorCanvas.fillStyle = '#000';
    colorCanvas.fillStyle = color;
    var v = colorCanvas.fillStyle; // "#rrggbb" or "rgba(r, g, b, a)"
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
    if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
    m = /(\d+)\D+(\d+)\D+(\d+)/.exec(v);
    return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
  }

  // WCAG relative luminance (0 = black, 1 = white).
  function luminance(rgb) {
    var c = rgb.map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function mix(rgb, other, amount) {
    return 'rgb(' + rgb.map(function (v, i) {
      return Math.round(v + (other[i] - v) * amount);
    }).join(', ') + ')';
  }

  function calendarStyle(number) {
    var list = config.calendarColors;
    var color = list[(number - 1) % list.length];
    if (colorCache[color]) return colorCache[color];
    var rgb = rgbOf(color);
    var lum = luminance(rgb);
    // White text if it contrasts better than near-black text (#111).
    var light = (1.05 / (lum + 0.05)) >= ((lum + 0.05) / 0.0556);
    var style = {
      color: color,
      text: light ? '#ffffff' : '#111111',
      time: light ? 'rgba(255, 255, 255, 0.85)' : 'rgba(17, 17, 17, 0.75)',
      line: light ? mix(rgb, [255, 255, 255], 0.45) : mix(rgb, [0, 0, 0], 0.3)
    };
    colorCache[color] = style;
    return style;
  }

  function applyCalendarColor(box, ev) {
    if (!multiCalendar) return;
    var style = calendarStyle(ev.calendar);
    box.classList.add('by-calendar');
    box.style.setProperty('--cal', style.color);
    box.style.setProperty('--cal-text', style.text);
    box.style.setProperty('--cal-time', style.time);
    box.style.setProperty('--cal-line', style.line);
  }

  // ---- rendering ----

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderEvent(ev, day) {
    var next = addDays(day, 1);
    var box = el('div', 'event' + (ev.allDay ? ' all-day' : ''));
    applyCalendarColor(box, ev);
    var timeText = '';

    if (ev.allDay) {
      var lastDay = addDays(ev.end, -1);
      var multi = ev.end - ev.start > 86400000 * 1.5;
      if (ev.start < day) box.classList.add('continues-before');
      if (ev.end > next) box.classList.add('continues-after');
      if (multi) {
        // Short weekday range ("Fri – Mon") fits a narrow column; fall back to
        // dates for spans longer than a week.
        var fmt = ev.end - ev.start <= 86400000 * 7.5
          ? { weekday: 'short' }
          : { day: 'numeric', month: 'short' };
        timeText = fmtDay(ev.start, fmt) + ' – ' + fmtDay(lastDay, fmt);
      }
    } else {
      var startsToday = ev.start >= day;
      var endsToday = ev.end <= next;
      if (startsToday && endsToday) timeText = fmtTime(ev.start);
      else if (startsToday) timeText = fmtTime(ev.start) + ' →';
      else if (endsToday) timeText = '→ ' + fmtTime(ev.end);
      else timeText = 'All day';
    }

    if (timeText) box.appendChild(el('div', 'event-time', timeText));
    box.appendChild(el('div', 'event-title', ev.title));
    return box;
  }

  // Titles normally wrap only between words. If a single word is wider than
  // its box, shrink that title a little so the word fits; only if it still
  // doesn't fit at 75 % is it broken mid-word (overflow-wrap in style.css).
  function fitLongWords(container) {
    var titles = container.querySelectorAll('.event-title');
    for (var i = 0; i < titles.length; i++) {
      var t = titles[i];
      t.style.fontSize = '';
      t.style.overflowWrap = 'normal';
      var base = parseFloat(getComputedStyle(t).fontSize);
      var size = base;
      while (t.scrollWidth > t.clientWidth + 1 && size > base * 0.76) {
        size -= base * 0.05;
        t.style.fontSize = size + 'px';
      }
      t.style.overflowWrap = '';
    }
  }

  // Hide events that don't fit and show "+N more" instead.
  function fitEvents(list) {
    var hidden = 0;
    var more = null;
    while (list.scrollHeight > list.clientHeight + 1 && list.querySelector('.event')) {
      var items = list.querySelectorAll('.event');
      list.removeChild(items[items.length - 1]);
      hidden++;
      if (!more) {
        more = el('div', 'more-events');
        list.appendChild(more);
      }
      more.textContent = '+' + hidden + ' more';
    }
  }

  function renderWeek(weekOffset, title) {
    var today = startOfDay(new Date());
    var monday = addDays(startOfWeek(today), weekOffset * 7);
    var sunday = addDays(monday, 6);

    document.getElementById('view-title').textContent = title;
    document.getElementById('view-subtitle').textContent =
      fmtDay(monday, { day: 'numeric', month: 'long' }) + ' – ' +
      fmtDay(sunday, { day: 'numeric', month: 'long', year: 'numeric' });

    showSection('week');
    var grid = document.getElementById('week');
    grid.innerHTML = '';
    var lists = [];

    for (var i = 0; i < 7; i++) {
      var day = addDays(monday, i);
      var col = el('div', 'day');
      if (sameDay(day, today)) col.classList.add('today');
      else if (day < today) col.classList.add('past');
      if (i >= 5) col.classList.add('weekend');

      var head = el('div', 'day-head');
      head.appendChild(el('div', 'day-name', fmtDay(day, { weekday: 'short' })));
      head.appendChild(el('div', 'day-date', String(day.getDate())));
      head.appendChild(el('div', 'day-month', fmtDay(day, { month: 'short' })));
      col.appendChild(head);

      var list = el('div', 'day-events');
      var dayEvents = eventsForDay(day);
      if (!dayEvents.length) list.appendChild(el('div', 'no-events', '—'));
      dayEvents.forEach(function (ev) { list.appendChild(renderEvent(ev, day)); });
      col.appendChild(list);
      grid.appendChild(col);
      lists.push(list);
    }

    fitLongWords(grid);
    lists.forEach(fitEvents);
  }

  function showSection(id) {
    document.getElementById('week').hidden = id !== 'week';
    document.getElementById('today').hidden = id !== 'today';
    document.getElementById('upcoming').hidden = id !== 'upcoming';
  }

  // Start–end text for an event on the given day ("09:30 – 10:30").
  function todayTimeText(ev, day) {
    var next = addDays(day, 1);
    if (ev.allDay) {
      if (ev.end - ev.start > 86400000 * 1.5) {
        return 'All day · ' + fmtDay(ev.start, { day: 'numeric', month: 'short' }) +
          ' – ' + fmtDay(addDays(ev.end, -1), { day: 'numeric', month: 'short' });
      }
      return 'All day';
    }
    var from = ev.start >= day ? fmtTime(ev.start) : '…';
    var to = ev.end <= next ? fmtTime(ev.end) : '…';
    if (ev.end.getTime() === ev.start.getTime()) return from;
    return from + ' – ' + to;
  }

  function renderToday() {
    var now = new Date();
    var today = startOfDay(now);

    document.getElementById('view-title').textContent = 'Today';
    document.getElementById('view-subtitle').textContent =
      fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    showSection('today');
    var box = document.getElementById('today');
    box.innerHTML = '';

    var date = el('div', 'today-date');
    date.appendChild(el('div', 'today-weekday', fmtDay(today, { weekday: 'long' })));
    date.appendChild(el('div', 'today-day', String(today.getDate())));
    date.appendChild(el('div', 'today-month', fmtDay(today, { month: 'long', year: 'numeric' })));
    box.appendChild(date);

    var list = el('div', 'today-events');
    var dayEvents = eventsForDay(today);
    if (!dayEvents.length) list.appendChild(el('div', 'today-empty', 'Nothing scheduled'));
    dayEvents.forEach(function (ev) {
      var item = el('div', 'event today-event' + (ev.allDay ? ' all-day' : ''));
      applyCalendarColor(item, ev);
      if (!ev.allDay && ev.end <= now && ev.end > ev.start) item.classList.add('over');
      item.appendChild(el('div', 'event-time', todayTimeText(ev, today)));
      item.appendChild(el('div', 'event-title', ev.title));
      list.appendChild(item);
    });
    box.appendChild(list);
    fitLongWords(list);
    fitEvents(list);
  }

  // "Tomorrow", "In 5 days", "In 6 weeks", "In 3 months".
  function relativeText(day, today) {
    var days = Math.round((Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) -
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Tomorrow';
    if (days < 14) return 'In ' + days + ' days';
    if (days < 60) return 'In ' + Math.round(days / 7) + ' weeks';
    return 'In ' + Math.round(days / 30.44) + ' months';
  }

  function upcomingTimeText(ev, ongoing) {
    var dayFmt = { weekday: 'short', month: 'short', day: 'numeric' };
    if (ev.allDay) {
      if (ev.end - ev.start > 86400000 * 1.5) {
        return 'All day · ' + (ongoing ? 'until ' : fmtDay(ev.start, dayFmt) + ' – ') +
          fmtDay(addDays(ev.end, -1), dayFmt);
      }
      return 'All day';
    }
    var sameDayEnd = sameDay(ev.start, ev.end) || ev.end <= ev.start;
    if (ongoing) return 'Until ' + (sameDayEnd ? fmtTime(ev.end) : fmtDay(ev.end, dayFmt) + ', ' + fmtTime(ev.end));
    if (ev.end <= ev.start) return fmtTime(ev.start);
    if (sameDayEnd) return fmtTime(ev.start) + ' – ' + fmtTime(ev.end);
    return fmtTime(ev.start) + ' – ' + fmtDay(ev.end, dayFmt) + ', ' + fmtTime(ev.end);
  }

  function renderUpcoming() {
    var now = new Date();
    var today = startOfDay(now);
    var list = upcomingEvents(now, config.upcomingCount);

    document.getElementById('view-title').textContent = 'Coming up';
    document.getElementById('view-subtitle').textContent = '';

    showSection('upcoming');
    var box = document.getElementById('upcoming');
    box.innerHTML = '';

    if (!list.length) {
      box.appendChild(el('div', 'today-empty', 'Nothing coming up'));
      return;
    }

    list.forEach(function (ev) {
      var ongoing = ev.start <= now;
      var multiDay = ev.allDay && ev.end - ev.start > 86400000 * 1.5;
      var item = el('div', 'event upcoming-event' + (ev.allDay ? ' all-day' : ''));
      applyCalendarColor(item, ev);

      var when = el('div', 'upcoming-when');
      // Ongoing multi-day or timed events are "Now"; a one-day all-day event
      // today is just "Today".
      var rel = ongoing && (multiDay || !ev.allDay) ? 'Now' : relativeText(ev.start, today);
      when.appendChild(el('div', 'upcoming-rel' + (rel === 'Now' ? ' now' : ''), rel));
      when.appendChild(el('div', 'upcoming-date',
        fmtDay(ongoing ? today : ev.start, { weekday: 'short', month: 'short', day: 'numeric' })));
      item.appendChild(when);

      var what = el('div', 'upcoming-what');
      what.appendChild(el('div', 'event-time', upcomingTimeText(ev, ongoing)));
      what.appendChild(el('div', 'event-title', ev.title));
      item.appendChild(what);
      box.appendChild(item);
    });
    fitLongWords(box);
    fitEvents(box);
    var shown = box.querySelectorAll('.event').length;
    document.getElementById('view-subtitle').textContent =
      shown === 1 ? 'Next event' : 'Next ' + shown + ' events';
  }

  // One dot per view in the rotation; a skipped Today/Upcoming view gets no dot.
  function renderDots() {
    var dots = document.getElementById('view-dots');
    dots.innerHTML = '';
    views.forEach(function (v, i) {
      if (!v.seconds && i !== viewIndex) return;
      dots.appendChild(el('span', i === viewIndex ? 'active' : ''));
    });
    document.getElementById('paused').hidden = !paused;
  }

  function showCurrentView() {
    views[viewIndex].render();
    renderDots();
  }

  // ---- rotation ----

  function nextRotatingIndex(from) {
    for (var step = 1; step <= views.length; step++) {
      var i = (from + step) % views.length;
      if (views[i].seconds > 0) return i;
    }
    return from;
  }

  function schedule() {
    clearTimeout(rotateTimer);
    rotateTimer = null;
    if (paused) return;
    // A view reached by key that is not in the rotation shows for a week's time.
    var seconds = views[viewIndex].seconds || SECONDS_OVERRIDE || config.secondsPerWeek;
    rotateTimer = setTimeout(function () {
      goTo(nextRotatingIndex(viewIndex));
    }, seconds * 1000);
  }

  function goTo(index) {
    clearTimeout(rotateTimer);
    var view = document.getElementById('view');
    view.classList.add('fading');
    setTimeout(function () {
      viewIndex = Math.min(index, views.length - 1);
      showCurrentView();
      view.classList.remove('fading');
      schedule();
    }, FADE_MS);
  }

  // ---- keyboard ----
  // ← / → previous/next week, D = Today, U = Upcoming, W = week view,
  // Space = pause/resume.

  function weekStep(delta) {
    var weeks = config.weeks;
    var cur = views[viewIndex].type === 'week' ? viewIndex : (delta > 0 ? -1 : weeks);
    return ((cur + delta) % weeks + weeks) % weeks;
  }

  function onKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    var key = e.key;
    if (key === 'ArrowRight') goTo(weekStep(1));
    else if (key === 'ArrowLeft') goTo(weekStep(-1));
    else if (key === 'd' || key === 'D') goTo(viewIndexOf('today'));
    else if (key === 'u' || key === 'U') goTo(viewIndexOf('upcoming'));
    else if (key === 'w' || key === 'W') goTo(views[viewIndex].type === 'week' ? viewIndex : 0);
    else if (key === ' ' || key === 'Spacebar') {
      paused = !paused;
      renderDots();
      schedule();
    } else return;
    e.preventDefault();
  }

  // ---- start ----

  function refresh() {
    return loadConfig().then(loadEvents);
  }

  function start() {
    applyConfig();
    refresh().then(function () {
      showCurrentView();
      schedule();
    });
    // Re-read settings and events; the next view picks up any changes.
    setInterval(function () {
      refresh().then(renderDots);
    }, REFRESH_MS);
    setInterval(updateQuiet, QUIET_CHECK_MS);
    document.addEventListener('keydown', onKey);
  }

  start();
})();

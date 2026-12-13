// Wall calendar front end: rotating week view.
// Plain JS for Chrome/Edge 109. No frameworks, no build step.
(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  // ?seconds=N shortens/lengthens each view (handy for testing).
  var VIEW_SECONDS = Number(params.get('seconds')) > 0 ? Number(params.get('seconds')) : 20;
  var FADE_MS = 600; // keep in sync with .view transition in style.css
  var REFRESH_MS = 5 * 60 * 1000;
  var WEEK_TITLES = ['This week', 'Next week', 'In 2 weeks', 'In 3 weeks'];

  var events = [];
  var viewIndex = 0;

  // ---- views ----
  // The rotation cycles through this list. Each view has a render(container)
  // function. Other views (e.g. a Today view) can be added here later.
  function buildViews() {
    return WEEK_TITLES.map(function (title, i) {
      return {
        title: title,
        render: function () { renderWeek(i, title); }
      };
    });
  }
  var views = buildViews();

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
        end: parseLocal(ev.end || ev.start)
      };
    }).filter(function (ev) {
      return !isNaN(ev.start.getTime());
    });
  }

  // Events touching [dayStart, dayStart + 1 day). All-day end is exclusive.
  function eventsForDay(day) {
    var next = addDays(day, 1);
    return events.filter(function (ev) {
      var end = ev.end > ev.start ? ev.end : (ev.allDay ? addDays(ev.start, 1) : ev.start);
      if (end.getTime() === ev.start.getTime()) return ev.start >= day && ev.start < next;
      return ev.start < next && end > day;
    }).sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.start - b.start;
    });
  }

  function loadEvents() {
    return fetch('/events.json', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (list) {
        events = normalize(list);
        setStatus('');
      })
      .catch(function (err) {
        // Keep showing the last good data.
        setStatus('Could not load events (' + err.message + ')');
      });
  }

  function setStatus(text) {
    var el = document.getElementById('status');
    el.textContent = text;
    el.hidden = !text;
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

    lists.forEach(fitEvents);
  }

  function renderDots() {
    var dots = document.getElementById('view-dots');
    dots.innerHTML = '';
    views.forEach(function (v, i) {
      dots.appendChild(el('span', i === viewIndex ? 'active' : ''));
    });
  }

  function showCurrentView() {
    views[viewIndex].render();
    renderDots();
  }

  // ---- rotation ----

  function rotate() {
    var view = document.getElementById('view');
    view.classList.add('fading');
    setTimeout(function () {
      viewIndex = (viewIndex + 1) % views.length;
      showCurrentView();
      view.classList.remove('fading');
      setTimeout(rotate, VIEW_SECONDS * 1000);
    }, FADE_MS);
  }

  function start() {
    loadEvents().then(function () {
      showCurrentView();
      setTimeout(rotate, VIEW_SECONDS * 1000);
    });
    setInterval(loadEvents, REFRESH_MS);
  }

  start();
})();

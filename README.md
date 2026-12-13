# Wall calendar

An always-on wall calendar page: a full-screen week view that rotates through
this week and the next three (20 s each), dark theme, readable from across the room.

Plain HTML/CSS/JS, no frameworks, no build step, no npm dependencies.
Works in Chrome/Edge 109; the server runs on Node.js 13.14 or newer.

## Run

```sh
npm start
```

Then open http://localhost:8080 (full screen with F11).

- Port: set `PORT`, e.g. `PORT=3000 npm start`.
- Testing: `http://localhost:8080/?seconds=3` shortens each view to 3 seconds.

## Events

`GET /events.json` returns a list of events:

```json
[{ "title": "Dentist", "start": "2026-12-15T09:30:00", "end": "2026-12-15T10:30:00", "allDay": false },
 { "title": "Mom visiting", "start": "2026-12-20", "end": "2026-12-23", "allDay": true }]
```

All-day `end` is exclusive (as in iCal). The page re-fetches it every 5 minutes.

For now the events come from `sample-events.json`. Its dates are written as if
today were 2026-12-13; the server shifts them so they always fall in the four
weeks on screen (starting with Monday of the current week).

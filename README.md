# Wall calendar

An always-on wall calendar page: a full-screen week view that rotates through
this week and the next three (20 s each), then a Today view (15 s), then an
Upcoming view with the next 5 events however far away they are (15 s),
readable from across the room.

Plain HTML/CSS/JS, no frameworks, no build step. The only npm dependency is
ical.js (to read the calendar feed). Works in Chrome/Edge 109; the server runs
on Node.js 13.14 or newer.

## Run

```sh
npm install
npm start
```

Then open http://localhost:8080 (full screen with F11).

- Port: set `PORT`, e.g. `PORT=3000 npm start`.
- Testing: `http://localhost:8080/?seconds=3` shows every view (weeks, Today and Upcoming) for 3 seconds.

## Settings

Copy `config.example.json` to `config.json` and edit it (`config.json` is
git-ignored). The server serves `config.json` if present, else the example, at
`GET /config.json`. The page re-reads it every 5 minutes, so changes show up
without a restart. Missing keys use the defaults; if `config.json` is not valid
JSON the server logs it and uses the example.

| Setting          | Default                                  | Meaning |
|------------------|------------------------------------------|---------|
| `weeks`          | `4`                                      | Number of weeks to rotate through, starting with this week (1–12). |
| `secondsPerWeek` | `20`                                     | Seconds each week is shown. |
| `secondsToday`   | `15`                                     | Seconds the Today view is shown after the last week. `0` skips it. |
| `secondsUpcoming`| `15`                                     | Seconds the Upcoming view is shown after Today. `0` skips it. |
| `upcomingCount`  | `5`                                      | Number of events in the Upcoming view (1–20). |
| `fontScale`      | `1.0`                                    | Text size multiplier, e.g. `1.2` for 20 % larger. |
| `theme`          | `"dark"`                                 | `"dark"` or `"light"`. |
| `accentColor`    | `"#4f9cf9"`                              | Colour of the today highlight (any CSS colour). |
| `quietHours`     | `{ "start": "23:00", "end": "06:00" }`   | Screen is dimmed (not turned off) between these times. Can cross midnight; equal times disable it. |

## Keyboard

| Key       | Action |
|-----------|--------|
| ← / →     | Previous / next week |
| D         | Today view |
| U         | Upcoming view |
| W         | Week view (this week) |
| Space     | Pause / resume rotation |

## Events

`GET /events.json` returns a list of events:

```json
[{ "title": "Dentist", "start": "2026-12-15T09:30:00", "end": "2026-12-15T10:30:00", "allDay": false },
 { "title": "Mom visiting", "start": "2026-12-20", "end": "2026-12-23", "allDay": true }]
```

All-day `end` is exclusive (as in iCal). The page re-fetches it every 5 minutes.

Times are in the laptop's local time zone, without offset.

## Google Calendar

The events come from the secret iCal address of the Google "Wall" calendar:

1. In Google Calendar (on a computer), open **Settings** (gear icon) and click
   the **Wall** calendar under *Settings for my calendars*.
2. Under *Integrate calendar*, copy **Secret address in iCal format**
   (ends in `basic.ics`).
3. Copy `.env.example` to `.env` (git-ignored) and paste the address:

   ```
   ICAL_URL=https://calendar.google.com/calendar/ical/.../private-.../basic.ics
   ```

4. Restart the server (`npm start`).

Keep the address private: anyone with it can read the calendar. If it leaks,
use *Reset* next to it in Google Calendar and update `.env`.

The server downloads the feed at startup and every 10 minutes and keeps it in
memory. Recurring events are expanded (including moved and deleted
occurrences) from Monday of this week through the next 12 months. If a
download fails (e.g. no network), it logs `Calendar fetch failed: <reason>`
(never the address) and keeps serving the last events it got. Google can take
a few hours to update the iCal feed after a change.

`ICAL_URL` can also be set as an environment variable, which takes precedence
over `.env`.

Without `ICAL_URL` the server uses `sample-events.json`. Its dates are written
as if today were 2026-12-13; the server shifts them so they always fall in the
four weeks on screen (starting with Monday of the current week).

## Test

```sh
npm test
```

Parses `test/fixture.ics` (a Google-style feed) and checks the expected events.

## Windows setup

Runs unattended on a Windows laptop with the lid closed, connected to a
monitor over HDMI.

### 1. Check the Windows version

Press Win+R, type `winver`, press Enter.

| Windows      | Node.js                                    | Browser |
|--------------|--------------------------------------------|---------|
| 10 or 11     | Current LTS (installed with winget)        | Edge (built in) or Chrome |
| 7, 8 or 8.1  | 13.14 (downloaded from the command line)   | Chrome or Edge 109 |

Node.js 13.14 and Chrome/Edge 109 are the last versions for Windows 7/8/8.1.
They get no security updates any more; that is acceptable for a laptop that
only shows this page, but installing Linux on it is an alternative.

### 2. Install from the command line

None of the downloads need a web browser. Open **Command Prompt**
(Win+R → `cmd` → Enter) and follow the part for your Windows version.

#### Windows 10 or 11

1. Check that winget (Windows' package manager) is there:

   ```bat
   winget --version
   ```

   If it is not found, run this once, then open a new Command Prompt:

   ```bat
   powershell -Command "Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe"
   ```

2. Install Node.js, git and the GitHub CLI:

   ```bat
   winget install --id OpenJS.NodeJS.LTS -e
   winget install --id Git.Git -e
   winget install --id GitHub.cli -e
   ```

   Edge is already part of Windows 10/11 and the start script uses it. To use
   Chrome instead: `winget install --id Google.Chrome -e`.

3. Close the Command Prompt and open a new one, so it finds the new commands.

4. Sign in to GitHub (the repo is private):

   ```bat
   gh auth login
   ```

   Choose *GitHub.com* → *HTTPS* → *Yes* (authenticate git) → *Login with a
   web browser*. It shows a one-time code. You can enter that code on your
   phone at https://github.com/login/device instead of using the laptop's
   browser.

5. Download the code and its one dependency:

   ```bat
   cd %USERPROFILE%
   gh repo clone Y-nick/calendar -- -b main
   cd calendar
   npm install
   ```

   Later updates: `cd %USERPROFILE%\calendar` then `git pull` and `npm install`.

#### Windows 7, 8 or 8.1

winget, current git and the GitHub CLI do not run on these versions, so only
Node.js comes from the command line.

1. Check whether Windows is 64-bit:

   ```bat
   echo %PROCESSOR_ARCHITECTURE%
   ```

   `AMD64` means 64-bit (use `x64` below); `x86` means 32-bit (use `x86`).

2. Download and install Node.js 13.14 (shown for 64-bit; for 32-bit replace
   both `x64` with `x86`):

   ```bat
   powershell -Command "[Net.ServicePointManager]::SecurityProtocol = 3072; (New-Object Net.WebClient).DownloadFile('https://nodejs.org/dist/v13.14.0/node-v13.14.0-x64.msi', $env:TEMP + '\node.msi')"
   msiexec /i "%TEMP%\node.msi" /qb
   ```

   If the download fails with an SSL/TLS error, the laptop lacks .NET 4.5 or
   later: copy the `.msi` over on a USB stick instead.

3. The code: copy the repo folder over on a USB stick (or, on another
   computer, open the repo on GitHub, choose the `main` branch → *Code* →
   *Download ZIP*) and put it at `%USERPROFILE%\calendar`. Then:

   ```bat
   cd %USERPROFILE%\calendar
   npm install
   ```

4. Browser: Internet Explorer can't show the page. If Chrome or Edge is
   already installed (they stopped updating at version 109), that's fine.
   Otherwise install Firefox 115 ESR, which still supports Windows 7/8.
   PowerShell can't download it (Windows' old TLS fails with "Could not
   create SSL/TLS secure channel"), so use Node.js, which has its own:

   ```bat
   node scripts\download.js "https://download.mozilla.org/?product=firefox-esr115-latest-ssl&os=win64&lang=en-US" "%TEMP%\firefox.exe"
   "%TEMP%\firefox.exe" -ms
   ```

   (32-bit Windows: `os=win` instead of `os=win64`.) `start-calendar.bat`
   uses Chrome, then Edge, then Firefox, in kiosk mode.

#### Then, on any version

1. Create `.env` with the calendar address (see [Google Calendar](#google-calendar)):

   ```bat
   copy .env.example .env
   notepad .env
   ```

2. Test: run `scripts\start-calendar.bat`. It starts the server and opens the
   calendar full screen. Press Alt+F4 to leave full screen, and close the
   *Wall calendar server* window to stop the server.

### 3. Power and display

1. Control Panel → **Power Options** → *Choose what closing the lid does*:
   *When I close the lid* → **Do nothing** (at least for *Plugged in*).
2. Power Options → *Change plan settings*: *Turn off the display* → **Never**,
   *Put the computer to sleep* → **Never** (plugged in).
3. Screensaver off: right-click the desktop → Personalize → Lock screen →
   Screen saver settings (Windows 7: Personalize → Screen Saver) → **(None)**.
4. Connect the monitor, press **Win+P** and choose **Second screen only**
   (Windows 7: *Projector only*), so only the external monitor is used.

### 4. Start automatically

1. Auto-login: Win+R → `netplwiz` → select your user, untick *Users must enter
   a user name and password to use this computer*, OK, and enter the password.
   On Windows 10/11 that checkbox may be missing: first turn off *For improved
   security, only allow Windows Hello sign-in* in Settings → Accounts →
   Sign-in options, then reopen `netplwiz`.
2. Win+R → `shell:startup` opens the Startup folder. Right-click
   `scripts\start-calendar.bat` in the repo → Create shortcut, and move the
   shortcut into the Startup folder.
3. Reboot and close the lid. The calendar should come up full screen with no
   keyboard or mouse input.

`start-calendar.bat` starts the server in a minimised window (only if nothing
is listening on port 8080 yet), waits for it, then opens Chrome in kiosk mode
(Edge if Chrome is not installed, else the default browser) with its own
profile, so it does not interfere with a normal browser window and never asks
to restore pages.

### Tips

- If the laptop vendor's tool offers a battery charge limit (e.g. 60 % or
  80 %), turn it on: the laptop is always plugged in.
- If the BIOS has *power on when AC is connected* (or *AC power recovery*),
  turn it on so the laptop starts again after a power cut.
- Windows Update may restart the laptop (set *active hours* if you like);
  that is fine, as auto-login and the Startup shortcut bring the calendar back.

### Troubleshooting

- **Blank page or "can't reach this page"**: the server is not running. Check
  the minimised *Wall calendar server* window for an error, then run
  `start-calendar.bat` again.
- **Old or sample events**: check `.env`, and look for
  `Calendar fetch failed` in the server window.
- **Screen goes black**: check the power and screensaver settings above.
- **Exit the kiosk browser**: Alt+F4. Close the server window to stop the
  server.

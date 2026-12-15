# Windows commands for the wall calendar

Copy-paste commands for the Windows 8 laptop. Copy one grey line at a time
into Command Prompt and press Enter.

Open this file from the calendar folder with:

    notepad WINDOWS-COMMANDS.md

## Opening Command Prompt

- **Normal:** Windows key + R, type `cmd`, press Enter.
- **As administrator** (needed for "Admin" sections): Windows key + X,
  click **Command Prompt (Admin)**, click **Yes**.

Go to the calendar folder first (every new Command Prompt window):

    cd %USERPROFILE%\Desktop\calendar-main

## Everyday

Get the latest version of the app:

    git pull origin main

Start the calendar:

    scripts\start-calendar.bat

Stop the calendar (closes the server; then close the browser with Alt+F4):

    taskkill /IM node.exe /F

Restart after changing `.env` or after a pull:

    taskkill /IM node.exe /F
    scripts\start-calendar.bat

Check that the calendar links in `.env` work:

    node scripts\check-calendars.js

Edit the calendar links:

    notepad .env

The file must hold one line, links separated by a comma, no spaces:
`ICAL_URL=link1,link2`. Save with Ctrl+S.

## Settings (quiet hours, speed, colours)

    notepad config.json

If Notepad says the file does not exist, click **No**, close it, then run:

    copy config.example.json config.json

Quiet hours dim the screen at night (default 11 PM to 6 AM). To turn them
off, make start and end the same:

    "quietHours": { "start": "00:00", "end": "00:00" }

Save with Ctrl+S, then click the calendar and press F5.

## Never sleep, even with the lid closed (Admin)

Only applies while the charger is plugged in.

Never turn off the screen:

    powercfg -change -monitor-timeout-ac 0

Never sleep:

    powercfg -change -standby-timeout-ac 0

Never hibernate:

    powercfg -change -hibernate-timeout-ac 0

Never spin down the disk:

    powercfg -change -disk-timeout-ac 0

Closing the lid does nothing:

    powercfg -setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0

Apply the lid setting:

    powercfg -setactive SCHEME_CURRENT

Turn off the screensaver:

    reg add "HKCU\Control Panel\Desktop" /v ScreenSaveActive /t REG_SZ /d 0 /f

Check the lid setting (`Current AC Power Setting Index` should be
`0x00000000`):

    powercfg -q SCHEME_CURRENT SUB_BUTTONS LIDACTION

## Block pop-ups over the calendar (Admin)

Turn off app pop-ups (corner banners):

    reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\PushNotifications" /v ToastEnabled /t REG_DWORD /d 0 /f

Turn off taskbar bubbles (security, maintenance, Dell and similar):

    reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced" /v EnableBalloonTips /t REG_DWORD /d 0 /f

Hide Action Center security and maintenance alerts:

    reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer" /v HideSCAHealth /t REG_DWORD /d 1 /f

Stop Windows Update installing and restarting on its own (Windows 8 has had
no updates since 2016):

    reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v NoAutoUpdate /t REG_DWORD /d 1 /f

    reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v NoAutoRebootWithLoggedOnUsers /t REG_DWORD /d 1 /f

Apply (the taskbar flickers and comes back):

    taskkill /IM explorer.exe /F

    start explorer.exe

To undo any of these, run the same command with the opposite number at the
end (`/d 1` instead of `/d 0`, or the other way round).

### Pop-ups from other programs

List what starts with Windows:

    wmic startup get caption,command

To stop one: Ctrl+Shift+Esc, **More details**, **Startup** tab, click the
program, **Disable**.

## Screen went black?

1. Monitor power light off: press the monitor's power button.
2. Move the mouse or press a key. If the calendar comes back, rerun the
   "Never sleep" commands above.
3. Still black: open the lid. If the laptop shows something, press
   Windows key + P and pick **Second screen only** or **Duplicate**.
   If the laptop is black too, check the charger is plugged in.

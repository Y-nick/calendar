@echo off
rem Starts the wall calendar: the Node.js server (minimised window) and a
rem full-screen (kiosk) browser at http://localhost:8080.
rem Put a shortcut to this file in the Startup folder (shell:startup).
rem Exit the kiosk browser with Alt+F4.

setlocal
cd /d "%~dp0.."

set "URL=http://localhost:8080"

rem Start the server unless something already listens on port 8080
rem (e.g. this script was run twice).
netstat -ano | findstr ":8080" | findstr "LISTENING" >nul
if not errorlevel 1 goto server_ready

rem "cmd /k" keeps the window open if the server stops, so the error stays visible.
start "Wall calendar server" /min cmd /k node server.js

rem Wait about 5 seconds, then up to a minute more until the server listens.
rem (ping instead of timeout: timeout fails when there is no console input.)
ping -n 6 127.0.0.1 >nul
set /a TRIES=0
:wait_server
netstat -ano | findstr ":8080" | findstr "LISTENING" >nul
if not errorlevel 1 goto server_ready
set /a TRIES+=1
if %TRIES% geq 60 goto server_ready
ping -n 2 127.0.0.1 >nul
goto wait_server

:server_ready

rem Find Chrome, else Edge, else Firefox, else use the default browser.
set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%BROWSER%" goto chrome
set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if exist "%BROWSER%" goto chrome
set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if exist "%BROWSER%" goto chrome
set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%BROWSER%" goto edge
set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%BROWSER%" goto edge
set "BROWSER=%ProgramFiles%\Mozilla Firefox\firefox.exe"
if exist "%BROWSER%" goto firefox
set "BROWSER=%ProgramFiles(x86)%\Mozilla Firefox\firefox.exe"
if exist "%BROWSER%" goto firefox

start "" "%URL%"
goto end

rem A separate profile (--user-data-dir) so the kiosk window does not join an
rem already open browser and never shows a "restore pages" prompt.
:chrome
start "" "%BROWSER%" --kiosk --noerrdialogs --disable-session-crashed-bubble --disable-infobars --no-first-run "--user-data-dir=%LocalAppData%\WallCalendarBrowser\Chrome" "%URL%"
goto end

:edge
start "" "%BROWSER%" --kiosk "%URL%" --edge-kiosk-type=fullscreen --noerrdialogs --disable-session-crashed-bubble --disable-infobars --no-first-run "--user-data-dir=%LocalAppData%\WallCalendarBrowser\Edge"
goto end

:firefox
rem Own profile with first-run, welcome and restore prompts turned off.
set "PROFILE=%LocalAppData%\WallCalendarBrowser\Firefox"
if not exist "%PROFILE%" mkdir "%PROFILE%"
> "%PROFILE%\user.js" echo user_pref("browser.shell.checkDefaultBrowser", false);
>> "%PROFILE%\user.js" echo user_pref("browser.aboutwelcome.enabled", false);
>> "%PROFILE%\user.js" echo user_pref("startup.homepage_welcome_url", "");
>> "%PROFILE%\user.js" echo user_pref("browser.startup.homepage_override.mstone", "ignore");
>> "%PROFILE%\user.js" echo user_pref("datareporting.policy.dataSubmissionEnabled", false);
>> "%PROFILE%\user.js" echo user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
>> "%PROFILE%\user.js" echo user_pref("browser.sessionstore.resume_from_crash", false);
>> "%PROFILE%\user.js" echo user_pref("app.update.auto", false);
start "" "%BROWSER%" -no-remote -profile "%PROFILE%" --kiosk "%URL%"
goto end

:end
endlocal

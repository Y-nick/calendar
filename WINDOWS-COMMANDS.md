# Block pop-ups over the calendar (Windows 8)

Open Command Prompt as administrator: Windows key + X, click
**Command Prompt (Admin)**, click **Yes**. Copy one command at a time and
right-click inside Command Prompt to paste, then press Enter.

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

## Pop-ups from other programs

List what starts with Windows:

    wmic startup get caption,command

To stop one: Ctrl+Shift+Esc, **More details**, **Startup** tab, click the
program, **Disable**.

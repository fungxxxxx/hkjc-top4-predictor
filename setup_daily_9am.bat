@echo off
chcp 65001 >nul
cd /d "%~dp0"
set TASK_NAME=HKJC_Daily_Update_9AM
set SCRIPT_PATH=%~dp0auto_update_and_push.bat
echo Installing Windows Scheduled Task: %TASK_NAME% (Daily at 09:00 AM)...
schtasks /Create /F /SC DAILY /ST 09:00 /TN "%TASK_NAME%" /TR "\"%SCRIPT_PATH%\""
if errorlevel 1 (
  echo [ERROR] Failed to create task. Try right-clicking and 'Run as administrator'.
) else (
  echo [OK] Scheduled! It will run daily at 09:00 AM.
  echo To remove later: schtasks /Delete /TN "%TASK_NAME%" /F
)
echo.
pause

@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
echo [1/3] Running HKJC racecard update...
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 update_racecard.py
) else (
  python update_racecard.py
)
if errorlevel 1 (
  echo [WARN] Update skipped or failed (maybe no new racecard yet).
  exit /b 0
)
where node >nul 2>nul
if %errorlevel%==0 (
  node apply_theme.js .
)
echo [2/3] Staging updated public files...
git add index.html hkjc_arcade_betslip.html hkjc_triple_trio_ev.html hkjc_3d_racing_game.html data/latest.json data/hkjc_*.json threejs-game/src/hkjc_data.json
git diff --cached --quiet
if %errorlevel%==0 (
  echo [3/3] No changes detected. Already up to date!
  exit /b 0
)
echo [3/3] Committing and pushing to GitHub...
git commit -m "Auto update racecard (%DATE% %TIME%)"
git push origin main
echo DONE! GitHub Pages will refresh in ~30-60 seconds.

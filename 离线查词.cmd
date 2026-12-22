@echo off
setlocal
python -B -X utf8 "%~dp0tools\lookup.py"
if errorlevel 1 pause
endlocal

@echo off
setlocal
if not exist "%~dp0data\*.sqlite" (
  python -B -X utf8 "%~dp0tools\restore_library.py"
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
python -B -X utf8 "%~dp0tools\lookup.py"
if errorlevel 1 pause
endlocal

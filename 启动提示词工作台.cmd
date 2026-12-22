@echo off
setlocal
if not exist "%~dp0data\*.sqlite" (
  python -B -X utf8 "%~dp0tools\restore_library.py"
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
start "" /B pythonw.exe -B -X utf8 "%~dp0tools\studio_server.py" %*
endlocal

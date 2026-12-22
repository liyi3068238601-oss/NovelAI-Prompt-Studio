@echo off
setlocal
start "" /B pythonw.exe -B -X utf8 "%~dp0tools\studio_server.py" %*
endlocal

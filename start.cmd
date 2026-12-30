@echo off
rem Startet Lacuna Notes ohne Verknuepfungen. Benoetigt Python 3.10 oder neuer; fehlt es, erscheint ein Hinweis.
rem Verknuepfungen mit Symbol legt Installieren.cmd an.
cd /d "%~dp0"
call "%~dp0_python.cmd"
if errorlevel 1 exit /b 1
if defined PYW (start "" %PYW% -m lacuna_notes %* & exit /b)
%PY% -m lacuna_notes %*
pause

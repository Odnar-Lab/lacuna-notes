@echo off
rem Legt Verknuepfungen mit Symbol im Startmenue und auf dem Desktop an und startet Lacuna Notes.
rem Es wird sonst nichts am Rechner veraendert.
cd /d "%~dp0"
call "%~dp0_python.cmd"
if errorlevel 1 exit /b 1
%PY% -m lacuna_notes --install-shortcuts
if errorlevel 1 (
  echo Die Verknuepfungen konnten nicht angelegt werden. / Could not create the shortcuts.
  pause
  exit /b 1
)
if defined PYW (start "" %PYW% "%~dp0Lacuna-Notes.pyw" & exit /b)
%PY% -m lacuna_notes

@echo off
setlocal
set "BIN_DIR=%~dp0"
for %%I in ("%BIN_DIR%..") do set "RESOURCES=%%~fI"
for %%I in ("%RESOURCES%\..") do set "APP_DIR=%%~fI"
set "ELECTRON_RUN_AS_NODE=1"
set "POEM_APP_BIN=%APP_DIR%\Poem.exe"
"%APP_DIR%\Poem.exe" "%RESOURCES%\cli\poem.cjs" %*

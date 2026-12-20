@echo off
rem Install Shufi.cmd: double-click this file on Windows to install Shufi.
rem It runs install.ps1 from this folder when it is here, otherwise the copy on GitHub.
rem PowerShell blocks downloaded .ps1 files by default; -ExecutionPolicy Bypass applies to this run only.
set SHUFI_INSTALL_PS1_EXIT=1
if exist "%~dp0install.ps1" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.ps1 | iex"
)
echo.
pause

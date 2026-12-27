@echo off
title Neon Street Racer
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\serve.ps1" %*
if errorlevel 1 pause

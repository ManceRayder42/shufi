# Shufi installer for Windows (x64 and ARM64). Run it in PowerShell, not in WSL:
#
#   irm https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.ps1 | iex
#
# Or double-click "Install Shufi.cmd", which runs this file.
#
# What it does, and all of it, skipping what is already done:
#   1. Git for Windows. Shufi's hooks and launcher are shell scripts; Claude Code runs plugin hooks
#      in Git Bash when Git for Windows is installed (in PowerShell otherwise, where they cannot run).
#      If it is missing: ask, then install it with winget (per user first, no admin when it allows).
#   2. Claude Code: if `claude` is missing, ask, then run Anthropic's official Windows installer
#      (irm https://claude.ai/install.ps1 | iex). If it is not signed in, start `claude auth login`.
#   3. Run install.sh in Git Bash. It puts the `shufi` launcher in ~/.local/bin and runs
#      `shufi start`: a private Node.js if none is found, the Shufi plugin, then the setup page.
# No admin rights needed for Shufi itself. Nothing inside WSL is touched.
#
# Environment (all optional): SHUFI_ASSUME_YES=1 (no questions), SHUFI_LANG=he (Hebrew messages
# from the launcher and the setup page), SHUFI_NO_START=1 (install the launcher only),
# SHUFI_SKIP_LOGIN_CHECK=1, SHUFI_RAW_BASE (where install.sh comes from).
#
# Keep this file ASCII only: Windows PowerShell 5.1 reads a file without a BOM as ANSI.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Say([string]$text) { Write-Host "shufi: $text" }
function Stop-Shufi([string]$text, [int]$code) {
  Write-Host "shufi: $text" -ForegroundColor Red
  if ($env:SHUFI_INSTALL_PS1_EXIT) { exit $code }
  throw "shufi: $text"
}

function Ask-Yes([string]$question) {
  if ($env:SHUFI_ASSUME_YES -eq '1') { return $true }
  if (-not [Environment]::UserInteractive) { return $false }
  try { $a = Read-Host "$question [Enter = yes, n = no]" } catch { return $false }
  return ($a -eq '' -or $a -match '^(y|yes)$')
}

function Refresh-Path {
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  $local = Join-Path $HOME '.local\bin'
  $env:Path = (@($local, $m, $u) | Where-Object { $_ }) -join ';'
}

function Find-GitBash {
  $c = @()
  if ($env:CLAUDE_CODE_GIT_BASH_PATH) { $c += $env:CLAUDE_CODE_GIT_BASH_PATH }
  if ($env:ProgramFiles) { $c += (Join-Path $env:ProgramFiles 'Git\bin\bash.exe') }
  if (${env:ProgramFiles(x86)}) { $c += (Join-Path ${env:ProgramFiles(x86)} 'Git\bin\bash.exe') }
  if ($env:LOCALAPPDATA) { $c += (Join-Path $env:LOCALAPPDATA 'Programs\Git\bin\bash.exe') }
  $git = Get-Command git.exe -ErrorAction SilentlyContinue
  if ($git) {
    # ...\Git\cmd\git.exe or ...\Git\bin\git.exe or ...\Git\mingw64\bin\git.exe
    $d = Split-Path -Parent $git.Source
    foreach ($up in @('..\bin\bash.exe', 'bash.exe', '..\..\bin\bash.exe')) { $c += (Join-Path $d $up) }
  }
  foreach ($p in $c) {
    if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) { return (Resolve-Path -LiteralPath $p).Path }
  }
  return $null
}

function Install-Git {
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) {
    Stop-Shufi 'Git for Windows is needed and winget is not available to install it. Install it from https://git-scm.com/downloads/win (all default options), then run this again.' 8
  }
  Say 'Installing Git for Windows with winget (about 1 to 3 minutes)...'
  $common = @('install', '--id', 'Git.Git', '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity')
  & winget.exe @($common + @('--scope', 'user'))
  if (-not (Find-GitBash)) {
    Say 'A per-user install was not possible; trying the normal install (Windows may ask for permission).'
    & winget.exe @common
  }
  Refresh-Path
}

function Find-Claude {
  $c = Get-Command claude.exe -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $HOME '.local\bin\claude.exe'
  if (Test-Path -LiteralPath $p) { return $p }
  $c = Get-Command claude -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  return $null
}

# ---------------------------------------------------------------- main

if ($env:OS -ne 'Windows_NT') {
  Stop-Shufi 'install.ps1 is for Windows. On macOS or Linux run: curl -fsSL https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.sh | sh' 1
}

Write-Host ''
Write-Host '  Shufi: install on Windows'
Write-Host ''
Write-Host '  What happens now (skipping what is already there):'
Write-Host '   1. Git for Windows, which Claude Code uses to run Shufi''s memory.'
Write-Host '   2. Claude Code, then a Claude sign-in (Pro or Max) if needed.'
Write-Host '   3. Shufi itself, then the setup page opens in your browser.'
Write-Host '  About 5 minutes. Nothing of yours is deleted.'
Write-Host ''

Refresh-Path

# 1. Git for Windows (Git Bash)
$bash = Find-GitBash
if (-not $bash) {
  if (-not (Ask-Yes 'Git for Windows is not installed. Install it now?')) {
    Stop-Shufi 'Nothing was installed. Git for Windows is needed: https://git-scm.com/downloads/win' 8
  }
  Install-Git
  $bash = Find-GitBash
  if (-not $bash) { Stop-Shufi 'Git for Windows did not install. Install it from https://git-scm.com/downloads/win, then run this again.' 8 }
}
Say "Git Bash: $bash"

# 2. Claude Code
$claude = Find-Claude
if (-not $claude -and $env:SHUFI_SKIP_CLAUDE_INSTALL -ne '1') {
  if (-not (Ask-Yes 'Claude Code is not installed. Install it now with Anthropic''s official installer?')) {
    Stop-Shufi 'Claude Code was not installed, as you asked. Run this again when you are ready.' 5
  }
  Say 'Running Anthropic''s official installer: irm https://claude.ai/install.ps1 | iex'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -Command 'irm https://claude.ai/install.ps1 | iex'
  Refresh-Path
  $claude = Find-Claude
  if (-not $claude) { Stop-Shufi 'Claude Code did not install. See https://claude.com/claude-code' 5 }
}
if ($claude -and $env:SHUFI_SKIP_LOGIN_CHECK -ne '1') {
  $status = ''
  try { $status = (& $claude auth status 2>&1 | Out-String) } catch { $status = '' }
  if ($status -match '"loggedIn":\s*false') {
    Say 'Claude Code is installed, but you are not signed in yet. A sign-in page opens in your browser (Claude Pro or Max).'
    if (-not (Ask-Yes 'Sign in now?')) { Stop-Shufi 'Stopped here. Run this again when you are ready.' 3 }
    & $claude auth login
    $status = (& $claude auth status 2>&1 | Out-String)
    if ($status -match '"loggedIn":\s*false') { Stop-Shufi 'Still not signed in. Run this again when you are ready.' 3 }
  }
}

# 3. The launcher and the rest, in Git Bash
$raw = $env:SHUFI_RAW_BASE
if (-not $raw) { $raw = 'https://raw.githubusercontent.com/ManceRayder42/shufi/master' }
$here = $PSScriptRoot
$script = $null
if ($here -and (Test-Path -LiteralPath (Join-Path $here 'install.sh')) -and (Test-Path -LiteralPath (Join-Path $here 'bin\shufi'))) {
  $script = Join-Path $here 'install.sh'
} else {
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('shufi-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $script = Join-Path $tmp 'install.sh'
  Invoke-WebRequest -UseBasicParsing -Uri "$raw/install.sh" -OutFile $script
}

# Claude Code needs Git Bash for the hooks; tell it where it is, in this process and for later ones.
$env:CLAUDE_CODE_GIT_BASH_PATH = $bash
$env:SHUFI_ASSUME_YES = '1'      # the yes above covers installing what is missing
$env:SHUFI_NO_NEXT_HINT = '1'
$args2 = @($script.Replace('\', '/'))
if ($env:SHUFI_NO_START -eq '1') { $args2 += '--no-start' }
& $bash @args2
$rc = $LASTEXITCODE
if ($rc -ne 0) { Stop-Shufi "the install stopped (code $rc). The lines above say why." $rc }

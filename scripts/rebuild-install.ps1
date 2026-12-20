# Rebuilds the extension and installs it into VS Code. Run from the project folder in PowerShell:
#   .\scripts\rebuild-install.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

npm install
npm run compile
npm run test:unit
npm run package

$vsix = Get-ChildItem -Filter 'file-header-comments-*.vsix' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $vsix) { throw 'No .vsix file was produced.' }

code --install-extension $vsix.FullName --force
Write-Host "Installed $($vsix.Name). Reload VS Code (Developer: Reload Window) to use the new version."

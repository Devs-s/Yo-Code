# Ships a new version: bumps package.json, commits, pushes. GitHub Actions then builds the
# .vsix and publishes a release, and every installed copy of yo code updates itself.
#
#   .\scripts\release.ps1            # patch   0.3.0 -> 0.3.1
#   .\scripts\release.ps1 -Bump minor
param([ValidateSet('patch', 'minor', 'major')][string]$Bump = 'patch')
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

npm run compile
npm run test:unit
npm version $Bump --no-git-tag-version
$version = node -p "require('./package.json').version"
git add -A
git commit -m "Release $version"
git push
Write-Host "Pushed $version. Watch the Release workflow on GitHub; installed copies update within a few hours."

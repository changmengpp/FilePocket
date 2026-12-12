#requires -Version 5.1
<#
.SYNOPSIS
  KuraDocs Windows 一键环境准备与打包脚本。

.DESCRIPTION
  自动完成：Node.js（缺失时下载便携版到 .tools）→ pnpm → 依赖安装 → 类型检查 → 便携 EXE 打包。
  不需要管理员权限，不需要 Docker，不需要 Visual Studio Build Tools。

.PARAMETER SkipBuild
  只准备依赖并做类型检查，不打包 EXE。

.PARAMETER OfficialRegistry
  使用 npm 官方源。默认使用 npmmirror（国内网络更快）。

.PARAMETER ReinstallNode
  忽略 .tools 中已有的便携 Node，重新下载。

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -SkipBuild
#>
[CmdletBinding()]
param(
  [switch]$SkipBuild,
  [switch]$OfficialRegistry,
  [switch]$ReinstallNode
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$NodeVersion = '22.17.1'
$PnpmVersion = '11.28.5'
$Tools = Join-Path $root '.tools'
$NodeDir = Join-Path $Tools 'node'
$ShimDir = Join-Path $Tools 'bin'

function Write-Step([string]$text) {
  Write-Host ""
  Write-Host "==> $text" -ForegroundColor Cyan
}

function Write-Ok([string]$text) {
  Write-Host "  [ok] $text" -ForegroundColor Green
}

function Test-NodeVersion {
  param([string]$executable)
  try {
    $version = (& $executable -p "process.versions.node").Trim()
    $major = [int]($version.Split('.')[0])
    return @{ Ok = ($major -ge 20); Version = $version }
  } catch {
    return @{ Ok = $false; Version = '' }
  }
}

function Install-PortableNode {
  if ((Test-Path (Join-Path $NodeDir 'node.exe')) -and -not $ReinstallNode) {
    Write-Ok "复用 .tools/node 中的便携 Node"
    return
  }

  $file = "node-v$NodeVersion-win-x64"
  $zip = Join-Path $Tools "$file.zip"
  $temp = Join-Path $Tools 'node-temp'
  $primary = if ($OfficialRegistry) {
    "https://nodejs.org/dist/v$NodeVersion/$file.zip"
  } else {
    "https://npmmirror.com/mirrors/node/v$NodeVersion/$file.zip"
  }
  $fallback = "https://nodejs.org/dist/v$NodeVersion/$file.zip"

  New-Item -ItemType Directory -Force -Path $Tools | Out-Null
  Write-Host "  下载 Node.js v$NodeVersion（便携版，仅解压到 .tools，不安装到系统）…"
  try {
    Invoke-WebRequest -Uri $primary -OutFile $zip -UseBasicParsing
  } catch {
    Write-Host "  镜像下载失败，改用 nodejs.org…" -ForegroundColor Yellow
    Invoke-WebRequest -Uri $fallback -OutFile $zip -UseBasicParsing
  }

  if (Test-Path $temp) { Remove-Item -Recurse -Force $temp }
  Expand-Archive -Path $zip -DestinationPath $temp -Force
  $extracted = Get-ChildItem -Path $temp -Directory | Select-Object -First 1
  if (-not $extracted) { throw "Node 压缩包解压失败" }
  if (Test-Path $NodeDir) { Remove-Item -Recurse -Force $NodeDir }
  Move-Item -Path $extracted.FullName -Destination $NodeDir
  Remove-Item -Recurse -Force $temp
  Remove-Item -Force $zip
  Write-Ok "Node.js 便携版已解压到 $NodeDir"
}

Write-Host @"
  _  __              ____             _
 | |/ /_ __ _   _   |  _ \  ___   ___| | __
 | ' /| '__| | | |  | | | |/ _ \ / __| |/ /
 | . \| |  | |_| |  | |_| | (_) | (__|   <
 |_|\_\_|   \__,_|  |____/ \___/ \___|_|\_\
 本地优先 · 标签驱动 · 便携 EXE
"@ -ForegroundColor DarkGreen

Write-Step "检查 Node.js"
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$needLocalNode = $true
if ($nodeCommand) {
  $state = Test-NodeVersion -executable $nodeCommand.Source
  if ($state.Ok) {
    $needLocalNode = $false
    Write-Ok "使用系统 Node.js $($state.Version)"
  }
}
if ($needLocalNode) {
  Install-PortableNode
  $env:PATH = "$NodeDir;$env:PATH"
}
$nodeVersion = (& node -p "process.versions.node").Trim()
Write-Ok "Node.js $nodeVersion"

Write-Step "准备 pnpm"
$env:COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
$pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue
if (-not $pnpmCommand) {
  $corepack = Get-Command corepack -ErrorAction SilentlyContinue
  if ($corepack) {
    New-Item -ItemType Directory -Force -Path $ShimDir | Out-Null
    try {
      & corepack enable --install-directory $ShimDir | Out-Null
      $env:PATH = "$ShimDir;$env:PATH"
      & corepack prepare "pnpm@$PnpmVersion" --activate | Out-Null
      $pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue
    } catch {
      Write-Host "  corepack 失败，将使用 npm 安装 pnpm 到 .tools/pnpm-global…" -ForegroundColor Yellow
    }
  }
  if (-not $pnpmCommand) {
    & npm install --global --prefix (Join-Path $Tools 'pnpm-global') "pnpm@$PnpmVersion" | Out-Null
    $env:PATH = (Join-Path $Tools 'pnpm-global') + ";" + $env:PATH
    $pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue
  }
}
if (-not $pnpmCommand) { throw "pnpm 安装失败，请手动执行 npm install -g pnpm@$PnpmVersion" }
Write-Ok "pnpm $(& pnpm --version)"

Write-Step "配置下载源"
if ($OfficialRegistry) {
  $env:npm_config_registry = 'https://registry.npmjs.org/'
  Write-Ok "npm registry: npmjs.org"
} else {
  $env:npm_config_registry = 'https://registry.npmmirror.com/'
  $env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
  $env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
  Write-Ok "npm registry: npmmirror.com；Electron 二进制使用镜像"
}

Write-Step "安装项目依赖"
& pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "依赖安装失败（exit $LASTEXITCODE）" }
Write-Ok "依赖安装完成（未编译任何原生模块）"

Write-Step "TypeScript 类型检查"
& pnpm typecheck
if ($LASTEXITCODE -ne 0) { throw "类型检查失败（exit $LASTEXITCODE）" }
Write-Ok "类型检查通过"

if (-not $SkipBuild) {
  Write-Step "构建 Windows 便携 EXE"
  $env:ELECTRON_RUN_AS_NODE = $null
  & pnpm build:win
  if ($LASTEXITCODE -ne 0) { throw "打包失败（exit $LASTEXITCODE）" }
}

Write-Host ""
Write-Host "────────────────────────────────────────────" -ForegroundColor DarkGray
if (-not $SkipBuild) {
  $exe = Get-ChildItem -Path (Join-Path $root 'release') -Filter '*.exe' -Recurse -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($exe) {
    Write-Host "完成！便携 EXE：" -ForegroundColor Green
    Write-Host "  $($exe.FullName)" -ForegroundColor White
    Write-Host ""
    Write-Host "首次运行会在 EXE 旁创建 KuraData/（数据库、配置、示例库）。" -ForegroundColor Gray
    Write-Host "把 EXE 单独拷走即可运行；如果放在 Program Files 等只读目录，数据会自动写入 %APPDATA%\KuraDocs。" -ForegroundColor Gray
  }
} else {
  Write-Host "依赖与检查完成。需要打包时运行：pnpm build:win" -ForegroundColor Green
}
Write-Host "────────────────────────────────────────────" -ForegroundColor DarkGray
Write-Host ""
Write-Host "可选工具（不是构建必需）：" -ForegroundColor Yellow
Write-Host "  Python 3.11+  https://www.python.org/downloads/windows/  （仅重新生成示例文档/图标时需要）"
Write-Host "  Git          https://git-scm.com/download/win"
Write-Host "  7-Zip        https://www.7-zip.org/download.html"
Write-Host ""

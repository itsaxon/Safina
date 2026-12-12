#Requires -Version 5.1
<#
.SYNOPSIS
    Sanity-checks a packaged Safina build.

.DESCRIPTION
    Checks the current Windows installer and portable executable, launches the portable
    build, waits for the packaged renderer URL and stops the launched process tree.

    The default check uses Windows PowerShell 5.1 or PowerShell 7+.
    Optional navigation checks require Node.js 22.4+ with native WebSocket.

.PARAMETER ReleaseDir
    Folder containing the built artifacts. Relative paths are resolved from the repo root.
    Default: release

.PARAMETER PortablePath
    Check just this portable or unpacked executable instead of the release pair.

.PARAMETER ArtifactsOnly
    Validate names and sizes without launching the app.

.PARAMETER CheckRenderer
    Check the home composer, sidebar links, empty task board, schedules, and the isolated
    image creation and gallery. No chat, generation or task is submitted.

.PARAMETER Port
    Remote-debugging port. Default: 9445

.PARAMETER MinSizeMB
    Minimum plausible size for each selected executable. Default: 40

.PARAMETER TimeoutSeconds
    How long to wait for the DevTools endpoint. Default: 60

.EXAMPLE
    pwsh -File scripts/verify-build.ps1 -ArtifactsOnly

.EXAMPLE
    pwsh -File scripts/verify-build.ps1 -Port 9555 -TimeoutSeconds 90

.EXAMPLE
    pwsh -File scripts/verify-build.ps1 -CheckRenderer -Port 9555 -TimeoutSeconds 90
#>
[CmdletBinding()]
param(
    [string]$ReleaseDir = "release",
    [string]$PortablePath,
    [switch]$ArtifactsOnly,
    [int]$Port = 9445,
    [int]$MinSizeMB = 40,
    [int]$TimeoutSeconds = 60,
    [switch]$CheckRenderer
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$script:launchedProc = $null
$script:didLaunch = $false

function Write-Info {
    param([string]$Message)
    Write-Host "  $Message"
}

function Write-Ok {
    param([string]$Message)
    Write-Host "  OK  $Message" -ForegroundColor Green
}

function Stop-LaunchedApp {
    if (-not $script:didLaunch) {
        return
    }

    if ($null -ne $script:launchedProc -and -not $script:launchedProc.HasExited) {
        try {
            & taskkill.exe /PID $script:launchedProc.Id /T /F 2>$null | Out-Null
        } catch {
            # The process may already be gone.
        }
    }
    $script:launchedProc = $null

    # Never terminate another process just because it listens on the port.
    $script:didLaunch = $false
}

function Fail {
    param([string]$Message)
    Write-Host ""
    Write-Host "FAIL  $Message" -ForegroundColor Red
    Stop-LaunchedApp
    exit 1
}

# --- Resolve and validate inputs -------------------------------------------------------

$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not [System.IO.Path]::IsPathRooted($ReleaseDir)) {
    $ReleaseDir = Join-Path $repoRoot $ReleaseDir
}
if ($PortablePath -and -not [System.IO.Path]::IsPathRooted($PortablePath)) {
    $PortablePath = Join-Path $repoRoot $PortablePath
}

if ($MinSizeMB -lt 1) { Fail "-MinSizeMB must be at least 1." }
if ($TimeoutSeconds -lt 5) { Fail "-TimeoutSeconds must be at least 5." }
if ($Port -lt 1 -or $Port -gt 65535) { Fail "-Port must be between 1 and 65535." }

Write-Host ""
Write-Host "Safina build verification" -ForegroundColor White
Write-Host ""

# --- 1. Artifacts ----------------------------------------------------------------------

Write-Host "[1/3] Release artifacts"
if ($PortablePath) {
    $paths = @($PortablePath)
} else {
    $package = Get-Content -LiteralPath (Join-Path $repoRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $setupName = $package.build.nsis.artifactName.Replace('${version}', $package.version).Replace('${ext}', 'exe')
    $portableName = $package.build.portable.artifactName.Replace('${version}', $package.version).Replace('${ext}', 'exe')
    $PortablePath = Join-Path $ReleaseDir $portableName
    $paths = @((Join-Path $ReleaseDir $setupName), $PortablePath)
}

foreach ($path in $paths) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        Fail "Build not found: $path. Run 'npm run dist' or specify -PortablePath."
    }
    $exe = Get-Item -LiteralPath $path
    if ($exe.Extension -ne ".exe") { Fail "Expected a Windows executable: $path" }
    $sizeMB = [math]::Round($exe.Length / 1MB, 1)
    if ($exe.Length -lt ($MinSizeMB * 1MB)) {
        Fail ("{0} is only {1} MB (expected at least {2} MB)." -f $exe.Name, $sizeMB, $MinSizeMB)
    }
    Write-Ok ("{0}  ({1} MB)" -f $exe.Name, $sizeMB)
}

if ($ArtifactsOnly) {
    Write-Ok "Artifact checks passed. Launch skipped."
    return
}

if ($CheckRenderer) {
    $node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $node) { Fail "-CheckRenderer requires Node.js 22.4 or newer." }
    & $node.Source -e 'process.exit(globalThis.WebSocket ? 0 : 1)'
    if ($LASTEXITCODE -ne 0) { Fail "Node.js with built-in WebSocket support is required." }
}

Write-Host ""
Write-Host "[2/3] Selected executable"
$portable = Get-Item -LiteralPath $PortablePath
Write-Info $portable.FullName

# --- 3. Launch smoke test --------------------------------------------------------------

Write-Host ""
Write-Host "[3/3] Launch smoke test"
$listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if ($listeners | Where-Object { $_.Port -eq $Port }) {
    Fail "TCP port $Port is already in use. Pass -Port with a free port."
}

$probeUrl = "http://127.0.0.1:$Port/json/list"
Write-Info "Starting with --remote-debugging-port=$Port"
Write-Info "Waiting up to $TimeoutSeconds s for $probeUrl"

$page = $null
$smokeProfile = Join-Path $repoRoot (".test-build\smoke-{0}-{1}" -f $Port, [guid]::NewGuid().ToString("N"))
$testEnv = @{
    PI_CODING_AGENT_DIR = Join-Path $smokeProfile "agent"
    PI_CODING_AGENT_SESSION_DIR = Join-Path $smokeProfile "sessions"
    PI_OFFLINE = "1"
    CODEX_HOME = Join-Path $smokeProfile "codex"
    CLAUDE_CONFIG_DIR = Join-Path $smokeProfile "claude"
    PI_STUDIO_DEV = $null
    USERPROFILE = Join-Path $smokeProfile "home"
    HOME = Join-Path $smokeProfile "home"
    APPDATA = Join-Path $smokeProfile "roaming"
    LOCALAPPDATA = Join-Path $smokeProfile "local"
}
foreach ($key in @("PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA")) {
    [System.IO.Directory]::CreateDirectory($testEnv[$key]) | Out-Null
}
if ($CheckRenderer) {
    # Give the packaged activity reader a known, local-only cumulative counter.
    $activity = Join-Path $testEnv.CODEX_HOME "sessions"
    [System.IO.Directory]::CreateDirectory($activity) | Out-Null
    '{"type":"event_msg","timestamp":"2025-01-05T12:00:00Z","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":321}}}}' |
        Set-Content -LiteralPath (Join-Path $activity "rollout-demo.jsonl") -Encoding ascii
}
$savedEnv = @{}
Write-Info "Fresh smoke profile: $smokeProfile"
try {
    foreach ($key in $testEnv.Keys) {
        $savedEnv[$key] = [Environment]::GetEnvironmentVariable($key, "Process")
        [Environment]::SetEnvironmentVariable($key, $testEnv[$key], "Process")
    }
    $arguments = @("--remote-debugging-address=127.0.0.1", "--remote-debugging-port=$Port", "--user-data-dir=`"$smokeProfile`"")
    $script:launchedProc = Start-Process -FilePath $portable.FullName `
        -ArgumentList $arguments -WindowStyle Hidden -PassThru
    $script:didLaunch = $true
} finally {
    foreach ($key in $savedEnv.Keys) {
        [Environment]::SetEnvironmentVariable($key, $savedEnv[$key], "Process")
    }
}

try {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 750

        if ($script:launchedProc.HasExited) {
            Fail ("The app exited early (code {0}). Run it manually to see the error." -f $script:launchedProc.ExitCode)
        }

        try {
            $targets = Invoke-RestMethod -Uri $probeUrl -TimeoutSec 2
            $page = $targets |
                Where-Object { $_.type -eq "page" -and $_.url -match '^file://.*/dist/renderer/index\.html([?#].*)?$' } |
                Select-Object -First 1
            if ($page) { break }
        } catch {
            # The DevTools endpoint is not listening yet.
        }
    }

    if (-not $page) {
        Fail "Timed out waiting for the packaged renderer. Check the app window and build output."
    }

    Write-Ok "Target URL: $($page.url)"
    if ($CheckRenderer) {
        & $node.Source (Join-Path $PSScriptRoot "verify-renderer.cjs") $Port $TimeoutSeconds
        if ($LASTEXITCODE -ne 0) { Fail "Renderer checks failed." }
        Write-Ok "Home, tasks, schedules, image creation and gallery"
    }
    Write-Host "PASS  Safina opened its packaged renderer." -ForegroundColor Green
} finally {
    Stop-LaunchedApp
}
